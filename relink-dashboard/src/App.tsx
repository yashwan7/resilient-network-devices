import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, WifiOff } from 'lucide-react';
import { BenchmarksPage } from './components/BenchmarksPage';
import { ComparisonAndSmartCity } from './components/ComparisonAndSmartCity';
import { ConnectionModal } from './components/ConnectionModal';
import { EventTimeline } from './components/EventTimeline';
import { HardwareTopology } from './components/HardwareTopology';
import { HeaderBar, type NavTab } from './components/HeaderBar';
import { JudgeDemoMode } from './components/JudgeDemoMode';
import { KpiStrip } from './components/KpiStrip';
import { NxpEdgePanel } from './components/NxpEdgePanel';
import { RecoveryCenter } from './components/RecoveryCenter';
import { RfIntelligenceCharts } from './components/RfIntelligenceCharts';
import { SecurityCenter } from './components/SecurityCenter';
import { useRelinkTelemetry } from './hooks/useRelinkTelemetry';

export function App() {
  const telemetry = useRelinkTelemetry();
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [configOpen, setConfigOpen] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const enterDemo = useCallback(async () => {
    setDemoMode(true);
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Fullscreen API may be blocked in embedded previews; layout still switches cleanly
    }
  }, []);

  const exitDemo = useCallback(async () => {
    setDemoMode(false);
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  if (demoMode) {
    return (
      <JudgeDemoMode
        onExit={exitDemo}
        backendConnected={telemetry.backendConnected}
        health={telemetry.health}
        serialStatus={telemetry.serialStatus}
        wirelessLinkStatus={telemetry.wirelessLinkStatus}
        authStatus={telemetry.effectiveAuthStatus}
        recoveryStage={telemetry.recoveryStage}
        latestRecord={telemetry.latestRecord}
        sensorRecords={telemetry.sensorRecords}
        pulses={telemetry.pulses}
        nowMs={telemetry.nowMs}
        isStale={telemetry.isStale}
        centralPending={telemetry.centralPending}
        centralAcked={telemetry.centralAcked}
        latestCohort={telemetry.latestCohort}
        timeline={telemetry.timeline}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#08090F] text-[#E6E8F0]">
      <HeaderBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        backendConnected={telemetry.backendConnected}
        wsConnected={telemetry.wsConnected}
        wsReconnectAttempt={telemetry.wsReconnectAttempt}
        serialStatus={telemetry.serialStatus}
        wirelessLinkStatus={telemetry.wirelessLinkStatus}
        isStale={telemetry.isStale}
        lastUpdateMs={telemetry.lastUpdateMs}
        config={telemetry.config}
        onOpenConfig={() => setConfigOpen(true)}
        onRefresh={() => void telemetry.refreshAll()}
        onEnterDemo={enterDemo}
        isFullscreen={isFullscreen}
      />

      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-5 sm:px-6">
        {/* Loading / Disconnected / Stale Banners */}
        {telemetry.loadingInitial && (
          <div className="panel-surface flex items-center gap-3 rounded-lg px-4 py-3 text-xs text-slate-300">
            <span className="h-2.5 w-2.5 animate-ping rounded-full bg-[#22D3EE]" />
            <span>Connecting to UNO Q backend telemetry service...</span>
          </div>
        )}

        {!telemetry.loadingInitial && !telemetry.backendConnected && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-center gap-2.5">
              <WifiOff className="h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <span className="font-semibold">UNO Q Backend Unreachable:</span>{' '}
                <span className="font-mono-telemetry">
                  {telemetry.backendError ?? 'Connection failed'}
                </span>
                . Retrying REST &amp; WebSocket automatically with bounded backoff.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfigOpen(true)}
              className="rounded border border-rose-400/40 bg-rose-500/20 px-3 py-1 font-medium text-white hover:bg-rose-500/30"
            >
              Configure Backend
            </button>
          </div>
        )}

        {telemetry.backendConnected && telemetry.isStale && (
          <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Telemetry stream is stale or Field USB serial is{' '}
              <span className="font-mono-telemetry font-semibold">
                {telemetry.serialStatus.toUpperCase()}
              </span>
              . Historical charts are preserved without fabricating live values.
            </span>
          </div>
        )}

        {activeTab === 'overview' && (
          <>
            <KpiStrip
              backendConnected={telemetry.backendConnected}
              wirelessLinkStatus={telemetry.wirelessLinkStatus}
              latestRecord={telemetry.latestRecord}
              authStatus={telemetry.effectiveAuthStatus}
              centralPending={telemetry.centralPending}
              centralAcked={telemetry.centralAcked}
              nonCentralPending={telemetry.nonCentralPending}
              outageActive={telemetry.outageActive}
            />

            <HardwareTopology
              backendConnected={telemetry.backendConnected}
              health={telemetry.health}
              serialStatus={telemetry.serialStatus}
              wirelessLinkStatus={telemetry.wirelessLinkStatus}
              authStatus={telemetry.effectiveAuthStatus}
              recoveryStage={telemetry.recoveryStage}
              latestRecord={telemetry.latestRecord}
              pulses={telemetry.pulses}
              nowMs={telemetry.nowMs}
              isStale={telemetry.isStale}
            />

            <RecoveryCenter
              backendConnected={telemetry.backendConnected}
              pendingPackets={telemetry.pendingPackets}
              cohorts={telemetry.cohorts}
              recoveryStage={telemetry.recoveryStage}
              authStatus={telemetry.effectiveAuthStatus}
              centralPending={telemetry.centralPending}
              centralAcked={telemetry.centralAcked}
              centralFailed={telemetry.centralFailed}
              nonCentralPending={telemetry.nonCentralPending}
            />

            <RfIntelligenceCharts
              records={telemetry.sensorRecords}
              backendConnected={telemetry.backendConnected}
              isStale={telemetry.isStale}
            />

            <NxpEdgePanel
              backendConnected={telemetry.backendConnected}
              latestRecord={telemetry.latestRecord}
              latestValidPrediction={telemetry.latestValidPrediction}
              records={telemetry.sensorRecords}
            />

            <EventTimeline
              items={telemetry.timeline}
              backendConnected={telemetry.backendConnected}
            />
          </>
        )}

        {activeTab === 'rf-ai' && (
          <>
            <RfIntelligenceCharts
              records={telemetry.sensorRecords}
              backendConnected={telemetry.backendConnected}
              isStale={telemetry.isStale}
            />
            <NxpEdgePanel
              backendConnected={telemetry.backendConnected}
              latestRecord={telemetry.latestRecord}
              latestValidPrediction={telemetry.latestValidPrediction}
              records={telemetry.sensorRecords}
            />
          </>
        )}

        {activeTab === 'recovery' && (
          <>
            <RecoveryCenter
              backendConnected={telemetry.backendConnected}
              pendingPackets={telemetry.pendingPackets}
              cohorts={telemetry.cohorts}
              recoveryStage={telemetry.recoveryStage}
              authStatus={telemetry.effectiveAuthStatus}
              centralPending={telemetry.centralPending}
              centralAcked={telemetry.centralAcked}
              centralFailed={telemetry.centralFailed}
              nonCentralPending={telemetry.nonCentralPending}
            />
            <SecurityCenter
              backendConnected={telemetry.backendConnected}
              authStatus={telemetry.effectiveAuthStatus}
              liveEvents={telemetry.liveSecurityEvents}
            />
            <EventTimeline
              items={telemetry.timeline}
              backendConnected={telemetry.backendConnected}
              maxItems={80}
            />
          </>
        )}

        {activeTab === 'benchmarks' && (
          <>
            <BenchmarksPage />
            <ComparisonAndSmartCity />
          </>
        )}
      </main>

      <ConnectionModal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        config={telemetry.config}
        onSave={telemetry.updateConfig}
        backendConnected={telemetry.backendConnected}
        backendError={telemetry.backendError}
      />
    </div>
  );
}

export default App;
