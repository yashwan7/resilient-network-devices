import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Clock, Layers, ShieldCheck } from 'lucide-react';
import type {
  AuthStatus,
  OutageCohort,
  PendingPacket,
  RecoveryStage,
} from '../types/relink';
import { formatNsTime } from '../services/relinkClient';

interface RecoveryCenterProps {
  backendConnected: boolean;
  pendingPackets: PendingPacket[];
  cohorts: OutageCohort[];
  recoveryStage: RecoveryStage;
  authStatus: AuthStatus;
  centralPending: number;
  centralAcked: number;
  centralFailed: number;
  nonCentralPending: number;
}

const STAGES: RecoveryStage[] = [
  'Connected',
  'Disconnected',
  'Pending Queue',
  'Reauthentication',
  'Synchronization',
  'Recovered',
];

export function RecoveryCenter({
  backendConnected,
  pendingPackets,
  cohorts,
  recoveryStage,
  authStatus,
  centralPending,
  centralAcked,
  centralFailed,
  nonCentralPending,
}: RecoveryCenterProps) {
  const [selectedCohortId, setSelectedCohortId] = useState<string>('');

  const selectedCohort = cohorts.find((c) => c.id === selectedCohortId) ?? cohorts[0] ?? null;
  const activeStageIndex = STAGES.indexOf(recoveryStage);

  // Build queue growth & draining curve over time from CENTRAL_RF timestamps
  const queueSeries = useMemo(() => {
    const central = pendingPackets.filter((p) => p.packet_type === 'CENTRAL_RF');
    if (central.length === 0) return [];

    const events: { tsNs: number; deltaPending: number; deltaAcked: number }[] = [];
    for (const p of central) {
      events.push({ tsNs: p.created_at_unix_ns, deltaPending: 1, deltaAcked: 0 });
      if (p.state === 'acked' && p.acknowledged_at_unix_ns) {
        events.push({ tsNs: p.acknowledged_at_unix_ns, deltaPending: -1, deltaAcked: 1 });
      }
    }
    events.sort((a, b) => a.tsNs - b.tsNs);

    let pending = 0;
    let acked = 0;
    const points: { ts: number; time: string; pending: number; acked: number }[] = [];
    for (const ev of events) {
      pending = Math.max(0, pending + ev.deltaPending);
      acked += ev.deltaAcked;
      const ts = Math.round(ev.tsNs / 1e6);
      points.push({
        ts,
        time: formatNsTime(ev.tsNs),
        pending,
        acked,
      });
    }
    return points.slice(-120);
  }, [pendingPackets]);

  const otherTypesCount = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of pendingPackets) {
      if (p.packet_type !== 'CENTRAL_RF') {
        counts[p.packet_type] = (counts[p.packet_type] ?? 0) + 1;
      }
    }
    return counts;
  }, [pendingPackets]);

  return (
    <section className="panel-surface rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-[#22D3EE]/40 bg-[#22D3EE]/10">
            <Layers className="h-4 w-4 text-[#22D3EE]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              Recovery &amp; Synchronization Center
            </h2>
            <p className="text-xs text-slate-400">
              CENTRAL_RF durable delivery queue · Cohort-scoped recovery progress · HMAC-SHA256 receipt verification
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono-telemetry text-xs">
          <span
            className={`rounded border px-2.5 py-1 ${
              selectedCohort?.complete
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : centralPending > 0
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-800/40 text-slate-300'
            }`}
          >
            {selectedCohort
              ? selectedCohort.complete
                ? 'SYNC COMPLETE (RECEIPTS VERIFIED)'
                : 'SYNCHRONIZING COHORT'
              : backendConnected
                ? 'NO OUTAGE COHORT'
                : 'BACKEND OFFLINE'}
          </span>
        </div>
      </div>

      {/* 6-Stage Visual Recovery Pipeline */}
      <div className="mt-4">
        <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
          Recovery State Pipeline (Backend Evidence Driven)
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {STAGES.map((stage, idx) => {
            const isCurrent = stage === recoveryStage;
            const isCompleted = idx < activeStageIndex;
            const tone = !backendConnected
              ? 'border-[#1F2437] bg-[#0B0D16] text-slate-500'
              : isCurrent
                ? stage === 'Disconnected'
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                  : stage === 'Recovered'
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#22D3EE]/60 bg-[#22D3EE]/15 text-[#22D3EE]'
                : isCompleted
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400/90'
                  : 'border-[#1F2437] bg-[#0B0D16] text-slate-500';
            return (
              <div key={stage} className={`rounded-md border px-3 py-2 text-center ${tone}`}>
                <div className="font-mono-telemetry text-[10px] opacity-70">0{idx + 1}</div>
                <div className="mt-0.5 text-xs font-medium">{stage}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Queue Metrics & Selected Cohort Progress */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 font-mono-telemetry">
            <div className="panel-elevated rounded-lg p-3">
              <div className="text-[10px] uppercase text-slate-400">CENTRAL_RF Pending</div>
              <div className="mt-1 text-xl font-semibold text-amber-400">
                {backendConnected ? centralPending : 'NA'}
              </div>
            </div>
            <div className="panel-elevated rounded-lg p-3">
              <div className="text-[10px] uppercase text-slate-400">CENTRAL_RF Acked</div>
              <div className="mt-1 text-xl font-semibold text-emerald-400">
                {backendConnected ? centralAcked : 'NA'}
              </div>
            </div>
            <div className="panel-elevated rounded-lg p-3">
              <div className="text-[10px] uppercase text-slate-400">CENTRAL_RF Failed</div>
              <div className="mt-1 text-xl font-semibold text-rose-400">
                {backendConnected ? centralFailed : 'NA'}
              </div>
            </div>
            <div className="panel-elevated rounded-lg p-3">
              <div className="text-[10px] uppercase text-slate-400">Other Queue Rows</div>
              <div className="mt-1 text-xl font-semibold text-slate-300">
                {backendConnected ? nonCentralPending : 'NA'}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500">
                {Object.entries(otherTypesCount)
                  .map(([k, v]) => `${k}:${v}`)
                  .join(' · ') || 'RF / OUTAGE / NXP'}
              </div>
            </div>
          </div>

          {/* Receipt Validation Status */}
          <div className="panel-elevated rounded-lg p-3.5 text-xs">
            <div className="flex items-center gap-2 font-medium text-white">
              <ShieldCheck className="h-4 w-4 text-[#22D3EE]" />
              <span>Delivery Receipt Validation</span>
            </div>
            <p className="mt-1.5 text-slate-400">
              `CENTRAL_RF` entries cannot be acknowledged via `/sync/ack` (HTTP 403); they require a verified HMAC-SHA256 `CENTRAL_ACK` frame from Central ESP32.
            </p>
            <div className="mt-2 font-mono-telemetry text-[11px] text-slate-300">
              Link Auth: <span className="text-white">{authStatus}</span>
            </div>
          </div>
        </div>

        {/* Selected Outage Cohort Progress */}
        <div className="panel-elevated rounded-lg p-3.5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Selected Outage Cohort Recovery
              </h3>
              <p className="text-[11px] text-slate-400">
                Calculated strictly from this cohort&apos;s `CENTRAL_RF` records (never entire historical DB)
              </p>
            </div>
            {cohorts.length > 0 && (
              <select
                value={selectedCohort?.id ?? ''}
                onChange={(e) => setSelectedCohortId(e.target.value)}
                className="rounded border border-[#262C42] bg-[#0B0D16] px-2.5 py-1 font-mono-telemetry text-xs text-slate-200"
              >
                {cohorts.map((c) => (
                  <option key={c.id} value={c.id}>
                    Seq {c.startSeq}–{c.endSeq} ({c.ackedCount}/{c.totalRecords})
                  </option>
                ))}
              </select>
            )}
          </div>

          {!selectedCohort ? (
            <div className="mt-4 rounded border border-dashed border-[#1F2437] p-6 text-center font-mono-telemetry text-xs text-slate-500">
              {backendConnected
                ? 'No CENTRAL_RF outage cohorts found in latest 100 pending_packets rows.'
                : 'Backend offline — outage cohort unavailable.'}
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono-telemetry text-xs">
                <span className="text-slate-300">
                  Cohort Seq #{selectedCohort.startSeq} → #{selectedCohort.endSeq} ({selectedCohort.totalRecords} records)
                </span>
                <span className={selectedCohort.complete ? 'text-emerald-400' : 'text-amber-400'}>
                  {selectedCohort.recoveryPct.toFixed(1)}% ({selectedCohort.ackedCount}/{selectedCohort.totalRecords} verified)
                </span>
              </div>

              <div className="h-3 overflow-hidden rounded-full border border-[#1F2437] bg-[#0B0D16]">
                <div
                  className={`h-full transition-all duration-300 ${
                    selectedCohort.complete ? 'bg-emerald-400' : 'bg-[#22D3EE]'
                  }`}
                  style={{ width: `${selectedCohort.recoveryPct}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono-telemetry text-[11px] sm:grid-cols-4">
                <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                  <div className="text-slate-500">STARTED</div>
                  <div className="text-slate-200">{formatNsTime(selectedCohort.startedAtNs)}</div>
                </div>
                <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                  <div className="text-slate-500">PENDING</div>
                  <div className="text-amber-400">{selectedCohort.pendingCount}</div>
                </div>
                <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                  <div className="text-slate-500">RECOVERED</div>
                  <div className="text-emerald-400">{selectedCohort.ackedCount}</div>
                </div>
                <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                  <div className="text-slate-500">DURATION</div>
                  <div className="flex items-center gap-1 text-slate-200">
                    {selectedCohort.complete ? (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                        <span>
                          {selectedCohort.durationSec !== null
                            ? `${selectedCohort.durationSec.toFixed(2)}s`
                            : 'Verified'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3 text-amber-400" />
                        <span>In progress</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Queue Growth & Draining Chart */}
          <div className="mt-4 border-t border-[#1F2437] pt-3">
            <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Queue Growth &amp; Draining (`CENTRAL_RF`)
            </div>
            <div className="h-36 w-full">
              {queueSeries.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded border border-dashed border-[#1F2437] font-mono-telemetry text-xs text-slate-500">
                  No CENTRAL_RF queue timeline data
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={queueSeries} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#1B2032" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="time"
                      tick={{ fill: '#64748B', fontSize: 10 }}
                      stroke="#1F2437"
                      minTickGap={25}
                    />
                    <YAxis tick={{ fill: '#64748B', fontSize: 10 }} stroke="#1F2437" width={36} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0D101A',
                        borderColor: '#28304A',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    />
                    <Area
                      type="stepAfter"
                      dataKey="pending"
                      name="Pending"
                      stroke="#FBBF24"
                      fill="#FBBF24"
                      fillOpacity={0.18}
                      isAnimationActive={false}
                    />
                    <Area
                      type="stepAfter"
                      dataKey="acked"
                      name="Acked"
                      stroke="#34D399"
                      fill="#34D399"
                      fillOpacity={0.14}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
