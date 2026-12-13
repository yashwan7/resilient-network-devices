import { ArrowRight, Flame, GitCompare, ShieldCheck } from 'lucide-react';

const WITHOUT_TINYML = [
  'Normal communication',
  'Link failure',
  'Heartbeat timeout',
  'Reactive recovery',
];

const WITH_RELINK = [
  'RF feature monitoring',
  'TinyML assessment',
  'Recovery readiness',
  'Link failure detection',
  'Authenticated reconnection',
  'Persistent synchronization',
];

export function ComparisonAndSmartCity() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Without TinyML vs With RELINK */}
      <section className="panel-surface rounded-lg p-4">
        <div className="flex items-center gap-2 border-b border-[#1F2437] pb-3">
          <GitCompare className="h-4 w-4 text-[#8B5CF6]" />
          <div>
            <h2 className="text-sm font-semibold text-white">
              Without TinyML vs With RELINK
            </h2>
            <p className="text-xs text-slate-400">
              Architectural comparison (no unmeasured comparative speedup claimed)
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div className="panel-elevated rounded-lg p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Without TinyML (Reactive)
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
              {WITHOUT_TINYML.map((step, i) => (
                <div key={step} className="flex items-center gap-1.5">
                  <span className="rounded border border-slate-700 bg-[#0B0D16] px-2.5 py-1 text-slate-300">
                    {step}
                  </span>
                  {i < WITHOUT_TINYML.length - 1 && (
                    <ArrowRight className="h-3.5 w-3.5 text-slate-600" />
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="panel-elevated rounded-lg border-[#8B5CF6]/30 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>With RELINK (Predictive + Durable)</span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
              {WITH_RELINK.map((step, i) => (
                <div key={step} className="flex items-center gap-1.5">
                  <span className="rounded border border-[#8B5CF6]/35 bg-[#8B5CF6]/10 px-2.5 py-1 text-slate-100">
                    {step}
                  </span>
                  {i < WITH_RELINK.length - 1 && (
                    <ArrowRight className="h-3.5 w-3.5 text-[#8B5CF6]/70" />
                  )}
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-400">
            Predictive RF assessment on the NXP FRDM-MCXN236 gives the gateway advance warning of
            link degradation so recovery checkpoints and durable SQLite queuing are ready before a
            complete outage is declared.
          </p>
        </div>
      </section>

      {/* Smart City Application */}
      <section className="panel-surface rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Smart City Application: Proposed Smart Gas Metering
              </h2>
              <p className="text-xs text-slate-400">
                Target deployment concept (gas sensing is not implemented in this hardware demo)
              </p>
            </div>
          </div>
          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono-telemetry text-[10px] text-amber-300">
            PROPOSED POLICY
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="panel-elevated rounded-lg p-3">
            <div className="font-mono-telemetry text-[10px] uppercase text-slate-400">
              Consumption Report Cadence
            </div>
            <div className="mt-1 font-mono-telemetry text-sm font-semibold text-white">
              Every 24 hours
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Metered usage payload queued durably
            </div>
          </div>

          <div className="panel-elevated rounded-lg p-3">
            <div className="font-mono-telemetry text-[10px] uppercase text-slate-400">
              Lightweight Heartbeat
            </div>
            <div className="mt-1 font-mono-telemetry text-sm font-semibold text-white">
              Every 15 minutes
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Low-duty-cycle battery-preserving probe
            </div>
          </div>

          <div className="panel-elevated rounded-lg p-3">
            <div className="font-mono-telemetry text-[10px] uppercase text-slate-400">
              Remote Meter Node
            </div>
            <div className="mt-1 text-xs font-medium text-slate-200">
              Independent battery-powered meter
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Survives urban RF shadowing &amp; power drops
            </div>
          </div>

          <div className="panel-elevated rounded-lg p-3">
            <div className="font-mono-telemetry text-[10px] uppercase text-slate-400">
              Edge Gateway Recovery
            </div>
            <div className="mt-1 text-xs font-medium text-slate-200">
              Intelligent gateway + persistent sync
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Authenticated replay after wireless failure
            </div>
          </div>
        </div>

        <div className="mt-3 rounded border border-[#1F2437] bg-[#0B0D16] p-3 text-xs text-slate-400">
          <strong className="text-slate-200">Policy distinction:</strong> Our current connected
          hardware experiment runs at a <span className="font-mono-telemetry text-[#22D3EE]">500 ms</span>{' '}
          probe interval to demonstrate live RF telemetry, TinyML inference, and outage recovery in
          real time. No gas sensor readings are emitted or simulated.
        </div>
      </section>
    </div>
  );
}
