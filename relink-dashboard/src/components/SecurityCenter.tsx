import { CheckCircle2, Lock, Shield, ShieldAlert } from 'lucide-react';
import type { AuthStatus, LiveSecurityEvent } from '../types/relink';
import { formatMsTime } from '../services/relinkClient';

interface SecurityCenterProps {
  backendConnected: boolean;
  authStatus: AuthStatus;
  liveEvents: LiveSecurityEvent[];
}

const HISTORICAL_VERIFIED_CONTROLS = [
  {
    name: 'HMAC-SHA256 Mutual Authentication',
    detail: 'Challenge-response mutual session establishment between Field ESP32 and Central ESP32.',
  },
  {
    name: 'Authenticated Heartbeat & ACK',
    detail: 'Every probe and ACK carries sequence-bound HMAC verification before RTT acceptance.',
  },
  {
    name: 'Fresh Session Establishment',
    detail: 'Session nonces and boot-scoped state prevent cross-reboot state confusion.',
  },
  {
    name: 'Replay Rejection',
    detail: 'Stale or replayed ACK sequence numbers are rejected at both ESP-NOW and SQLite collector layers.',
  },
  {
    name: 'Forged ACK Rejection',
    detail: 'Tampered CENTRAL_ACK payloads fail constant-time hmac.compare_digest verification.',
  },
  {
    name: 'Authenticated Delivery Receipts',
    detail: 'CENTRAL_RF queue entries transition to acked only after verified CENTRAL_ACK|... receipts.',
  },
  {
    name: 'Persistent Sequence Continuity',
    detail: 'NVS high-water mark on Field ESP32 + SQLite recovery_checkpoints prevent sequence regression.',
  },
];

export function SecurityCenter({
  backendConnected,
  authStatus,
  liveEvents,
}: SecurityCenterProps) {
  return (
    <section className="panel-surface rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/10">
            <Shield className="h-4 w-4 text-[#8B5CF6]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Security &amp; Authentication Center</h2>
            <p className="text-xs text-slate-400">
              Live security telemetry separated from historical verification · All shared keys remain server-side
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono-telemetry text-xs">
          <Lock className="h-3.5 w-3.5 text-slate-400" />
          <span className="text-slate-300">Auth: {authStatus}</span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Live Security Events */}
        <div className="panel-elevated rounded-lg p-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
              Live Security Events (Backend Stream)
            </h3>
            <span className="font-mono-telemetry text-[11px] text-slate-400">
              {liveEvents.length} events
            </span>
          </div>

          <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            {!backendConnected ? (
              <div className="rounded border border-dashed border-[#1F2437] p-4 text-center font-mono-telemetry text-xs text-slate-500">
                Unavailable — UNO Q backend offline
              </div>
            ) : liveEvents.length === 0 ? (
              <div className="rounded border border-dashed border-[#1F2437] p-4 text-center font-mono-telemetry text-xs text-slate-400">
                No live security events emitted in current window (AUTH/CENTRAL_ACK events appear here as received).
              </div>
            ) : (
              liveEvents.slice(0, 25).map((ev) => (
                <div
                  key={ev.id}
                  className="rounded border border-[#1F2437] bg-[#0B0D16] p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-white">
                      {ev.severity === 'critical' || ev.severity === 'error' ? (
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      {ev.kind}
                    </span>
                    <span className="font-mono-telemetry text-[10px] text-slate-400">
                      {formatMsTime(ev.timestampMs)} · {ev.source}
                    </span>
                  </div>
                  <div className="mt-1 truncate font-mono-telemetry text-[11px] text-slate-400">
                    {ev.summary}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Verified Historical Security Test Results */}
        <div className="panel-elevated rounded-lg p-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Verified Historical Security Test Results
            </h3>
            <span className="rounded border border-slate-700 bg-slate-800/60 px-2 py-0.5 font-mono-telemetry text-[10px] text-slate-300">
              HISTORICAL HARDWARE AUDIT
            </span>
          </div>

          <div className="mt-3 space-y-2">
            {HISTORICAL_VERIFIED_CONTROLS.map((item) => (
              <div
                key={item.name}
                className="flex items-start gap-2.5 rounded border border-[#1F2437] bg-[#0B0D16] p-2.5"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <div>
                  <div className="text-xs font-medium text-slate-200">{item.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
