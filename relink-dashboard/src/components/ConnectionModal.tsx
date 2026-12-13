import { useState } from 'react';
import { Server, X } from 'lucide-react';
import type { BackendConfig } from '../types/relink';

interface ConnectionModalProps {
  open: boolean;
  onClose: () => void;
  config: BackendConfig;
  onSave: (cfg: BackendConfig) => void;
  backendConnected: boolean;
  backendError: string | null;
}

export function ConnectionModal({
  open,
  onClose,
  config,
  onSave,
  backendConnected,
  backendError,
}: ConnectionModalProps) {
  const [mode, setMode] = useState<'proxy' | 'direct'>(config.mode);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      mode,
      baseUrl: baseUrl.trim().replace(/\/+$/, '') || 'http://10.205.44.18:8087',
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="panel-surface w-full max-w-lg rounded-xl p-5">
        <div className="flex items-center justify-between border-b border-[#1F2437] pb-3">
          <div className="flex items-center gap-2">
            <Server className="h-4 w-4 text-[#22D3EE]" />
            <h2 className="text-sm font-semibold text-white">
              UNO Q Backend Connection Configuration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-[#1F2437] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              Connection Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('proxy')}
                className={`rounded-lg border p-3 text-left text-xs ${
                  mode === 'proxy'
                    ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 text-white'
                    : 'border-[#1F2437] bg-[#0B0D16] text-slate-400'
                }`}
              >
                <div className="font-semibold">Local Vite Proxy (Recommended)</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  Routes `/health`, `/api/*`, `/ws` via Vite to avoid CORS
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMode('direct')}
                className={`rounded-lg border p-3 text-left text-xs ${
                  mode === 'direct'
                    ? 'border-[#8B5CF6] bg-[#8B5CF6]/15 text-white'
                    : 'border-[#1F2437] bg-[#0B0D16] text-slate-400'
                }`}
              >
                <div className="font-semibold">Direct HTTP / WS URL</div>
                <div className="mt-0.5 text-[11px] opacity-80">
                  Connect directly to UNO Q IP or ADB tunnel
                </div>
              </button>
            </div>
          </div>

          {mode === 'direct' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-300">
                Backend Base URL
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://10.205.44.18:8087"
                className="w-full rounded-md border border-[#262C42] bg-[#0B0D16] px-3 py-2 font-mono-telemetry text-xs text-white focus:border-[#8B5CF6] focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setBaseUrl('http://10.205.44.18:8087')}
                  className="rounded border border-[#1F2437] bg-[#0B0D16] px-2 py-1 font-mono-telemetry text-[11px] text-slate-300 hover:border-[#22D3EE]"
                >
                  UNO Q Wi-Fi (10.205.44.18:8087)
                </button>
                <button
                  type="button"
                  onClick={() => setBaseUrl('http://127.0.0.1:18807')}
                  className="rounded border border-[#1F2437] bg-[#0B0D16] px-2 py-1 font-mono-telemetry text-[11px] text-slate-300 hover:border-[#22D3EE]"
                >
                  ADB Forward (127.0.0.1:18807)
                </button>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-[#1F2437] bg-[#0B0D16] p-3 text-[11px] text-slate-400">
            <div>
              Current status:{' '}
              <span className={backendConnected ? 'text-emerald-400' : 'text-rose-400'}>
                {backendConnected ? 'CONNECTED' : `DISCONNECTED (${backendError ?? 'unreachable'})`}
              </span>
            </div>
            <div className="mt-1">
              Note: `service.py` binds to `127.0.0.1:8087` on UNO Q. Use `adb forward tcp:18807 tcp:8087` or an SSH/reverse proxy if accessing from Mac, and set `VITE_BACKEND_TARGET` before `npm run dev`.
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#1F2437] px-3 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md border border-[#8B5CF6]/50 bg-[#8B5CF6]/25 px-4 py-1.5 text-xs font-medium text-white hover:bg-[#8B5CF6]/35"
            >
              Save &amp; Reconnect
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
