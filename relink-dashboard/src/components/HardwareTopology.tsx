import { motion } from 'framer-motion';
import { useState } from 'react';
import { Cpu, Database, Radio, Server } from 'lucide-react';
import type {
  ActivityPulses,
  AuthStatus,
  HealthResponse,
  RecoveryStage,
  SensorRecord,
  SerialStatus,
  WirelessStatus,
} from '../types/relink';

interface HardwareTopologyProps {
  backendConnected: boolean;
  health: HealthResponse | null;
  serialStatus: SerialStatus;
  wirelessLinkStatus: WirelessStatus;
  authStatus: AuthStatus;
  recoveryStage: RecoveryStage;
  latestRecord: SensorRecord | null;
  pulses: ActivityPulses;
  nowMs: number;
  isStale: boolean;
  compact?: boolean;
}

type NodeId = 'unoq' | 'field' | 'nxp' | 'central';

const COLORS = {
  green: '#34D399',
  amber: '#FBBF24',
  red: '#F87171',
  gray: '#64748B',
};

export function HardwareTopology({
  backendConnected,
  health,
  serialStatus,
  wirelessLinkStatus,
  authStatus,
  recoveryStage,
  latestRecord,
  pulses,
  nowMs,
  isStale,
  compact = false,
}: HardwareTopologyProps) {
  const [selected, setSelected] = useState<NodeId>('field');

  const usbActive = nowMs - pulses.usbSerialAt < 1800;
  const uartActive = nowMs - pulses.uartAt < 1800;
  const espNowActive = nowMs - pulses.espNowAt < 1800;

  const usbColor = !backendConnected
    ? COLORS.gray
    : serialStatus === 'connected'
      ? isStale
        ? COLORS.amber
        : COLORS.green
      : COLORS.red;

  const uartColor = !backendConnected || serialStatus !== 'connected'
    ? COLORS.gray
    : latestRecord?.prediction_class
      ? COLORS.green
      : COLORS.amber;

  const espColor =
    wirelessLinkStatus === 'UNAVAILABLE'
      ? COLORS.gray
      : wirelessLinkStatus === 'CONNECTED'
        ? COLORS.green
        : wirelessLinkStatus === 'DEGRADING' ||
            recoveryStage === 'Reauthentication' ||
            recoveryStage === 'Synchronization'
          ? COLORS.amber
          : COLORS.red;

  const nodeMeta: Record<
    NodeId,
    { title: string; subtitle: string; details: string[] }
  > = {
    unoq: {
      title: 'Arduino UNO Q (Linux Host)',
      subtitle: 'SQLite WAL · Python Service · REST/WS',
      details: [
        `Status: ${backendConnected ? 'ONLINE (127.0.0.1:8087)' : 'UNREACHABLE'}`,
        `Serial Bridge: ${health?.device ?? 'Unavailable'}`,
        `Database: ${health?.database || 'relink.sqlite3'}`,
      ],
    },
    field: {
      title: 'Field ESP32 (Gateway)',
      subtitle: 'MAC 00:4B:12:EF:0B:00 · ESP-NOW + UART2',
      details: [
        `USB Serial: ${serialStatus.toUpperCase()} (115200 8-N-1)`,
        `Probe Interval: 500 ms (10-probe sliding window)`,
        `Latest Sequence: ${latestRecord ? `#${latestRecord.sequence}` : 'Unavailable'}`,
      ],
    },
    nxp: {
      title: 'NXP FRDM-MCXN236',
      subtitle: 'Cortex-M33 · INT8 TinyML (803 params)',
      details: [
        `State: ${
          latestRecord?.missing_mask
            ? 'LINK OUTAGE (Inference Skipped)'
            : latestRecord?.prediction_class ?? 'UNAVAILABLE'
        }`,
        `Latency: ${
          latestRecord?.inference_us != null
            ? `${(latestRecord.inference_us / 1000).toFixed(3)} ms (${latestRecord.inference_us} µs)`
            : 'Unavailable'
        }`,
        'Interface: UART2 @ 115200 baud (GPIO16/17)',
      ],
    },
    central: {
      title: 'Central ESP32 (Remote Peer)',
      subtitle: 'MAC 30:76:F5:05:18:F0 · OLED + ACK Relay',
      details: [
        `Wireless Link: ${wirelessLinkStatus}`,
        `Auth Status: ${authStatus}`,
        `Recovery Stage: ${recoveryStage}`,
      ],
    },
  };

  return (
    <div className="panel-surface rounded-lg p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Live Hardware Topology
          </h2>
          <p className="text-xs text-slate-400">
            Click any node to inspect interface state · Packet motion driven strictly by live events
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Active
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Degrading / Sync
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400" /> Disconnected
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-500" /> Unavailable
          </span>
        </div>
      </div>

      <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-4'}`}>
        {/* SVG Topology Canvas */}
        <div
          className={`${
            compact ? '' : 'xl:col-span-3'
          } bg-telemetry-grid relative overflow-hidden rounded-lg border border-[#1F2437] bg-[#0B0D16] p-3`}
        >
          <svg
            viewBox="0 0 920 260"
            className="h-auto w-full select-none"
            role="img"
            aria-label="RELINK Hardware Topology"
          >
            {/* Link 1: UNO Q <-> Field ESP32 (USB Serial) */}
            <line
              x1="205"
              y1="88"
              x2="365"
              y2="88"
              stroke={usbColor}
              strokeWidth="2.5"
              strokeDasharray={serialStatus === 'connected' ? undefined : '6 6'}
            />
            <text x="285" y="72" textAnchor="middle" fill="#94A3B8" fontSize="11" fontFamily="monospace">
              USB Serial (115200)
            </text>
            {usbActive && serialStatus === 'connected' && (
              <motion.circle
                r="4.5"
                fill="#22D3EE"
                initial={{ cx: 360, cy: 88, opacity: 1 }}
                animate={{ cx: 210, cy: 88, opacity: 0.2 }}
                transition={{ duration: 0.7, ease: 'easeOut' }}
              />
            )}

            {/* Link 2: Field ESP32 <-> NXP FRDM-MCXN236 (UART 115200) */}
            <line
              x1="545"
              y1="88"
              x2="715"
              y2="88"
              stroke={uartColor}
              strokeWidth="2.5"
              strokeDasharray={serialStatus === 'connected' ? undefined : '6 6'}
            />
            <text x="630" y="72" textAnchor="middle" fill="#94A3B8" fontSize="11" fontFamily="monospace">
              UART2 · 115200 baud
            </text>
            {uartActive && serialStatus === 'connected' && (
              <motion.circle
                r="4.5"
                fill="#8B5CF6"
                initial={{ cx: 550, cy: 88, opacity: 1 }}
                animate={{ cx: 710, cy: 88, opacity: 0.2 }}
                transition={{ duration: 0.7, ease: 'easeOut' }}
              />
            )}

            {/* Link 3: Field ESP32 <-> Central ESP32 (ESP-NOW) */}
            <line
              x1="455"
              y1="130"
              x2="455"
              y2="182"
              stroke={espColor}
              strokeWidth="3"
              strokeDasharray={wirelessLinkStatus === 'CONNECTED' ? undefined : '6 5'}
            />
            <text x="472" y="160" fill={espColor} fontSize="11" fontFamily="monospace">
              ESP-NOW Authenticated Wireless · {wirelessLinkStatus}
            </text>
            {espNowActive && wirelessLinkStatus !== 'DISCONNECTED' && wirelessLinkStatus !== 'UNAVAILABLE' && (
              <motion.circle
                r="5"
                fill={espColor}
                initial={{ cx: 455, cy: 134, opacity: 1 }}
                animate={{ cx: 455, cy: 180, opacity: 0.2 }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
              />
            )}

            {/* Node: Arduino UNO Q */}
            <g
              className="cursor-pointer"
              onClick={() => setSelected('unoq')}
            >
              <rect
                x="25"
                y="46"
                width="180"
                height="84"
                rx="8"
                fill="#11131D"
                stroke={selected === 'unoq' ? '#22D3EE' : backendConnected ? '#34D399' : '#334155'}
                strokeWidth={selected === 'unoq' ? '2' : '1.5'}
              />
              <text x="42" y="72" fill="#F8FAFC" fontSize="13" fontWeight="600">
                Arduino UNO Q
              </text>
              <text x="42" y="92" fill="#94A3B8" fontSize="10.5" fontFamily="monospace">
                SQLite WAL · REST/WS
              </text>
              <text
                x="42"
                y="113"
                fill={backendConnected ? '#34D399' : '#F87171'}
                fontSize="10.5"
                fontFamily="monospace"
              >
                {backendConnected ? '● SERVICE ONLINE' : '● SERVICE OFFLINE'}
              </text>
            </g>

            {/* Node: Field ESP32 */}
            <g
              className="cursor-pointer"
              onClick={() => setSelected('field')}
            >
              <rect
                x="365"
                y="46"
                width="180"
                height="84"
                rx="8"
                fill="#11131D"
                stroke={selected === 'field' ? '#22D3EE' : usbColor}
                strokeWidth={selected === 'field' ? '2' : '1.5'}
              />
              <text x="382" y="72" fill="#F8FAFC" fontSize="13" fontWeight="600">
                Field ESP32
              </text>
              <text x="382" y="92" fill="#94A3B8" fontSize="10.5" fontFamily="monospace">
                00:4B:12:EF:0B:00
              </text>
              <text x="382" y="113" fill={usbColor} fontSize="10.5" fontFamily="monospace">
                ● {serialStatus.toUpperCase()}
              </text>
            </g>

            {/* Node: NXP FRDM-MCXN236 */}
            <g
              className="cursor-pointer"
              onClick={() => setSelected('nxp')}
            >
              <rect
                x="715"
                y="46"
                width="185"
                height="84"
                rx="8"
                fill="#11131D"
                stroke={selected === 'nxp' ? '#8B5CF6' : uartColor}
                strokeWidth={selected === 'nxp' ? '2' : '1.5'}
              />
              <text x="732" y="72" fill="#F8FAFC" fontSize="13" fontWeight="600">
                NXP FRDM-MCXN236
              </text>
              <text x="732" y="92" fill="#94A3B8" fontSize="10.5" fontFamily="monospace">
                INT8 TinyML · 803 params
              </text>
              <text x="732" y="113" fill={uartColor} fontSize="10.5" fontFamily="monospace">
                ● {latestRecord?.missing_mask ? 'OUTAGE' : latestRecord?.prediction_class ?? 'IDLE'}
              </text>
            </g>

            {/* Node: Central ESP32 */}
            <g
              className="cursor-pointer"
              onClick={() => setSelected('central')}
            >
              <rect
                x="345"
                y="182"
                width="220"
                height="66"
                rx="8"
                fill="#11131D"
                stroke={selected === 'central' ? '#22D3EE' : espColor}
                strokeWidth={selected === 'central' ? '2' : '1.5'}
              />
              <text x="362" y="206" fill="#F8FAFC" fontSize="13" fontWeight="600">
                Central ESP32 (OLED)
              </text>
              <text x="362" y="224" fill="#94A3B8" fontSize="10.5" fontFamily="monospace">
                30:76:F5:05:18:F0 · {authStatus}
              </text>
              <text x="362" y="240" fill={espColor} fontSize="10.5" fontFamily="monospace">
                ● {wirelessLinkStatus}
              </text>
            </g>
          </svg>
        </div>

        {/* Selected Node Inspector */}
        {!compact && (
          <div className="panel-elevated flex flex-col justify-between rounded-lg p-3.5">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-[#22D3EE]">
                {selected === 'unoq' && <Server className="h-4 w-4" />}
                {selected === 'field' && <Radio className="h-4 w-4" />}
                {selected === 'nxp' && <Cpu className="h-4 w-4" />}
                {selected === 'central' && <Database className="h-4 w-4" />}
                <span>Node Inspector</span>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-white">
                {nodeMeta[selected].title}
              </h3>
              <p className="mt-0.5 font-mono-telemetry text-[11px] text-slate-400">
                {nodeMeta[selected].subtitle}
              </p>
              <ul className="mt-3 space-y-2 border-t border-[#1F2437] pt-3">
                {nodeMeta[selected].details.map((line) => (
                  <li
                    key={line}
                    className="font-mono-telemetry text-xs leading-relaxed text-slate-300"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 rounded border border-[#1F2437] bg-[#0B0D16] p-2.5 text-[11px] text-slate-400">
              Auth &amp; recovery stage:{' '}
              <span className="font-mono-telemetry font-medium text-white">
                {recoveryStage}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
