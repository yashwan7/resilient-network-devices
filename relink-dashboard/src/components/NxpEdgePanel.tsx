import { Cpu, Layers, Zap } from 'lucide-react';
import type { SensorRecord } from '../types/relink';
import { formatNsTime } from '../services/relinkClient';

interface NxpEdgePanelProps {
  backendConnected: boolean;
  latestRecord: SensorRecord | null;
  latestValidPrediction: SensorRecord | null;
  records: SensorRecord[];
}

export function NxpEdgePanel({
  backendConnected,
  latestRecord,
  latestValidPrediction,
  records,
}: NxpEdgePanelProps) {
  const isOutage = Boolean(latestRecord && latestRecord.missing_mask !== 0);
  const hasLivePrediction = Boolean(
    backendConnected && latestRecord && latestRecord.missing_mask === 0 && latestRecord.prediction_class,
  );

  const displayState = !backendConnected
    ? 'UNAVAILABLE'
    : isOutage
      ? 'LINK OUTAGE'
      : latestRecord?.prediction_class ?? 'INFERENCE UNAVAILABLE';

  const stateBadge =
    displayState === 'HEALTHY'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : displayState === 'DEGRADING'
        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
        : displayState === 'CRITICAL' || displayState === 'LINK OUTAGE'
          ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
          : 'border-slate-700 bg-slate-800/50 text-slate-300';

  const probs = [
    {
      label: 'HEALTHY',
      value: hasLivePrediction ? latestRecord?.healthy_score ?? null : null,
      barColor: 'bg-emerald-400',
      textColor: 'text-emerald-400',
    },
    {
      label: 'DEGRADING',
      value: hasLivePrediction ? latestRecord?.degrading_score ?? null : null,
      barColor: 'bg-amber-400',
      textColor: 'text-amber-400',
    },
    {
      label: 'CRITICAL',
      value: hasLivePrediction ? latestRecord?.critical_score ?? null : null,
      barColor: 'bg-rose-400',
      textColor: 'text-rose-400',
    },
  ];

  const inputFeatures = [
    { name: 'rssi_dbm', val: latestRecord?.rssi_dbm, unit: 'dBm', digits: 2 },
    { name: 'rssi_std_db', val: latestRecord?.rssi_std_db, unit: 'dB', digits: 2 },
    { name: 'per', val: latestRecord?.per, unit: '', digits: 3 },
    { name: 'retry_rate', val: latestRecord?.retry_rate, unit: '', digits: 3 },
    { name: 'rtt_ms', val: latestRecord?.rtt_ms, unit: 'ms', digits: 2 },
    { name: 'jitter_ms', val: latestRecord?.jitter_ms, unit: 'ms', digits: 2 },
  ];

  const history = [...records]
    .filter((r) => r.prediction_class !== null || r.missing_mask !== 0)
    .slice(-8)
    .reverse();

  return (
    <section className="panel-surface rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/10">
            <Cpu className="h-4 w-4 text-[#8B5CF6]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              NXP FRDM-MCXN236 Edge Intelligence
            </h2>
            <p className="text-xs text-slate-400">
              Hardware INT8 TensorFlow Lite Micro inference · No frontend prediction
            </p>
          </div>
        </div>

        <span className={`rounded-md border px-3 py-1 font-mono-telemetry text-xs font-semibold ${stateBadge}`}>
          {displayState}
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {/* Class Scores + Specs */}
        <div className="space-y-4">
          <div className="panel-elevated rounded-lg p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-medium uppercase tracking-wider">Output Class Probabilities</span>
              <span className="font-mono-telemetry text-[11px]">
                {hasLivePrediction && latestRecord?.inference_us != null
                  ? `${(latestRecord.inference_us / 1000).toFixed(3)} ms (${latestRecord.inference_us} µs)`
                  : isOutage
                    ? 'Inference skipped'
                    : 'Unavailable'}
              </span>
            </div>

            <div className="mt-3 space-y-3">
              {probs.map((p) => (
                <div key={p.label}>
                  <div className="mb-1 flex items-center justify-between font-mono-telemetry text-xs">
                    <span className="text-slate-300">{p.label}</span>
                    <span className={p.value !== null ? p.textColor : 'text-slate-500'}>
                      {p.value !== null ? `${(p.value * 100).toFixed(2)}%` : 'UNAVAILABLE'}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#0B0D16]">
                    <div
                      className={`h-full transition-all duration-300 ${p.barColor}`}
                      style={{ width: `${p.value !== null ? Math.min(100, p.value * 100) : 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 border-t border-[#1F2437] pt-2.5 font-mono-telemetry text-[11px] text-slate-400">
              Last valid prediction:{' '}
              <span className="text-slate-200">
                {latestValidPrediction
                  ? `${formatNsTime(latestValidPrediction.captured_at_unix_ns)} (Seq #${latestValidPrediction.sequence})`
                  : 'Unavailable'}
              </span>
            </div>
          </div>

          {/* Model Specifications */}
          <div className="panel-elevated rounded-lg p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-[#22D3EE]">
              <Layers className="h-3.5 w-3.5" />
              <span>Model Specifications</span>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono-telemetry text-xs">
              <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                <div className="text-[10px] text-slate-500">PARAMETERS</div>
                <div className="mt-0.5 text-slate-200">803</div>
              </div>
              <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                <div className="text-[10px] text-slate-500">QUANTIZATION</div>
                <div className="mt-0.5 text-slate-200">Fully INT8</div>
              </div>
              <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                <div className="text-[10px] text-slate-500">MODEL SIZE</div>
                <div className="mt-0.5 text-slate-200">4,600 bytes</div>
              </div>
              <div className="rounded border border-[#1F2437] bg-[#0B0D16] p-2">
                <div className="text-[10px] text-slate-500">TENSOR ARENA</div>
                <div className="mt-0.5 text-slate-200">1,316 bytes</div>
              </div>
            </div>
          </div>
        </div>

        {/* Neural Network Architecture + 6 Input Features */}
        <div className="space-y-4">
          <div className="panel-elevated rounded-lg p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-[#8B5CF6]">
              <Zap className="h-3.5 w-3.5" />
              <span>MLP Architecture</span>
            </div>
            <p className="mt-0.5 font-mono-telemetry text-[11px] text-slate-400">
              6 inputs → Dense 32 → Dense 16 → 3 outputs
            </p>
            <svg viewBox="0 0 360 155" className="mt-2 h-auto w-full">
              {/* Connections */}
              {[22, 44, 66, 88, 110, 132].map((y1) =>
                [25, 51, 77, 103, 129].map((y2) => (
                  <line
                    key={`l1-${y1}-${y2}`}
                    x1="54"
                    y1={y1}
                    x2="138"
                    y2={y2}
                    stroke="#334155"
                    strokeOpacity="0.45"
                    strokeWidth="0.8"
                  />
                )),
              )}
              {[25, 51, 77, 103, 129].map((y1) =>
                [35, 63, 91, 119].map((y2) => (
                  <line
                    key={`l2-${y1}-${y2}`}
                    x1="150"
                    y1={y1}
                    x2="228"
                    y2={y2}
                    stroke="#8B5CF6"
                    strokeOpacity="0.35"
                    strokeWidth="0.8"
                  />
                )),
              )}
              {[35, 63, 91, 119].map((y1) =>
                [42, 77, 112].map((y2) => (
                  <line
                    key={`l3-${y1}-${y2}`}
                    x1="240"
                    y1={y1}
                    x2="306"
                    y2={y2}
                    stroke="#22D3EE"
                    strokeOpacity="0.4"
                    strokeWidth="0.9"
                  />
                )),
              )}

              {/* Layer 1: 6 Inputs */}
              {[22, 44, 66, 88, 110, 132].map((y, i) => (
                <circle
                  key={`in-${i}`}
                  cx="48"
                  cy={y}
                  r="5.5"
                  fill="#0B0D16"
                  stroke="#22D3EE"
                  strokeWidth="1.5"
                />
              ))}
              <text x="48" y="150" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">
                6 Inputs
              </text>

              {/* Layer 2: Dense 32 (sampled visual nodes) */}
              {[25, 51, 77, 103, 129].map((y, i) => (
                <circle
                  key={`h1-${i}`}
                  cx="144"
                  cy={y}
                  r="6"
                  fill="#0B0D16"
                  stroke="#8B5CF6"
                  strokeWidth="1.5"
                />
              ))}
              <text x="144" y="150" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">
                Dense 32
              </text>

              {/* Layer 3: Dense 16 */}
              {[35, 63, 91, 119].map((y, i) => (
                <circle
                  key={`h2-${i}`}
                  cx="234"
                  cy={y}
                  r="6"
                  fill="#0B0D16"
                  stroke="#A78BFA"
                  strokeWidth="1.5"
                />
              ))}
              <text x="234" y="150" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">
                Dense 16
              </text>

              {/* Layer 4: 3 Outputs */}
              {[
                { y: 42, c: '#34D399', lbl: 'H' },
                { y: 77, c: '#FBBF24', lbl: 'D' },
                { y: 112, c: '#F87171', lbl: 'C' },
              ].map((o) => (
                <g key={o.lbl}>
                  <circle cx="312" cy={o.y} r="7" fill="#0B0D16" stroke={o.c} strokeWidth="2" />
                  <text
                    x="332"
                    y={o.y + 3.5}
                    fill={o.c}
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {o.lbl}
                  </text>
                </g>
              ))}
              <text x="312" y="150" textAnchor="middle" fill="#94A3B8" fontSize="9.5" fontFamily="monospace">
                3 Out
              </text>
            </svg>
          </div>

          <div className="panel-elevated rounded-lg p-3.5">
            <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Six Input Features
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono-telemetry text-xs">
              {inputFeatures.map((f) => (
                <div
                  key={f.name}
                  className="flex items-center justify-between rounded border border-[#1F2437] bg-[#0B0D16] px-2.5 py-1.5"
                >
                  <span className="text-[11px] text-slate-400">{f.name}</span>
                  <span className={f.val !== null && f.val !== undefined ? 'text-white' : 'text-slate-500'}>
                    {f.val !== null && f.val !== undefined
                      ? `${f.val.toFixed(f.digits)}${f.unit ? ` ${f.unit}` : ''}`
                      : 'NA'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Inference History */}
        <div className="panel-elevated rounded-lg p-3.5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Recent Inference History
          </div>
          <div className="mt-2.5 max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
            {history.length === 0 ? (
              <div className="rounded border border-dashed border-[#1F2437] p-4 text-center font-mono-telemetry text-xs text-slate-500">
                No inference records available
              </div>
            ) : (
              history.map((r) => {
                const state = r.missing_mask !== 0 ? 'LINK OUTAGE' : r.prediction_class ?? 'NA';
                const cls =
                  state === 'HEALTHY'
                    ? 'text-emerald-400'
                    : state === 'DEGRADING'
                      ? 'text-amber-400'
                      : 'text-rose-400';
                return (
                  <div
                    key={r.record_id}
                    className="flex items-center justify-between rounded border border-[#1F2437] bg-[#0B0D16] px-2.5 py-1.5 font-mono-telemetry text-[11px]"
                  >
                    <div>
                      <span className="text-slate-400">#{r.sequence}</span>{' '}
                      <span className="text-slate-500">{formatNsTime(r.captured_at_unix_ns)}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className={cls}>{state}</span>
                      <span className="text-slate-400">
                        {r.inference_us !== null ? `${r.inference_us}µs` : '—'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
