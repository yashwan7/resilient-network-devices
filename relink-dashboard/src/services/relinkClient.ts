import type {
  AuthStatus,
  BackendConfig,
  CollectorState,
  HealthResponse,
  LinkEvent,
  LiveSecurityEvent,
  OutageCohort,
  PendingPacket,
  RecoveryCheckpoint,
  RecoveryStage,
  SensorRecord,
  TimelineItem,
} from '../types/relink';

const STORAGE_KEY = 'relink_backend_config_v1';

export const DEFAULT_BACKEND_CONFIG: BackendConfig = {
  mode: 'proxy',
  baseUrl: 'http://10.205.44.18:8087',
};

export function loadBackendConfig(): BackendConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BACKEND_CONFIG;
    const parsed = JSON.parse(raw) as Partial<BackendConfig>;
    return {
      mode: parsed.mode === 'direct' ? 'direct' : 'proxy',
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_BACKEND_CONFIG.baseUrl,
    };
  } catch {
    return DEFAULT_BACKEND_CONFIG;
  }
}

export function saveBackendConfig(cfg: BackendConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export function getRestUrl(cfg: BackendConfig, path: string): string {
  if (cfg.mode === 'proxy') return path;
  return `${cfg.baseUrl}${path}`;
}

export function getWsUrl(cfg: BackendConfig): string {
  if (cfg.mode === 'proxy') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  const url = new URL(cfg.baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws';
  url.search = '';
  return url.toString();
}

export async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 3500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchHealth(cfg: BackendConfig): Promise<HealthResponse> {
  return fetchJsonWithTimeout<HealthResponse>(getRestUrl(cfg, '/health'));
}

export async function fetchTable<T>(
  cfg: BackendConfig,
  table: 'sensor_records' | 'pending_packets' | 'link_events' | 'recovery_checkpoints',
): Promise<T[]> {
  return fetchJsonWithTimeout<T[]>(getRestUrl(cfg, `/api/${table}`));
}

export function parseCollectorCheckpoint(checkpoints: RecoveryCheckpoint[]): CollectorState | null {
  const cp = checkpoints.find((c) => c.checkpoint_key === 'collector');
  if (!cp) return null;
  try {
    return JSON.parse(cp.state_json) as CollectorState;
  } catch {
    return null;
  }
}

export function parsePayloadMissingMask(payloadJson: string): number {
  try {
    const parsed = JSON.parse(payloadJson) as { missing_mask?: number; recovery_priority?: number };
    return typeof parsed.missing_mask === 'number' ? parsed.missing_mask : 0;
  } catch {
    return 0;
  }
}

export function hasRecoveryPriority(payloadJson: string): boolean {
  try {
    const parsed = JSON.parse(payloadJson) as { recovery_priority?: number };
    return parsed.recovery_priority === 1;
  } catch {
    return false;
  }
}

/**
 * Group CENTRAL_RF outage/priority records into distinct outage cohorts so recovery %
 * is calculated strictly from the selected outage cohort, never the entire database.
 */
export function buildOutageCohorts(packets: PendingPacket[]): OutageCohort[] {
  const central = packets
    .filter((p) => p.packet_type === 'CENTRAL_RF')
    .filter((p) => parsePayloadMissingMask(p.payload_json) > 0 || hasRecoveryPriority(p.payload_json))
    .slice()
    .sort((a, b) => a.created_at_unix_ns - b.created_at_unix_ns);

  if (central.length === 0) return [];

  const groups: PendingPacket[][] = [];
  let current: PendingPacket[] = [central[0]];

  for (let i = 1; i < central.length; i++) {
    const prev = central[i - 1];
    const curr = central[i];
    const sameNode = prev.source_node === curr.source_node;
    const seqGap = curr.sequence - prev.sequence;
    const timeGapNs = curr.created_at_unix_ns - prev.created_at_unix_ns;
    // Start a new cohort if source_node changed, sequence jumped by > 15, or > 30s elapsed
    if (!sameNode || seqGap > 15 || seqGap < 0 || timeGapNs > 30_000_000_000) {
      groups.push(current);
      current = [curr];
    } else {
      current.push(curr);
    }
  }
  groups.push(current);

  return groups
    .map((group) => {
      const first = group[0];
      const last = group[group.length - 1];
      const pendingCount = group.filter((p) => p.state === 'pending').length;
      const ackedCount = group.filter((p) => p.state === 'acked').length;
      const failedCount = group.filter((p) => p.state === 'failed').length;
      const total = group.length;
      const complete = total > 0 && pendingCount === 0 && failedCount === 0 && ackedCount === total;
      const ackTimes = group
        .map((p) => p.acknowledged_at_unix_ns)
        .filter((v): v is number => typeof v === 'number' && v > 0);
      const maxAckNs = ackTimes.length > 0 ? Math.max(...ackTimes) : null;
      const durationSec =
        complete && maxAckNs !== null
          ? Math.max(0, (maxAckNs - first.created_at_unix_ns) / 1e9)
          : null;

      return {
        id: `${first.source_node}:${first.sequence}-${last.sequence}`,
        sourceNode: first.source_node,
        startSeq: first.sequence,
        endSeq: last.sequence,
        startedAtNs: first.created_at_unix_ns,
        endedAtNs: last.created_at_unix_ns,
        totalRecords: total,
        pendingCount,
        ackedCount,
        failedCount,
        recoveryPct: total > 0 ? (ackedCount / total) * 100 : 0,
        durationSec,
        complete,
        packets: group,
      };
    })
    .reverse(); // most recent cohort first
}

export function deriveRecoveryStage(params: {
  backendConnected: boolean;
  outageActive: boolean;
  authStatus: AuthStatus;
  selectedCohort: OutageCohort | null;
  centralPendingCount: number;
  centralAckedCount: number;
}): RecoveryStage {
  const { backendConnected, outageActive, authStatus, selectedCohort, centralPendingCount, centralAckedCount } =
    params;

  if (!backendConnected) return 'Connected';
  if (outageActive) {
    return centralPendingCount > 0 ? 'Pending Queue' : 'Disconnected';
  }
  if (authStatus === 'REAUTHENTICATING' || authStatus === 'TIMEOUT') {
    return 'Reauthentication';
  }
  if (selectedCohort) {
    if (!selectedCohort.complete && selectedCohort.pendingCount > 0) {
      return 'Synchronization';
    }
    if (selectedCohort.complete) {
      return 'Recovered';
    }
  }
  if (centralPendingCount > 0) return 'Synchronization';
  if (centralAckedCount > 0) return 'Recovered';
  return 'Connected';
}

const EVENT_LABELS: Record<string, string> = {
  service_started: 'UNO Q Service Started',
  serial_connected: 'Field USB Serial Connected',
  serial_disconnected: 'Field USB Serial Disconnected',
  field_serial_start: 'Device Restarted (Field Serial Boot)',
  wireless_outage: 'Communication Outage',
  wireless_recovery: 'Peer Rediscovered / Wireless Recovery',
  LINK_WARNING: 'Link Degradation Warning (TinyML)',
  MEASUREMENT_UNAVAILABLE: 'Measurement Unavailable (Outage)',
  nxp_response: 'NXP Edge Response',
  field_forwarded_error: 'NXP Transport Diagnostic',
  field_serial_diagnostic: 'Authenticated Link Diagnostic',
  input_rejected: 'Invalid / Rejected Frame',
  serial_noise_discarded: 'Serial Noise Discarded',
  central_queue_dispatch_error: 'Central Queue Dispatch Error',
  sync_retry_exhausted: 'Sync Retry Exhausted',
};

export function mapLinkEventsToTimeline(
  events: LinkEvent[],
  wsSecurityEvents: LiveSecurityEvent[],
): TimelineItem[] {
  const dbItems: TimelineItem[] = events.map((ev) => {
    let seq: number | null = null;
    let details = ev.details_json;
    try {
      const parsed = JSON.parse(ev.details_json) as Record<string, unknown>;
      if (typeof parsed.sequence === 'number') seq = parsed.sequence;
      else if (typeof parsed.feature_sequence === 'number') seq = parsed.feature_sequence;
      else if (typeof parsed.last_sequence === 'number') seq = parsed.last_sequence;
      details = JSON.stringify(parsed);
    } catch {
      // keep raw
    }

    let severity = ev.severity;
    if (ev.event_type === 'wireless_outage' || ev.event_type === 'serial_disconnected') {
      severity = 'critical';
    } else if (ev.event_type === 'LINK_WARNING' || ev.event_type === 'input_rejected') {
      severity = 'warning';
    }

    return {
      id: `db-${ev.event_id}`,
      timestampMs: Math.floor(ev.occurred_at_unix_ns / 1e6),
      label: EVENT_LABELS[ev.event_type] ?? ev.event_type,
      rawType: ev.event_type,
      severity,
      sequence: seq,
      source: ev.source_node ?? 'uno_q_service',
      details,
    };
  });

  const wsItems: TimelineItem[] = wsSecurityEvents.map((ev) => ({
    id: ev.id,
    timestampMs: ev.timestampMs,
    label: ev.kind,
    rawType: ev.kind,
    severity: ev.severity,
    sequence: ev.sequence ?? null,
    source: ev.source,
    details: ev.summary,
  }));

  return [...wsItems, ...dbItems]
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, 120);
}

export function extractSecurityEventsFromDb(events: LinkEvent[]): LiveSecurityEvent[] {
  const securityTypes = new Set([
    'field_serial_diagnostic',
    'input_rejected',
    'wireless_recovery',
    'wireless_outage',
    'field_serial_start',
  ]);
  return events
    .filter((ev) => securityTypes.has(ev.event_type))
    .map((ev) => {
      let seq: number | undefined;
      try {
        const parsed = JSON.parse(ev.details_json) as Record<string, unknown>;
        if (typeof parsed.sequence === 'number') seq = parsed.sequence;
      } catch {
        // ignore
      }
      return {
        id: `db-sec-${ev.event_id}`,
        timestampMs: Math.floor(ev.occurred_at_unix_ns / 1e6),
        source: 'link_events' as const,
        kind: EVENT_LABELS[ev.event_type] ?? ev.event_type,
        severity:
          ev.severity === 'critical' || ev.severity === 'error' || ev.severity === 'warning'
            ? ev.severity
            : 'info',
        summary: ev.details_json,
        sequence: seq,
      };
    });
}

export function formatNsTime(ns: number | null | undefined): string {
  if (!ns || ns <= 0) return '—';
  return new Date(ns / 1e6).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatMsTime(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return '—';
  return new Date(ms).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function mergeSensorHistory(
  existing: SensorRecord[],
  incoming: SensorRecord[],
): SensorRecord[] {
  const byId = new Map<string, SensorRecord>();
  for (const r of existing) byId.set(r.record_id, r);
  for (const r of incoming) byId.set(r.record_id, r);
  const cutoffNs = (Date.now() - 10 * 60 * 1000) * 1e6; // keep up to 10m in memory
  return Array.from(byId.values())
    .filter((r) => r.captured_at_unix_ns >= cutoffNs || incoming.some((i) => i.record_id === r.record_id))
    .sort((a, b) => a.captured_at_unix_ns - b.captured_at_unix_ns)
    .slice(-1500);
}
