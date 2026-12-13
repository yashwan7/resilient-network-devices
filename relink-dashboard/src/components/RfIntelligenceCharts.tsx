import { memo, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SensorRecord } from '../types/relink';
import { formatMsTime } from '../services/relinkClient';

export type ChartWindowSec = 30 | 60 | 300;

interface RfIntelligenceChartsProps {
  records: SensorRecord[];
  backendConnected: boolean;
  isStale: boolean;
  singleChartMode?: boolean;
}

interface ChartPoint {
  ts: number;
  timeLabel: string;
  sequence: number;
  rssi_dbm: number | null;
  rssi_std_db: number | null;
  per_pct: number | null;
  retry_pct: number | null;
  rtt_ms: number | null;
  jitter_ms: number | null;
  outage: boolean;
}

interface OutageSpan {
  x1: number;
  x2: number;
}

const CHART_DEFS: {
  key: keyof Omit<ChartPoint, 'ts' | 'timeLabel' | 'sequence' | 'outage'>;
  title: string;
  unit: string;
  color: string;
  domain?: [number | 'auto', number | 'auto'];
}[] = [
  { key: 'rssi_dbm', title: 'RSSI', unit: 'dBm', color: '#22D3EE', domain: [-100, -10] },
  { key: 'rssi_std_db', title: 'RSSI Std Dev', unit: 'dB', color: '#38BDF8', domain: [0, 'auto'] },
  { key: 'per_pct', title: 'Packet Error Rate', unit: '%', color: '#F87171', domain: [0, 100] },
  { key: 'retry_pct', title: 'Retry Rate', unit: '%', color: '#FBBF24', domain: [0, 100] },
  { key: 'rtt_ms', title: 'Round-Trip Time', unit: 'ms', color: '#8B5CF6', domain: [0, 'auto'] },
  { key: 'jitter_ms', title: 'Jitter', unit: 'ms', color: '#A78BFA', domain: [0, 'auto'] },
];

const SingleTelemetryChart = memo(function SingleTelemetryChart({
  data,
  outageSpans,
  metricKey,
  title,
  unit,
  color,
  domain,
}: {
  data: ChartPoint[];
  outageSpans: OutageSpan[];
  metricKey: keyof Omit<ChartPoint, 'ts' | 'timeLabel' | 'sequence' | 'outage'>;
  title: string;
  unit: string;
  color: string;
  domain?: [number | 'auto', number | 'auto'];
}) {
  const latest = data.length > 0 ? data[data.length - 1][metricKey] : null;

  return (
    <div className="panel-surface rounded-lg p-3.5">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            {title}
          </h3>
        </div>
        <span className="font-mono-telemetry text-xs text-slate-300">
          {latest !== null && latest !== undefined ? `${latest.toFixed(2)} ${unit}` : `NA ${unit}`}
        </span>
      </div>

      <div className="h-44 w-full">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded border border-dashed border-[#1F2437] font-mono-telemetry text-xs text-slate-500">
            No measurements in window
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid stroke="#1B2032" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="ts"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(v) => formatMsTime(Number(v))}
                tick={{ fill: '#64748B', fontSize: 10 }}
                stroke="#1F2437"
                minTickGap={30}
              />
              <YAxis
                domain={domain ?? ['auto', 'auto']}
                tick={{ fill: '#64748B', fontSize: 10 }}
                stroke="#1F2437"
                width={42}
              />
              {outageSpans.map((span, idx) => (
                <ReferenceArea
                  key={`${span.x1}-${idx}`}
                  x1={span.x1}
                  x2={span.x2}
                  fill="#EF4444"
                  fillOpacity={0.14}
                  strokeOpacity={0}
                />
              ))}
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0D101A',
                  borderColor: '#28304A',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontFamily: 'monospace',
                }}
                labelFormatter={(label) => `Time: ${formatMsTime(Number(label))}`}
                formatter={(value) => {
                  if (value === null || value === undefined) return ['NA (missing)', title];
                  return [`${Number(value).toFixed(3)} ${unit}`, title];
                }}
              />
              <Line
                type="monotone"
                dataKey={metricKey}
                stroke={color}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
});

export function RfIntelligenceCharts({
  records,
  backendConnected,
  isStale,
  singleChartMode = false,
}: RfIntelligenceChartsProps) {
  const [windowSec, setWindowSec] = useState<ChartWindowSec>(60);

  const { points, outageSpans } = useMemo(() => {
    if (records.length === 0) return { points: [] as ChartPoint[], outageSpans: [] as OutageSpan[] };

    const anchorMs = records[records.length - 1].captured_at_unix_ns / 1e6;
    const minMs = anchorMs - windowSec * 1000;

    const filtered = records
      .filter((r) => r.captured_at_unix_ns / 1e6 >= minMs)
      .map((r): ChartPoint => {
        const ts = Math.round(r.captured_at_unix_ns / 1e6);
        return {
          ts,
          timeLabel: formatMsTime(ts),
          sequence: r.sequence,
          rssi_dbm: r.rssi_dbm,
          rssi_std_db: r.rssi_std_db,
          per_pct: r.per !== null ? Number((r.per * 100).toFixed(3)) : null,
          retry_pct: r.retry_rate !== null ? Number((r.retry_rate * 100).toFixed(3)) : null,
          rtt_ms: r.rtt_ms,
          jitter_ms: r.jitter_ms,
          outage: r.missing_mask !== 0,
        };
      });

    const spans: OutageSpan[] = [];
    let activeStart: number | null = null;
    for (let i = 0; i < filtered.length; i++) {
      const p = filtered[i];
      if (p.outage && activeStart === null) {
        activeStart = p.ts;
      } else if (!p.outage && activeStart !== null) {
        spans.push({ x1: activeStart, x2: filtered[i - 1].ts });
        activeStart = null;
      }
    }
    if (activeStart !== null && filtered.length > 0) {
      spans.push({ x1: activeStart, x2: filtered[filtered.length - 1].ts });
    }

    return { points: filtered, outageSpans: spans };
  }, [records, windowSec]);

  const activeDefs = singleChartMode ? [CHART_DEFS[0], CHART_DEFS[2]] : CHART_DEFS;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Live RF Intelligence Telemetry
          </h2>
          <p className="text-xs text-slate-400">
            500 ms nominal probe interval · Shaded red regions indicate outage windows · Missing values stay blank
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(!backendConnected || isStale) && points.length > 0 && (
            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono-telemetry text-[11px] text-amber-300">
              Historical preserved · Live stream {backendConnected ? 'stale' : 'offline'}
            </span>
          )}
          <div className="inline-flex rounded-md border border-[#1F2437] bg-[#11131D] p-0.5">
            {([30, 60, 300] as ChartWindowSec[]).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setWindowSec(sec)}
                className={`rounded px-2.5 py-1 font-mono-telemetry text-[11px] transition ${
                  windowSec === sec
                    ? 'bg-[#8B5CF6]/25 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sec === 30 ? '30s' : sec === 60 ? '1m' : '5m'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        className={`grid gap-3 ${
          singleChartMode ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
        }`}
      >
        {activeDefs.map((def) => (
          <SingleTelemetryChart
            key={def.key}
            data={points}
            outageSpans={outageSpans}
            metricKey={def.key}
            title={def.title}
            unit={def.unit}
            color={def.color}
            domain={def.domain}
          />
        ))}
      </div>
    </section>
  );
}
