import {
  Activity,
  AlertTriangle,
  Cpu,
  Database,
  Maximize2,
  Minimize2,
  Radio,
  RefreshCw,
  Settings,
  Shield,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { BackendConfig, SerialStatus, WirelessStatus } from '../types/relink';
import { formatMsTime } from '../services/relinkClient';

export type NavTab = 'overview' | 'rf-ai' | 'recovery' | 'benchmarks';

interface HeaderBarProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  backendConnected: boolean;
  wsConnected: boolean;
  wsReconnectAttempt: number;
  serialStatus: SerialStatus;
  wirelessLinkStatus: WirelessStatus;
  isStale: boolean;
  lastUpdateMs: number | null;
  config: BackendConfig;
  onOpenConfig: () => void;
  onRefresh: () => void;
  onEnterDemo: () => void;
  isFullscreen: boolean;
}

const TABS: { id: NavTab; label: string; icon: typeof Activity }[] = [
  { id: 'overview', label: 'Command Center', icon: Activity },
  { id: 'rf-ai', label: 'RF & Edge AI', icon: Cpu },
  { id: 'recovery', label: 'Recovery & Security', icon: Shield },
  { id: 'benchmarks', label: 'Benchmarks & Policy', icon: Database },
];

export function HeaderBar({
  activeTab,
  onTabChange,
  backendConnected,
  wsConnected,
  wsReconnectAttempt,
  serialStatus,
  wirelessLinkStatus,
  isStale,
  lastUpdateMs,
  config,
  onOpenConfig,
  onRefresh,
  onEnterDemo,
  isFullscreen,
}: HeaderBarProps) {
  const hwAvailable = backendConnected && serialStatus === 'connected';

  return (
    <header className="sticky top-0 z-30 border-b border-[#1F2437] bg-[#08090F]/95 backdrop-blur-md">
      <div className="mx-auto max-w-[1600px] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Brand + Title */}
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 glow-purple">
              <Radio className="h-5 w-5 text-[#8B5CF6]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-semibold tracking-tight text-white">RELINK</h1>
                <span className="rounded border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-1.5 py-0.5 font-mono-telemetry text-[10px] font-medium tracking-wider text-[#22D3EE]">
                  TEAM IZANAGI
                </span>
                <span className="hidden text-xs text-slate-400 sm:inline">
                  Resilient Network Command Center
                </span>
              </div>
              <p className="mt-0.5 text-[11px] tracking-wide text-slate-400">
                Predict. Preserve. Rediscover. Authenticate. Synchronize. Recover.
              </p>
            </div>
          </div>

          {/* Live Status Indicators & Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Backend Status */}
            <div
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                backendConnected
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
              title={config.mode === 'proxy' ? 'Vite Proxy (/health, /api, /ws)' : config.baseUrl}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  backendConnected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                }`}
              />
              <span className="font-medium">
                {backendConnected ? 'UNO Q ONLINE' : 'UNO Q OFFLINE'}
              </span>
              <span className="font-mono-telemetry text-[10px] opacity-80">
                {wsConnected
                  ? 'WS'
                  : wsReconnectAttempt > 0
                    ? `POLL (WS#${wsReconnectAttempt})`
                    : 'REST'}
              </span>
            </div>

            {/* Hardware Availability */}
            <div
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                hwAvailable
                  ? wirelessLinkStatus === 'DISCONNECTED'
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    : wirelessLinkStatus === 'DEGRADING'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                  : 'border-slate-700 bg-slate-800/60 text-slate-400'
              }`}
            >
              {hwAvailable ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span className="font-mono-telemetry text-[11px]">
                HW: {hwAvailable ? `SERIAL OK · RF ${wirelessLinkStatus}` : serialStatus.toUpperCase()}
              </span>
            </div>

            {/* Last Update + Stale Badge */}
            <div
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono-telemetry text-[11px] ${
                isStale
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  : 'border-[#1F2437] bg-[#11131D] text-slate-300'
              }`}
            >
              {isStale && <AlertTriangle className="h-3 w-3 text-amber-400" />}
              <span>UPD {formatMsTime(lastUpdateMs)}</span>
              {isStale && <span className="text-[10px] text-amber-400">STALE</span>}
            </div>

            <button
              type="button"
              onClick={onRefresh}
              className="rounded-md border border-[#1F2437] bg-[#11131D] p-1.5 text-slate-300 transition hover:border-[#8B5CF6]/50 hover:text-white"
              title="Refresh telemetry"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenConfig}
              className="flex items-center gap-1.5 rounded-md border border-[#1F2437] bg-[#11131D] px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-[#8B5CF6]/50 hover:text-white"
              title="Backend connection settings"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Backend</span>
            </button>

            <button
              type="button"
              onClick={onEnterDemo}
              className="flex items-center gap-1.5 rounded-md border border-[#8B5CF6]/50 bg-[#8B5CF6]/15 px-3 py-1.5 text-xs font-medium text-[#C4B5FD] transition hover:bg-[#8B5CF6]/25 hover:text-white"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              <span>Judge Demo</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="mt-3 flex items-center gap-1 overflow-x-auto border-t border-[#1F2437]/70 pt-2.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border border-[#8B5CF6]/40 bg-[#8B5CF6]/15 text-white'
                    : 'border border-transparent text-slate-400 hover:bg-[#11131D] hover:text-slate-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#22D3EE]' : 'text-slate-500'}`} />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
