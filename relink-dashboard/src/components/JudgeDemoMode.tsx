import { Minimize2, Radio, ShieldCheck } from 'lucide-react';
import { HardwareTopology } from './HardwareTopology';
import { RfIntelligenceCharts } from './RfIntelligenceCharts';
import { EventTimeline } from './EventTimeline';
import type {
  ActivityPulses,
  AuthStatus,
  HealthResponse,
  OutageCohort,
  RecoveryStage,
  SensorRecord,
  SerialStatus,
  TimelineItem,
  WirelessStatus,
} from '../types/relink';

interface JudgeDemoModeProps {
  onExit: () => void;
  backendConnected: boolean;
  health: HealthResponse | null;
  serialStatus: SerialStatus;
  wirelessLinkStatus: WirelessStatus;
  authStatus: AuthStatus;
  recoveryStage: RecoveryStage;
  latestRecord: SensorRecord | null;
  sensorRecords: SensorRecord[];
  pulses: ActivityPulses;
  nowMs: number;
  isStale: boolean;
  centralPending: number;
  centralAcked: number;
  latestCohort: OutageCohort | null;
  timeline: TimelineItem[];
}

export function JudgeDemoMode({
  onExit,
  backendConnected,
  health,
  serialStatus,
  wirelessLinkStatus,
  authStatus,
  recoveryStage,
  latestRecord,
  sensorRecords,
  pulses,
  nowMs,
  isStale,
  centralPending,
  centralAcked,
  latestCohort,
  timeline,
}: JudgeDemoModeProps) {
  const tinymlState = !backendConnected
    ? 'UNAVAILABLE'
    : !latestRecord
      ? 'UNAVAILABLE'
      : latestRecord.missing_mask !== 0
        ? 'LINK OUTAGE'
        : latestRecord.prediction_class ?? 'INFERENCE UNAVAILABLE';

  const tinymlBannerTone =
    tinymlState === 'HEALTHY'
      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
      : tinymlState === 'DEGRADING'
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
        : tinymlState === 'CRITICAL' || tinymlState === 'LINK OUTAGE'
          ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
          : 'border-slate-700 bg-slate-800/50 text-slate-300';

  const linkBannerTone =
    wirelessLinkStatus === 'CONNECTED'
      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
      : wirelessLinkStatus === 'DEGRADING'
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
        : wirelessLinkStatus === 'DISCONNECTED'
          ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
          : 'border-slate-700 bg-slate-800/50 text-slate-300';

  return (
    <div className="min-h-screen bg-[#08090F] p-4 text-[#E6E8F0] sm:p-6">
      <div className="mx-auto max-w-[1720px] space-y-4">
        {/* Large Presentation Top Bar */}
        <div className="panel-surface flex flex-wrap items-center justify-between gap-4 rounded-xl px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Radio className="h-6 w-6 text-[#8B5CF6]" />
            <div>
              <div className="flex items-center gap-3">
                <span className="text-xl font-bold tracking-tight text-white">RELINK</span>
                <span className="text-sm text-slate-400">Live Hardware Demonstration</span>
              </div>
              <div className="text-xs text-slate-400">
                Predict. Preserve. Rediscover. Authenticate. Synchronize. Recover.
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className={`rounded-lg border px-4 py-2 font-mono-telemetry text-sm font-bold ${linkBannerTone}`}>
              LINK: {wirelessLinkStatus}
            </div>
            <div className={`rounded-lg border px-4 py-2 font-mono-telemetry text-sm font-bold ${tinymlBannerTone}`}>
              TINYML: {tinymlState}
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-[#262C42] bg-[#11131D] px-4 py-2 font-mono-telemetry text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-[#22D3EE]" />
              AUTH: {authStatus}
            </div>
            <button
              type="button"
              onClick={onExit}
              className="flex items-center gap-2 rounded-lg border border-[#8B5CF6]/50 bg-[#8B5CF6]/20 px-4 py-2 text-sm font-medium text-white hover:bg-[#8B5CF6]/30"
            >
              <Minimize2 className="h-4 w-4" />
              Exit Presentation
            </button>
          </div>
        </div>

        {/* High-Visibility KPI Row */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="panel-surface rounded-xl p-4">
            <div className="text-xs uppercase tracking-wider text-slate-400">RSSI</div>
            <div className="mt-1 font-mono-telemetry text-3xl font-bold text-[#22D3EE]">
              {latestRecord?.rssi_dbm != null ? `${latestRecord.rssi_dbm.toFixed(1)} dBm` : 'NA'}
            </div>
          </div>
          <div className="panel-surface rounded-xl p-4">
            <div className="text-xs uppercase tracking-wider text-slate-400">Packet Error Rate</div>
            <div
              className={`mt-1 font-mono-telemetry text-3xl font-bold ${
                latestRecord?.per != null && latestRecord.per >= 0.5
                  ? 'text-rose-400'
                  : 'text-emerald-400'
              }`}
            >
              {latestRecord?.per != null ? `${(latestRecord.per * 100).toFixed(1)}%` : 'NA'}
            </div>
          </div>
          <div className="panel-surface rounded-xl p-4">
            <div className="text-xs uppercase tracking-wider text-slate-400">Pending CENTRAL_RF</div>
            <div className="mt-1 font-mono-telemetry text-3xl font-bold text-amber-400">
              {backendConnected ? centralPending : 'NA'}
            </div>
          </div>
          <div className="panel-surface rounded-xl p-4">
            <div className="text-xs uppercase tracking-wider text-slate-400">Recovered Records</div>
            <div className="mt-1 font-mono-telemetry text-3xl font-bold text-emerald-400">
              {backendConnected ? centralAcked : 'NA'}
            </div>
          </div>
          <div className="panel-surface rounded-xl p-4">
            <div className="text-xs uppercase tracking-wider text-slate-400">NXP Latency</div>
            <div className="mt-1 font-mono-telemetry text-3xl font-bold text-[#8B5CF6]">
              {latestRecord?.inference_us != null
                ? `${(latestRecord.inference_us / 1000).toFixed(3)} ms`
                : 'NA'}
            </div>
          </div>
        </div>

        {/* Topology + Recovery Progress */}
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <HardwareTopology
              backendConnected={backendConnected}
              health={health}
              serialStatus={serialStatus}
              wirelessLinkStatus={wirelessLinkStatus}
              authStatus={authStatus}
              recoveryStage={recoveryStage}
              latestRecord={latestRecord}
              pulses={pulses}
              nowMs={nowMs}
              isStale={isStale}
              compact
            />
          </div>

          <div className="panel-surface flex flex-col justify-between rounded-lg p-4">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
                Outage Cohort Recovery
              </h2>
              <div className="mt-3 font-mono-telemetry text-xs text-slate-400">
                Stage: <span className="text-white">{recoveryStage}</span>
              </div>
              {latestCohort ? (
                <div className="mt-4 space-y-2.5">
                  <div className="flex justify-between font-mono-telemetry text-sm">
                    <span className="text-slate-300">
                      Seq {latestCohort.startSeq}–{latestCohort.endSeq}
                    </span>
                    <span className={latestCohort.complete ? 'text-emerald-400' : 'text-amber-400'}>
                      {latestCohort.recoveryPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-4 overflow-hidden rounded-full border border-[#1F2437] bg-[#0B0D16]">
                    <div
                      className={`h-full transition-all duration-300 ${
                        latestCohort.complete ? 'bg-emerald-400' : 'bg-[#22D3EE]'
                      }`}
                      style={{ width: `${latestCohort.recoveryPct}%` }}
                    />
                  </div>
                  <div className="font-mono-telemetry text-xs text-slate-400">
                    {latestCohort.ackedCount}/{latestCohort.totalRecords} verified receipts
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded border border-dashed border-[#1F2437] p-4 font-mono-telemetry text-xs text-slate-500">
                  No active outage cohort in latest 100 rows
                </div>
              )}
            </div>

            <div className="mt-4 border-t border-[#1F2437] pt-3">
              <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
                TinyML Class Scores
              </div>
              <div className="mt-2 space-y-2 font-mono-telemetry text-xs">
                <div className="flex justify-between">
                  <span className="text-emerald-400">HEALTHY</span>
                  <span>
                    {latestRecord?.healthy_score != null
                      ? `${(latestRecord.healthy_score * 100).toFixed(1)}%`
                      : 'NA'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-amber-400">DEGRADING</span>
                  <span>
                    {latestRecord?.degrading_score != null
                      ? `${(latestRecord.degrading_score * 100).toFixed(1)}%`
                      : 'NA'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-rose-400">CRITICAL</span>
                  <span>
                    {latestRecord?.critical_score != null
                      ? `${(latestRecord.critical_score * 100).toFixed(1)}%`
                      : 'NA'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Signal Strength & PER + Timeline */}
        <RfIntelligenceCharts
          records={sensorRecords}
          backendConnected={backendConnected}
          isStale={isStale}
          singleChartMode
        />

        <EventTimeline items={timeline} backendConnected={backendConnected} maxItems={12} />
      </div>
    </div>
  );
}
