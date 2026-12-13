export type SerialStatus = 'connected' | 'waiting_for_field' | 'disconnected' | 'unavailable';

export type WirelessStatus = 'CONNECTED' | 'DEGRADING' | 'DISCONNECTED' | 'UNAVAILABLE';

export type PredictionClass = 'HEALTHY' | 'DEGRADING' | 'CRITICAL';

export type AuthStatus = 'AUTHENTICATED' | 'REAUTHENTICATING' | 'TIMEOUT' | 'UNAVAILABLE';

export type RecoveryStage =
  | 'Connected'
  | 'Disconnected'
  | 'Pending Queue'
  | 'Reauthentication'
  | 'Synchronization'
  | 'Recovered';

export interface HealthResponse {
  status: string;
  serial: 'connected' | 'waiting_for_field' | 'disconnected';
  device: string | null;
  database: string;
}

export interface SensorRecord {
  record_id: string;
  source_node: string;
  sequence: number;
  window_start_ms: number;
  window_end_ms: number;
  captured_at_unix_ns: number;
  rssi_dbm: number | null;
  rssi_std_db: number | null;
  per: number | null;
  retry_rate: number | null;
  rtt_ms: number | null;
  jitter_ms: number | null;
  missing_mask: number;
  input_complete: number;
  prediction_class: PredictionClass | null;
  healthy_score: number | null;
  degrading_score: number | null;
  critical_score: number | null;
  inference_us: number | null;
}

export interface PendingPacket {
  packet_key: string;
  source_node: string;
  sequence: number;
  packet_type: string;
  payload_json: string;
  created_at_unix_ns: number;
  attempt_count: number;
  max_attempts: number;
  next_attempt_unix_ns: number | null;
  state: 'pending' | 'acked' | 'failed';
  acknowledged_at_unix_ns: number | null;
  last_error: string | null;
}

export interface LinkEvent {
  event_id: number;
  occurred_at_unix_ns: number;
  source_node: string | null;
  event_type: string;
  severity: 'debug' | 'info' | 'warning' | 'error' | 'critical';
  details_json: string;
  sensor_record_id: string | null;
}

export interface RecoveryCheckpoint {
  checkpoint_key: string;
  created_at_unix_ns: number;
  source_node: string | null;
  last_sequence: number | null;
  state_json: string;
  state_sha256: string;
}

export interface CollectorState {
  session?: string;
  last?: number;
  outage?: boolean | null;
}

export interface WsMessage {
  type: 'status' | 'update';
  serial?: 'connected' | 'waiting_for_field' | 'disconnected';
  device?: string | null;
  line?: string;
}

export interface BackendConfig {
  mode: 'proxy' | 'direct';
  baseUrl: string;
}

export interface OutageCohort {
  id: string;
  sourceNode: string;
  startSeq: number;
  endSeq: number;
  startedAtNs: number;
  endedAtNs: number;
  totalRecords: number;
  pendingCount: number;
  ackedCount: number;
  failedCount: number;
  recoveryPct: number;
  durationSec: number | null;
  complete: boolean;
  packets: PendingPacket[];
}

export interface LiveSecurityEvent {
  id: string;
  timestampMs: number;
  source: 'WebSocket' | 'link_events';
  kind: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  summary: string;
  sequence?: number;
}

export interface TimelineItem {
  id: string;
  timestampMs: number;
  label: string;
  rawType: string;
  severity: 'debug' | 'info' | 'warning' | 'error' | 'critical';
  sequence: number | null;
  source: string;
  details: string;
}

export interface ActivityPulses {
  usbSerialAt: number;
  uartAt: number;
  espNowAt: number;
  ackAt: number;
}

export interface BenchmarkEntry {
  id: string;
  category: 'physical' | 'synthetic' | 'custom';
  label: string;
  value: string;
  unit?: string;
  note?: string;
  addedAt?: string;
}
