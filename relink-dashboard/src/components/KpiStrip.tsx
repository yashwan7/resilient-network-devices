import {
  Activity,
  AlertOctagon,
  Clock,
  Cpu,
  Layers,
  Radio,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { AuthStatus, SensorRecord, WirelessStatus } from '../types/relink';

interface KpiStripProps {
  backendConnected: boolean;
  wirelessLinkStatus: WirelessStatus;
  latestRecord: SensorRecord | null;
  authStatus: AuthStatus;
  centralPending: number;
  centralAcked: number;
  nonCentralPending: number;
  outageActive: boolean;
}

function statusTone(status: WirelessStatus) {
  switch (status) {
    case 'CONNECTED':
      return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
    case 'DEGRADING':
      return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
    case 'DISCONNECTED':
      return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
    default:
      return 'text-slate-400 border-slate-700 bg-slate-800/40';
  }
}

export function KpiStrip({
  backendConnected,
  wirelessLinkStatus,
  latestRecord,
  authStatus,
  centralPending,
  centralAcked,
  nonCentralPending,
  outageActive,
}: KpiStripProps) {
  // Never show HEALTHY just because backend is connected
  const tinymlText = !backendConnected
    ? 'UNAVAILABLE'
    : !latestRecord
      ? 'UNAVAILABLE'
      : latestRecord.missing_mask !== 0
        ? 'LINK OUTAGE'
        : latestRecord.prediction_class ?? 'INFERENCE UNAVAILABLE';

  const tinymlColor =
    tinymlText === 'HEALTHY'
      ? 'text-emerald-400'
      : tinymlText === 'DEGRADING'
        ? 'text-amber-400'
        : tinymlText === 'CRITICAL' || tinymlText === 'LINK OUTAGE'
          ? 'text-rose-400'
          : 'text-slate-400';

  const rssiText =
    backendConnected && latestRecord && latestRecord.rssi_dbm !== null
      ? `${latestRecord.rssi_dbm.toFixed(1)} dBm`
      : latestRecord && outageActive
        ? 'NA (OUTAGE)'
        : 'UNAVAILABLE';

  const latencyText =
    backendConnected && latestRecord && latestRecord.inference_us !== null
      ? `${(latestRecord.inference_us / 1000).toFixed(3)} ms`
      : latestRecord && outageActive
        ? 'SKIPPED'
        : 'UNAVAILABLE';

  const perText =
    backendConnected && latestRecord && latestRecord.per !== null
      ? `${(latestRecord.per * 100).toFixed(1)}%`
      : 'UNAVAILABLE';

  const cards = [
    {
      label: 'Wireless Link Status',
      value: wirelessLinkStatus,
      sub: backendConnected ? 'ESP-NOW Peer (Central)' : 'Backend offline',
      icon: Radio,
      badgeClass: statusTone(wirelessLinkStatus),
      valueClass:
        wirelessLinkStatus === 'CONNECTED'
          ? 'text-emerald-400'
          : wirelessLinkStatus === 'DEGRADING'
            ? 'text-amber-400'
            : wirelessLinkStatus === 'DISCONNECTED'
              ? 'text-rose-400'
              : 'text-slate-400',
    },
    {
      label: 'TinyML Predicted State',
      value: tinymlText,
      sub: latestRecord ? `Seq #${latestRecord.sequence}` : 'No records',
      icon: Cpu,
      valueClass: tinymlColor,
    },
    {
      label: 'RSSI',
      value: rssiText,
      sub:
        latestRecord && latestRecord.rssi_std_db !== null
          ? `σ ${latestRecord.rssi_std_db.toFixed(2)} dB`
          : '500 ms window',
      icon: Activity,
      valueClass:
        latestRecord && latestRecord.rssi_dbm !== null ? 'text-[#22D3EE]' : 'text-slate-400',
    },
    {
      label: 'Latest Inference Latency',
      value: latencyText,
      sub:
        latestRecord && latestRecord.inference_us !== null
          ? `${latestRecord.inference_us} µs · INT8`
          : 'NXP FRDM-MCXN236',
      icon: Clock,
      valueClass:
        latestRecord && latestRecord.inference_us !== null ? 'text-[#8B5CF6]' : 'text-slate-400',
    },
    {
      label: 'Packet Error Rate',
      value: perText,
      sub:
        latestRecord && latestRecord.retry_rate !== null
          ? `Retry ${(latestRecord.retry_rate * 100).toFixed(1)}%`
          : '10-probe window',
      icon: AlertOctagon,
      valueClass:
        latestRecord && latestRecord.per !== null
          ? latestRecord.per >= 0.5
            ? 'text-rose-400'
            : latestRecord.per > 0
              ? 'text-amber-400'
              : 'text-emerald-400'
          : 'text-slate-400',
    },
    {
      label: 'Pending Delivery Queue',
      value: backendConnected ? `${centralPending}` : 'UNAVAILABLE',
      sub: backendConnected
        ? `CENTRAL_RF pending · ${nonCentralPending} local`
        : 'SQLite queue',
      icon: Layers,
      valueClass:
        !backendConnected
          ? 'text-slate-400'
          : centralPending > 0
            ? 'text-amber-400'
            : 'text-emerald-400',
    },
    {
      label: 'Authentication Status',
      value: authStatus,
      sub:
        authStatus === 'UNAVAILABLE'
          ? 'Awaiting AUTH event on WS'
          : 'HMAC-SHA256 mutual',
      icon: ShieldCheck,
      valueClass:
        authStatus === 'AUTHENTICATED'
          ? 'text-emerald-400'
          : authStatus === 'TIMEOUT'
            ? 'text-rose-400'
            : authStatus === 'REAUTHENTICATING'
              ? 'text-amber-400'
              : 'text-slate-400',
    },
    {
      label: 'Recovered Packet Count',
      value: backendConnected ? `${centralAcked}` : 'UNAVAILABLE',
      sub: 'Verified CENTRAL_ACKs',
      icon: RotateCcw,
      valueClass: backendConnected ? 'text-[#22D3EE]' : 'text-slate-400',
    },
  ];

  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="panel-surface rounded-lg p-3.5 transition hover:border-[#2B324C]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {card.label}
              </span>
              <Icon className="h-4 w-4 text-slate-500" />
            </div>
            <div className={`mt-2 font-mono-telemetry text-xl font-semibold ${card.valueClass}`}>
              {card.value}
            </div>
            <div className="mt-1 font-mono-telemetry text-[11px] text-slate-500">{card.sub}</div>
          </div>
        );
      })}
    </section>
  );
}
