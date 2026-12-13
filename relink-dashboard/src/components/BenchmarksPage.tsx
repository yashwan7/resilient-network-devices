import { useState } from 'react';
import { Award, CheckCircle2, Cpu, Plus, Trash2 } from 'lucide-react';
import type { BenchmarkEntry } from '../types/relink';

const CUSTOM_STORAGE_KEY = 'relink_custom_benchmarks_v1';

const HISTORICAL_PHYSICAL_RESULTS: BenchmarkEntry[] = [
  { id: 'p1', category: 'physical', label: 'Average live NXP inference latency', value: '0.829 ms' },
  { id: 'p2', category: 'physical', label: 'Live inference latency range', value: '824–832 µs' },
  { id: 'p3', category: 'physical', label: 'Hardware benchmark mean latency', value: '0.751 ms' },
  { id: 'p4', category: 'physical', label: 'Python-to-NXP prediction agreement', value: '39 / 39' },
  { id: 'p5', category: 'physical', label: 'Consecutive valid live inference responses', value: '60 / 60' },
  {
    id: 'p6',
    category: 'physical',
    label: 'Independent Field restart recovery',
    value: '7.26 s',
    note: 'Without resetting NXP',
  },
  { id: 'p7', category: 'physical', label: 'INT8 model size', value: '4.6 KB', note: '4,600 bytes' },
  { id: 'p8', category: 'physical', label: 'Tensor arena usage', value: '1,316 bytes' },
  { id: 'p9', category: 'physical', label: 'Nominal probe interval', value: '500 ms' },
  { id: 'p10', category: 'physical', label: 'Forged ACK rejection', value: 'Verified' },
  { id: 'p11', category: 'physical', label: 'Replay ACK rejection', value: 'Verified' },
  { id: 'p12', category: 'physical', label: 'Original 30-second outage cohort', value: '61 records' },
  { id: 'p13', category: 'physical', label: 'Eventual acknowledged delivery', value: '61 / 61' },
  {
    id: 'p14',
    category: 'physical',
    label: 'Original outage recovery duration',
    value: '466.6 s',
    note: 'Includes troubleshooting and a collector fix',
  },
];

const SYNTHETIC_EVALUATION_RESULTS: BenchmarkEntry[] = [
  { id: 's1', category: 'synthetic', label: 'Synthetic feature records evaluated', value: '107,371' },
  { id: 's2', category: 'synthetic', label: 'INT8 test accuracy', value: '90.92%' },
  { id: 's3', category: 'synthetic', label: 'Critical recall', value: '75%' },
  { id: 's4', category: 'synthetic', label: 'Macro F1 score', value: '0.528' },
  { id: 's5', category: 'synthetic', label: 'Majority-class baseline accuracy', value: '94.17%' },
];

function loadCustomBenchmarks(): BenchmarkEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOM_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as BenchmarkEntry[]) : [];
  } catch {
    return [];
  }
}

export function BenchmarksPage() {
  const [customEntries, setCustomEntries] = useState<BenchmarkEntry[]>(() => loadCustomBenchmarks());
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');

  const addEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !value.trim()) return;
    const next: BenchmarkEntry[] = [
      ...customEntries,
      {
        id: `custom-${Date.now()}`,
        category: 'custom',
        label: label.trim(),
        value: value.trim(),
        note: note.trim() || undefined,
        addedAt: new Date().toLocaleTimeString(),
      },
    ];
    setCustomEntries(next);
    try {
      localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setLabel('');
    setValue('');
    setNote('');
  };

  const removeEntry = (id: string) => {
    const next = customEntries.filter((c) => c.id !== id);
    setCustomEntries(next);
    try {
      localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Historical Physical Test Results */}
      <section className="panel-surface rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
          <div className="flex items-center gap-2.5">
            <Award className="h-4 w-4 text-[#22D3EE]" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Verified Hardware Benchmarks
              </h2>
              <p className="text-xs text-slate-400">
                Previously measured on FRDM-MCXN236, ESP32 nodes, and UNO Q
              </p>
            </div>
          </div>
          <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 font-mono-telemetry text-[10px] font-medium text-cyan-300">
            HISTORICAL PHYSICAL TEST RESULTS
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HISTORICAL_PHYSICAL_RESULTS.map((item) => (
            <div key={item.id} className="panel-elevated rounded-lg p-3">
              <div className="text-[11px] text-slate-400">{item.label}</div>
              <div className="mt-1.5 flex items-center gap-1.5 font-mono-telemetry text-lg font-semibold text-white">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{item.value}</span>
              </div>
              {item.note && (
                <div className="mt-1 font-mono-telemetry text-[10px] text-slate-500">
                  {item.note}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Synthetic Model Evaluation */}
      <section className="panel-surface rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-4 w-4 text-[#8B5CF6]" />
            <div>
              <h2 className="text-sm font-semibold text-white">
                Synthetic Model Evaluation
              </h2>
              <p className="text-xs text-slate-400">
                Offline dataset metrics — distinct from live real-world hardware prediction accuracy
              </p>
            </div>
          </div>
          <span className="rounded border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 px-2.5 py-0.5 font-mono-telemetry text-[10px] font-medium text-[#C4B5FD]">
            SYNTHETIC EVALUATION ONLY
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {SYNTHETIC_EVALUATION_RESULTS.map((item) => (
            <div key={item.id} className="panel-elevated rounded-lg p-3">
              <div className="text-[11px] text-slate-400">{item.label}</div>
              <div className="mt-1.5 font-mono-telemetry text-lg font-semibold text-[#C4B5FD]">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Extensible Custom Benchmark Log */}
      <section className="panel-surface rounded-lg p-4">
        <div className="border-b border-[#1F2437] pb-3">
          <h2 className="text-sm font-semibold text-white">
            Additional Measured Benchmarks
          </h2>
          <p className="text-xs text-slate-400">
            Record new physical test measurements here without redesigning the interface
          </p>
        </div>

        <form onSubmit={addEntry} className="mt-3 grid gap-2 sm:grid-cols-4">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Metric label (e.g. Post-fix 30s recovery)"
            className="rounded border border-[#262C42] bg-[#0B0D16] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-[#8B5CF6] focus:outline-none sm:col-span-2"
          />
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Measured value (e.g. 6.42 s)"
            className="rounded border border-[#262C42] bg-[#0B0D16] px-3 py-1.5 font-mono-telemetry text-xs text-white placeholder-slate-500 focus:border-[#8B5CF6] focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note (optional)"
              className="w-full rounded border border-[#262C42] bg-[#0B0D16] px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-[#8B5CF6] focus:outline-none"
            />
            <button
              type="submit"
              className="flex shrink-0 items-center gap-1 rounded border border-[#8B5CF6]/50 bg-[#8B5CF6]/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#8B5CF6]/30"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
        </form>

        {customEntries.length > 0 && (
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {customEntries.map((item) => (
              <div
                key={item.id}
                className="panel-elevated flex items-start justify-between rounded-lg p-3"
              >
                <div>
                  <div className="text-[11px] text-slate-400">{item.label}</div>
                  <div className="mt-1 font-mono-telemetry text-base font-semibold text-[#22D3EE]">
                    {item.value}
                  </div>
                  {item.note && (
                    <div className="mt-0.5 text-[10px] text-slate-500">{item.note}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => removeEntry(item.id)}
                  className="text-slate-500 hover:text-rose-400"
                  title="Remove benchmark"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
