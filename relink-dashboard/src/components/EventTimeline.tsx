import { useMemo, useState } from 'react';
import { Terminal } from 'lucide-react';
import type { TimelineItem } from '../types/relink';
import { formatMsTime } from '../services/relinkClient';

interface EventTimelineProps {
  items: TimelineItem[];
  backendConnected: boolean;
  maxItems?: number;
}

export function EventTimeline({ items, backendConnected, maxItems = 40 }: EventTimelineProps) {
  const [filter, setFilter] = useState<'all' | 'warnings' | 'recovery'>('all');

  const filtered = useMemo(() => {
    return items
      .filter((item) => {
        if (filter === 'warnings') {
          return item.severity === 'warning' || item.severity === 'error' || item.severity === 'critical';
        }
        if (filter === 'recovery') {
          return (
            item.rawType.includes('outage') ||
            item.rawType.includes('recovery') ||
            item.rawType.includes('Packet') ||
            item.rawType.includes('Authentication') ||
            item.rawType.includes('serial')
          );
        }
        return true;
      })
      .slice(0, maxItems);
  }, [filter, items, maxItems]);

  return (
    <section className="panel-surface rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2437] pb-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-[#22D3EE]" />
          <h2 className="text-sm font-semibold text-white">Network Event Timeline</h2>
        </div>

        <div className="inline-flex rounded-md border border-[#1F2437] bg-[#0B0D16] p-0.5 text-[11px]">
          {(['all', 'warnings', 'recovery'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded px-2.5 py-1 capitalize transition ${
                filter === f ? 'bg-[#8B5CF6]/25 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 max-h-80 space-y-1.5 overflow-y-auto pr-1">
        {!backendConnected && filtered.length === 0 ? (
          <div className="rounded border border-dashed border-[#1F2437] p-6 text-center font-mono-telemetry text-xs text-slate-500">
            Unavailable — connect UNO Q backend to view link_events
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded border border-dashed border-[#1F2437] p-6 text-center font-mono-telemetry text-xs text-slate-500">
            No matching events recorded
          </div>
        ) : (
          filtered.map((item) => {
            const sevClass =
              item.severity === 'critical' || item.severity === 'error'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                : item.severity === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300';
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1F2437] bg-[#0B0D16] px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="font-mono-telemetry text-[11px] text-slate-500">
                    {formatMsTime(item.timestampMs)}
                  </span>
                  <span className={`rounded border px-1.5 py-0.5 font-mono-telemetry text-[10px] uppercase ${sevClass}`}>
                    {item.severity}
                  </span>
                  <span className="truncate font-medium text-slate-200">{item.label}</span>
                  {item.sequence !== null && (
                    <span className="font-mono-telemetry text-[11px] text-[#22D3EE]">
                      seq #{item.sequence}
                    </span>
                  )}
                </div>
                <div className="font-mono-telemetry text-[11px] text-slate-500">
                  {item.source}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
