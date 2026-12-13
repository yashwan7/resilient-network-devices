import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildOutageCohorts,
  deriveRecoveryStage,
  extractSecurityEventsFromDb,
  fetchHealth,
  fetchTable,
  getWsUrl,
  loadBackendConfig,
  mapLinkEventsToTimeline,
  mergeSensorHistory,
  parseCollectorCheckpoint,
  saveBackendConfig,
} from '../services/relinkClient';
import type {
  ActivityPulses,
  AuthStatus,
  BackendConfig,
  HealthResponse,
  LinkEvent,
  LiveSecurityEvent,
  PendingPacket,
  RecoveryCheckpoint,
  SensorRecord,
  SerialStatus,
  WirelessStatus,
  WsMessage,
} from '../types/relink';

const STALE_THRESHOLD_MS = 3500;
const MAX_WS_BACKOFF_MS = 15000;

export function useRelinkTelemetry() {
  const [config, setConfigState] = useState<BackendConfig>(() => loadBackendConfig());
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [backendConnected, setBackendConnected] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsReconnectAttempt, setWsReconnectAttempt] = useState(0);
  const [loadingInitial, setLoadingInitial] = useState(true);

  const [sensorRecords, setSensorRecords] = useState<SensorRecord[]>([]);
  const [pendingPackets, setPendingPackets] = useState<PendingPacket[]>([]);
  const [linkEvents, setLinkEvents] = useState<LinkEvent[]>([]);
  const [checkpoints, setCheckpoints] = useState<RecoveryCheckpoint[]>([]);
  const [wsSecurityEvents, setWsSecurityEvents] = useState<LiveSecurityEvent[]>([]);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('UNAVAILABLE');
  const [lastRestSuccessAt, setLastRestSuccessAt] = useState<number | null>(null);
  const [lastWsEventAt, setLastWsEventAt] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pulses, setPulses] = useState<ActivityPulses>({
    usbSerialAt: 0,
    uartAt: 0,
    espNowAt: 0,
    ackAt: 0,
  });

  const lastSeenRecordIdRef = useRef<string | null>(null);
  const refreshTimerRef = useRef<number | null>(null);

  const updateConfig = useCallback((next: BackendConfig) => {
    saveBackendConfig(next);
    setConfigState(next);
    setBackendConnected(false);
    setBackendError(null);
    setWsConnected(false);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, sensors, packets, events, cps] = await Promise.all([
        fetchHealth(config),
        fetchTable<SensorRecord>(config, 'sensor_records'),
        fetchTable<PendingPacket>(config, 'pending_packets'),
        fetchTable<LinkEvent>(config, 'link_events'),
        fetchTable<RecoveryCheckpoint>(config, 'recovery_checkpoints'),
      ]);

      setHealth(h);
      setBackendConnected(true);
      setBackendError(null);
      setLastRestSuccessAt(Date.now());

      setSensorRecords((prev) => mergeSensorHistory(prev, sensors));
      setPendingPackets(packets);
      setLinkEvents(events);
      setCheckpoints(cps);

      if (sensors.length > 0) {
        const newest = sensors[0];
        if (lastSeenRecordIdRef.current !== newest.record_id) {
          lastSeenRecordIdRef.current = newest.record_id;
          const now = Date.now();
          setPulses((p) => ({
            ...p,
            usbSerialAt: now,
            uartAt: newest.prediction_class ? now : p.uartAt,
            espNowAt: newest.missing_mask === 0 ? now : p.espNowAt,
          }));
        }
      }
    } catch (err) {
      setBackendConnected(false);
      setBackendError(err instanceof Error ? err.message : 'Backend unreachable');
    } finally {
      setLoadingInitial(false);
    }
  }, [config]);

  const scheduleDebouncedRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshAll();
    }, 250);
  }, [refreshAll]);

  // Clock ticker for stale-data detection
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // REST polling (faster fallback when WS is disconnected)
  useEffect(() => {
    void refreshAll();
    const intervalMs = wsConnected ? 2000 : 1500;
    const id = window.setInterval(() => {
      void refreshAll();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [refreshAll, wsConnected]);

  // WebSocket with bounded exponential backoff
  useEffect(() => {
    let closedByEffect = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (closedByEffect) return;
      try {
        ws = new WebSocket(getWsUrl(config));
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        setWsReconnectAttempt(0);
      };

      ws.onmessage = (evt) => {
        const ts = Date.now();
        setLastWsEventAt(ts);
        try {
          const msg = JSON.parse(evt.data as string) as WsMessage;
          if (msg.type === 'status' && msg.serial) {
            setHealth((prev) =>
              prev
                ? { ...prev, serial: msg.serial!, device: msg.device ?? prev.device }
                : { status: 'ok', serial: msg.serial!, device: msg.device ?? null, database: '' },
            );
          } else if (msg.type === 'update' && typeof msg.line === 'string') {
            const line = msg.line;
            setPulses((p) => ({
              ...p,
              usbSerialAt: ts,
              uartAt: line.startsWith('NXP:') ? ts : p.uartAt,
              espNowAt: line.startsWith('UART_TX:RF') ? ts : p.espNowAt,
              ackAt: line.startsWith('CENTRAL_ACK|') ? ts : p.ackAt,
            }));

            if (line === 'AUTH:ESTABLISHED' || line === 'AUTH:STATE:UP') {
              setAuthStatus('AUTHENTICATED');
              setWsSecurityEvents((prev) =>
                [
                  {
                    id: `ws-auth-${ts}-${Math.random()}`,
                    timestampMs: ts,
                    source: 'WebSocket' as const,
                    kind: 'Authentication Successful',
                    severity: 'info' as const,
                    summary: `HMAC-SHA256 mutual session active (${line})`,
                  },
                  ...prev,
                ].slice(0, 50),
              );
            } else if (line === 'AUTH:LINK_TIMEOUT' || line === 'AUTH:STATE:DOWN') {
              setAuthStatus('TIMEOUT');
              setWsSecurityEvents((prev) =>
                [
                  {
                    id: `ws-auth-${ts}-${Math.random()}`,
                    timestampMs: ts,
                    source: 'WebSocket' as const,
                    kind: 'Heartbeat Timeout',
                    severity: 'critical' as const,
                    summary: `Peer link authentication lost (${line})`,
                  },
                  ...prev,
                ].slice(0, 50),
              );
            } else if (line.startsWith('AUTH:')) {
              setAuthStatus('REAUTHENTICATING');
              setWsSecurityEvents((prev) =>
                [
                  {
                    id: `ws-auth-${ts}-${Math.random()}`,
                    timestampMs: ts,
                    source: 'WebSocket' as const,
                    kind: 'Authentication Event',
                    severity: 'info' as const,
                    summary: line,
                  },
                  ...prev,
                ].slice(0, 50),
              );
            } else if (line.startsWith('CENTRAL_ACK|')) {
              const parts = line.split('|');
              const seq = parts[2] ? Number(parts[2]) : undefined;
              setWsSecurityEvents((prev) =>
                [
                  {
                    id: `ws-ack-${ts}-${Math.random()}`,
                    timestampMs: ts,
                    source: 'WebSocket' as const,
                    kind: 'Packet Delivery Verified',
                    severity: 'info' as const,
                    summary: `Authenticated CENTRAL_ACK verified (seq=${parts[2] ?? '?'})`,
                    sequence: Number.isFinite(seq) ? seq : undefined,
                  },
                  ...prev,
                ].slice(0, 50),
              );
            }
            scheduleDebouncedRefresh();
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByEffect) scheduleReconnect();
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const scheduleReconnect = () => {
      if (closedByEffect) return;
      attempt += 1;
      setWsReconnectAttempt(attempt);
      const delay = Math.min(1000 * Math.pow(2, Math.min(attempt - 1, 4)), MAX_WS_BACKOFF_MS);
      retryTimer = window.setTimeout(connect, delay);
    };

    connect();

    return () => {
      closedByEffect = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, [config, scheduleDebouncedRefresh]);

  const derived = useMemo(() => {
    const collectorState = parseCollectorCheckpoint(checkpoints);
    const latestRecord = sensorRecords.length > 0 ? sensorRecords[sensorRecords.length - 1] : null;
    const latestValidPrediction =
      [...sensorRecords]
        .reverse()
        .find((r) => r.prediction_class !== null && r.input_complete === 1) ?? null;

    const serialStatus: SerialStatus = !backendConnected
      ? 'unavailable'
      : health?.serial ?? 'unavailable';

    const latestRecordAgeMs = latestRecord
      ? Math.max(0, nowMs - latestRecord.captured_at_unix_ns / 1e6)
      : null;

    const lastUpdateMs = Math.max(
      lastWsEventAt ?? 0,
      lastRestSuccessAt ?? 0,
      latestRecord ? latestRecord.captured_at_unix_ns / 1e6 : 0,
    );

    const isStale =
      !backendConnected ||
      serialStatus !== 'connected' ||
      (latestRecordAgeMs !== null && latestRecordAgeMs > STALE_THRESHOLD_MS);

    const outageActive = Boolean(
      collectorState?.outage || (latestRecord && latestRecord.missing_mask !== 0),
    );

    let wirelessLinkStatus: WirelessStatus = 'UNAVAILABLE';
    if (backendConnected && serialStatus === 'connected' && latestRecord) {
      if (outageActive) {
        wirelessLinkStatus = 'DISCONNECTED';
      } else if (
        latestRecord.prediction_class === 'DEGRADING' ||
        latestRecord.prediction_class === 'CRITICAL' ||
        (latestRecord.per !== null && latestRecord.per > 0)
      ) {
        wirelessLinkStatus = 'DEGRADING';
      } else if (!isStale) {
        wirelessLinkStatus = 'CONNECTED';
      }
    }

    // Derive auth status from DB events if WS hasn't observed an explicit AUTH line yet
    let effectiveAuthStatus: AuthStatus = authStatus;
    if (effectiveAuthStatus === 'UNAVAILABLE' && backendConnected) {
      if (outageActive) {
        effectiveAuthStatus = 'TIMEOUT';
      } else {
        const hasAuthEvidence = linkEvents.some(
          (e) =>
            e.event_type === 'field_serial_diagnostic' && e.details_json.includes('AUTH:'),
        );
        if (hasAuthEvidence) effectiveAuthStatus = 'AUTHENTICATED';
      }
    }

    const centralRfPackets = pendingPackets.filter((p) => p.packet_type === 'CENTRAL_RF');
    const centralPending = centralRfPackets.filter((p) => p.state === 'pending').length;
    const centralAcked = centralRfPackets.filter((p) => p.state === 'acked').length;
    const centralFailed = centralRfPackets.filter((p) => p.state === 'failed').length;
    const nonCentralPending = pendingPackets.filter(
      (p) => p.packet_type !== 'CENTRAL_RF' && p.state === 'pending',
    ).length;

    const cohorts = buildOutageCohorts(pendingPackets);
    const latestCohort = cohorts.length > 0 ? cohorts[0] : null;

    const recoveryStage = deriveRecoveryStage({
      backendConnected,
      outageActive,
      authStatus: effectiveAuthStatus,
      selectedCohort: latestCohort,
      centralPendingCount: centralPending,
      centralAckedCount: centralAcked,
    });

    const dbSecurityEvents = extractSecurityEventsFromDb(linkEvents);
    const liveSecurityEvents = [...wsSecurityEvents, ...dbSecurityEvents].sort(
      (a, b) => b.timestampMs - a.timestampMs,
    );

    const timeline = mapLinkEventsToTimeline(linkEvents, wsSecurityEvents);

    return {
      collectorState,
      latestRecord,
      latestValidPrediction,
      serialStatus,
      wirelessLinkStatus,
      effectiveAuthStatus,
      isStale,
      latestRecordAgeMs,
      lastUpdateMs: lastUpdateMs > 0 ? lastUpdateMs : null,
      outageActive,
      centralPending,
      centralAcked,
      centralFailed,
      nonCentralPending,
      cohorts,
      latestCohort,
      recoveryStage,
      liveSecurityEvents,
      timeline,
    };
  }, [
    authStatus,
    backendConnected,
    checkpoints,
    health,
    lastRestSuccessAt,
    lastWsEventAt,
    linkEvents,
    nowMs,
    pendingPackets,
    sensorRecords,
    wsSecurityEvents,
  ]);

  return {
    config,
    updateConfig,
    health,
    backendConnected,
    backendError,
    wsConnected,
    wsReconnectAttempt,
    loadingInitial,
    sensorRecords,
    pendingPackets,
    linkEvents,
    checkpoints,
    pulses,
    nowMs,
    refreshAll,
    ...derived,
  };
}
