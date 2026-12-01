import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  FolderOpen,
  Globe,
  Pencil,
  Play,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  computeNextRunText,
  formatBytes,
  formatDateTimeId,
  formatScheduleSummary,
  formatTimeShort,
} from '../lib/format';
import type {
  ActiveView,
  BackupConfig,
  BackupLogEntry,
  BackupRun,
  BackupSchedule,
  DriveStorageQuota,
} from '../types/backup';
import { ServerInfoCard } from './ServerInfoCard';
import { TableControls } from './TableControls';
import { SortableTableHeader } from './SortableTableHeader';

interface BackupConsoleProps {
  page: 'dashboard' | 'backup' | 'targets' | 'history';
  sessionToken: string;
  config: BackupConfig;
  schedule: BackupSchedule;
  runs: BackupRun[];
  selectedDomains: string[];
  isSyncingWebsites: boolean;
  syncStatusMsg: string | null;
  driveFileCount: number;
  driveQuota: DriveStorageQuota | null;
  isBackingUp: boolean;
  backupStatusReady: boolean;
  backupStatusError: string | null;
  progress: number;
  stageLabel: string;
  logs: BackupLogEntry[];
  onToggleDomain: (domain: string) => void;
  onToggleAllDomains: () => void;
  onSyncWebsites: () => void;
  onStartBackup: () => void;
  onClearLogs: () => void;
  onNavigate: (view: ActiveView) => void;
}

export function BackupConsole({
  page,
  sessionToken,
  config,
  schedule,
  runs,
  selectedDomains,
  isSyncingWebsites,
  syncStatusMsg,
  driveFileCount,
  driveQuota,
  isBackingUp,
  backupStatusReady,
  backupStatusError,
  progress,
  stageLabel,
  logs,
  onToggleDomain,
  onToggleAllDomains,
  onSyncWebsites,
  onStartBackup,
  onClearLogs,
  onNavigate,
}: BackupConsoleProps) {
  const logContainerRef = useRef<HTMLDivElement>(null);
  const [targetQuery, setTargetQuery] = useState('');
  const [targetSort, setTargetSort] = useState('domain-asc');
  const [runQuery, setRunQuery] = useState('');
  const [runSort, setRunSort] = useState('newest');
  const visibleTargets = useMemo(() => {
    const query = targetQuery.trim().toLowerCase();
    return config.domains
      .filter((domain) =>
        !query ||
        `${domain} ${config.domainPaths?.[domain] || `/home/${domain}/public_html`}`.toLowerCase().includes(query)
      )
      .sort((left, right) => {
        const order = left.localeCompare(right);
        return targetSort === 'domain-desc' ? -order : order;
      });
  }, [config.domains, config.domainPaths, targetQuery, targetSort]);
  const visibleRuns = useMemo(() => {
    const query = runQuery.trim().toLowerCase();
    return runs
      .filter((run) =>
        !query ||
        `${run.archiveName} ${run.serverName} ${run.summaryMessage} ${run.triggerType} ${run.status}`.toLowerCase().includes(query)
      )
      .sort((left, right) => {
        if (runSort === 'largest') return right.archiveSizeBytes - left.archiveSizeBytes;
        if (runSort === 'smallest') return left.archiveSizeBytes - right.archiveSizeBytes;
        if (runSort.startsWith('name-')) {
          const order = (left.archiveName || left.serverName).localeCompare(right.archiveName || right.serverName);
          return runSort === 'name-desc' ? -order : order;
        }
        if (runSort.startsWith('trigger-')) {
          const order = left.triggerType.localeCompare(right.triggerType);
          return runSort === 'trigger-desc' ? -order : order;
        }
        if (runSort.startsWith('duration-')) {
          const order = left.durationMs - right.durationMs;
          return runSort === 'duration-desc' ? -order : order;
        }
        if (runSort.startsWith('status-')) {
          const order = left.status.localeCompare(right.status);
          return runSort === 'status-desc' ? -order : order;
        }
        const order = new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime();
        return runSort === 'oldest' ? order : -order;
      });
  }, [runs, runQuery, runSort]);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  const handleCopyLogs = async () => {
    const text = logs
      .map((l) => `[${formatTimeShort(l.timestamp)}] [${l.level}] ${l.message}`)
      .join('\n');
    if (text) {
      await navigator.clipboard.writeText(text);
    }
  };

  const quotaUsedText = driveQuota ? formatBytes(driveQuota.usage) : 'rclone';
  const quotaSubText = driveQuota
    ? driveQuota.limit > 0
      ? `dari ${formatBytes(driveQuota.limit)}`
      : 'Terpakai Drive'
    : 'Terpakai Drive';

  const activeScopeParts = [
    config.includeFiles ? 'File Website / Laravel' : null,
    config.includeDatabases ? 'MariaDB' : null,
    config.includeEmails ? 'Email' : null,
    config.includeSslDns ? 'SSL/DNS' : null,
  ].filter(Boolean);

  const scopeSummary =
    activeScopeParts.length > 0 ? activeScopeParts.join(' · ') : 'Manifest saja';

  const cleanHostLabel = config.cyberpanelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  return (
    <div className="space-y-6">
      {page === 'dashboard' && (
        <>
      {/* Royal-Blue Hero Banner Card with 4 Glass Metric Tiles */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#1557d6] via-[#0e47b8] to-[#1a67e8] text-white p-6 sm:p-7 shadow-lg shadow-blue-900/10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-16 w-72 h-72 rounded-full bg-white/10 blur-3xl"
        />
        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
          <div className="space-y-2 min-w-0">
            <h2 className="text-2xl sm:text-[30px] font-bold tracking-tight text-white leading-tight">
              {config.serverName || 'Backup Console'}
            </h2>
            <p className="text-xs sm:text-sm text-blue-100/85 truncate">
              {schedule.enabled ? 'Jadwal aktif' : 'Jadwal dijeda'} · {selectedDomains.length} target dipilih
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 xl:min-w-[500px] shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('targets')}
              className="text-left bg-white/12 hover:bg-white/18 border border-white/20 rounded-xl px-4 py-3.5 backdrop-blur-xs transition-colors cursor-pointer"
            >
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white leading-tight">
                {selectedDomains.length}/{config.domains.length}
              </div>
              <div className="text-xs text-blue-100/85 mt-1">Website Target</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('drive')}
              className="text-left bg-white/12 hover:bg-white/18 border border-white/20 rounded-xl px-4 py-3.5 backdrop-blur-xs transition-colors cursor-pointer"
            >
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white leading-tight">
                {driveFileCount}
              </div>
              <div className="text-xs text-blue-100/85 mt-1">Arsip Drive</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="text-left bg-white/12 hover:bg-white/18 border border-white/20 rounded-xl px-4 py-3.5 backdrop-blur-xs transition-colors cursor-pointer"
            >
              <div className="text-xl sm:text-2xl font-bold text-white leading-tight">
                {schedule.enabled ? 'Aktif' : 'Dijeda'}
              </div>
              <div className="text-xs text-blue-100/85 mt-1 font-mono tabular-nums">
                {schedule.enabled ? `${schedule.timeOfDay} WIB` : 'Jadwal Jeda'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('drive')}
              className="text-left bg-white/12 hover:bg-white/18 border border-white/20 rounded-xl px-4 py-3.5 backdrop-blur-xs transition-colors cursor-pointer"
            >
              <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white leading-tight truncate">
                {quotaUsedText}
              </div>
              <div className="text-xs text-blue-100/85 mt-1 truncate">{quotaSubText}</div>
            </button>
          </div>
        </div>
      </section>

      <ServerInfoCard sessionToken={sessionToken} />
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Monitoring Backup</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {isBackingUp ? stageLabel : runs[0]?.summaryMessage || 'Tidak ada backup yang sedang berjalan'}
            </p>
          </div>
          <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
            isBackingUp
              ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
              : runs[0]?.status === 'failed'
                ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          }`}>
            {isBackingUp && <RefreshCw className="mr-1.5 inline h-3 w-3 animate-spin" />}
            {isBackingUp ? 'Berjalan' : runs[0]?.status === 'failed' ? 'Gagal' : 'Siaga'}
          </span>
        </div>
        <div className="mt-4 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all ${isBackingUp ? 'bg-blue-600' : runs[0]?.status === 'completed' ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
            style={{ width: `${isBackingUp ? Math.max(progress, 4) : runs[0]?.status === 'completed' ? 100 : 0}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{runs[0] ? `Backup terakhir · ${formatDateTimeId(runs[0].createdAt)}` : 'Belum ada riwayat backup'}</span>
          <span className="font-mono tabular-nums">{isBackingUp ? `${progress}%` : runs[0]?.status === 'completed' ? '100%' : '—'}</span>
        </div>
      </section>
        </>
      )}

      {page === 'backup' && (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Target dan Eksekusi</h2>
        </div>
      </div>
      {/* Unified Server Gateway & Backup Execution Card */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden transition-colors">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1d63ed] dark:text-blue-400">
                  SERVER CYBERPANEL TARGET
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {config.cyberpanelUsername}
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span
                  className={`font-medium ${
                    schedule.enabled
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {selectedDomains.length} website dipilih
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 dark:text-white tracking-tight truncate">
                  {cleanHostLabel || 'cyberpanel.example.com:8090'}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('targets')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  Atur Target
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onStartBackup}
                disabled={!backupStatusReady || isBackingUp || selectedDomains.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-[#1d63ed] to-[#0c45b6] hover:from-[#1755d1] hover:to-[#0a3a99] disabled:opacity-55 rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                {isBackingUp ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                {isBackingUp ? (progress > 0 ? `Backup ${progress}%` : 'Menyiapkan...') : 'Backup Sekarang'}
              </button>

            </div>
          </div>

          {/* Structured 5-Column Server & Policy Specs */}
          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-3.5">
              Konfigurasi Backup
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 text-xs">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Mode
                </div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {config.backupMode === 'snapshot_and_drive'
                    ? 'Snapshot + Drive'
                    : 'API CyberPanel + Drive'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Kompresi
                </div>
                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {config.compressionFormat}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Cakupan
                </div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {scopeSummary}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Folder Drive
                </div>
                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {config.driveFolderName}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Retensi &amp; Jadwal
                </div>
                <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                  Maks {schedule.maxRetentionFiles} ·{' '}
                  {schedule.enabled ? computeNextRunText(schedule) : formatScheduleSummary(schedule)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="px-6 py-4 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
              {isBackingUp && <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400" />}
              {stageLabel}
            </span>
            <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
              {progress}%
            </span>
          </div>
          <div
            className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"
            title="Progres menunjukkan tahap proses, bukan ukuran data."
          >
            <div
              className={`h-full transition-all duration-300 ease-out rounded-full ${
                progress === 100
                  ? 'bg-emerald-600'
                  : isBackingUp
                    ? 'bg-[#1d63ed]'
                    : 'bg-slate-400 dark:bg-slate-600'
              }`}
              style={{ width: `${Math.max(isBackingUp ? 6 : 0, Math.min(100, progress))}%` }}
            />
          </div>
        </div>

        {backupStatusError && (
          <p role="alert" className="px-6 py-3 text-sm text-red-600 dark:text-red-400">{backupStatusError}</p>
        )}

        {/* Real-Time Terminal Log Viewport */}
        <div className="bg-[#0B1120] text-slate-200">
          <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800/80">
            <div className="flex items-center gap-2.5 text-xs font-medium text-slate-300">
              <Terminal className="w-4 h-4 text-blue-400" />
              <span>Log Proses Real-Time</span>
              {isBackingUp && (
                <span className="text-blue-400 font-mono">· Memperbarui otomatis</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyLogs}
                disabled={logs.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Salin
              </button>
              <button
                type="button"
                onClick={onClearLogs}
                disabled={logs.length === 0 || isBackingUp}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan
              </button>
            </div>
          </div>

          <div
            ref={logContainerRef}
            className="h-64 overflow-y-auto p-5 font-mono text-[12.5px] leading-relaxed space-y-1.5"
          >
            {logs.length === 0 ? (
              isBackingUp ? (
                <div role="status" aria-live="polite" className="flex items-center gap-3 text-slate-300">
                  <RefreshCw className="w-4 h-4 animate-spin text-blue-400" />
                  Menyiapkan proses backup...
                </div>
              ) : (
                <div className="text-slate-500">Belum ada aktivitas backup.</div>
              )
            ) : (
              logs.map((entry) => {
                const levelColor =
                  entry.level === 'OK'
                    ? 'text-emerald-400'
                    : entry.level === 'WARN'
                      ? 'text-amber-400'
                      : entry.level === 'ERROR'
                        ? 'text-red-400'
                        : 'text-sky-400';

                return (
                  <div key={entry.id} className="flex items-start gap-3">
                    <span className="text-slate-500 shrink-0 tabular-nums">
                      {formatTimeShort(entry.timestamp)}
                    </span>
                    <span className={`shrink-0 font-semibold w-12 ${levelColor}`}>
                      [{entry.level}]
                    </span>
                    <span className="text-slate-200 break-words">{entry.message}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

        </>
      )}

      {page === 'targets' && (
        <>
      {/* Daftar Website yang Di-Backup */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden transition-colors">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-100 dark:border-blue-900/60 flex items-center justify-center shrink-0 mt-0.5">
              <Globe className="w-4 h-4 text-[#1d63ed] dark:text-blue-400" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Target Website ({selectedDomains.length}/{config.domains.length})
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onSyncWebsites}
              disabled={isSyncingWebsites}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingWebsites ? 'animate-spin' : ''}`} />
              {isSyncingWebsites ? 'Menyinkronkan...' : 'Sinkronkan CyberPanel'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('config')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0c45b6] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kelola Daftar
            </button>
          </div>
        </div>

        {syncStatusMsg && (
          <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
            {syncStatusMsg}
          </div>
        )}

        {config.domains.length === 0 ? (
          <div className="p-10 text-center">
            <Globe className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Belum ada website
            </p>
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <>
            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <TableControls
                query={targetQuery}
                onQueryChange={setTargetQuery}
                sortBy={targetSort}
                onSortChange={setTargetSort}
                placeholder="Cari domain atau direktori..."
                sortOptions={[
                  { value: 'domain-asc', label: 'Domain A–Z' },
                  { value: 'domain-desc', label: 'Domain Z–A' },
                ]}
              />
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 pl-6 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua website"
                      checked={
                        config.domains.length > 0 &&
                        selectedDomains.length === config.domains.length
                      }
                      onChange={onToggleAllDomains}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1d63ed]"
                    />
                  </th>
                  <SortableTableHeader className="py-3 px-4" label="Domain Website" sortBy={targetSort} ascendingValue="domain-asc" descendingValue="domain-desc" onSortChange={setTargetSort} />
                  <th className="py-3 px-4">Direktori Proyek / DocRoot</th>
                  <th className="py-3 px-4">Cakupan Data</th>
                  <th className="py-3 px-6 text-right">Status Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {                visibleTargets.map((domain) => {
                  const isSelected = selectedDomains.includes(domain);
                  const customPath = config.domainPaths?.[domain];
                  const isCustomRoot =
                    Boolean(customPath) && customPath !== `/home/${domain}/public_html`;
                  return (
                    <tr
                      key={domain}
                      onClick={() => onToggleDomain(domain)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-50/40 dark:bg-blue-950/25'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3.5 pl-6 pr-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Sertakan ${domain}`}
                          checked={isSelected}
                          onChange={() => onToggleDomain(domain)}
                          className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1d63ed]"
                        />
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {domain}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                        <div>{customPath || `/home/${domain}/public_html`}</div>
                        {isCustomRoot && (
                          <div className="text-[11px] font-sans text-[#1d63ed] dark:text-blue-400 mt-0.5">
                            Path kustom / Laravel
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                        {scopeSummary}
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            isSelected
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {isSelected ? 'Disertakan' : 'Dilewati'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {visibleTargets.length === 0 && (
                  <tr><td colSpan={5} className="px-6 py-8 text-center text-sm text-slate-500">
                    {targetQuery ? 'Tidak ada hasil yang cocok.' : 'Belum ada website.'}
                  </td></tr>
                )}
              </tbody>
            </table>
            </>
          </div>
        )}
      </section>

        </>
      )}

      {page === 'history' && (
        <>
      {/* Recent Runs History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden transition-colors">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Riwayat Backup
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('drive')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1d63ed] dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
            Google Drive
          </button>
        </div>

        {runs.length === 0 ? (
          <div className="p-10 text-center">
            <Database className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Belum ada riwayat backup
            </p>
          </div>
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <>
            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <TableControls
                query={runQuery}
                onQueryChange={setRunQuery}
                sortBy={runSort}
                onSortChange={setRunSort}
                placeholder="Cari nama arsip, pemicu, atau status..."
                sortOptions={[
                  { value: 'newest', label: 'Terbaru' },
                  { value: 'oldest', label: 'Terlama' },
                  { value: 'largest', label: 'Ukuran terbesar' },
                  { value: 'smallest', label: 'Ukuran terkecil' },
                  { value: 'name-asc', label: 'Nama A–Z' },
                  { value: 'name-desc', label: 'Nama Z–A' },
                  { value: 'trigger-asc', label: 'Pemicu A–Z' },
                  { value: 'trigger-desc', label: 'Pemicu Z–A' },
                  { value: 'duration-asc', label: 'Durasi terpendek' },
                  { value: 'duration-desc', label: 'Durasi terpanjang' },
                  { value: 'status-asc', label: 'Status A–Z' },
                  { value: 'status-desc', label: 'Status Z–A' },
                ]}
              />
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <SortableTableHeader className="py-3 px-6" label="Waktu" sortBy={runSort} ascendingValue="oldest" descendingValue="newest" onSortChange={setRunSort} />
                  <SortableTableHeader className="py-3 px-4" label="Nama Arsip" sortBy={runSort} ascendingValue="name-asc" descendingValue="name-desc" onSortChange={setRunSort} />
                  <SortableTableHeader className="py-3 px-4" label="Pemicu" sortBy={runSort} ascendingValue="trigger-asc" descendingValue="trigger-desc" onSortChange={setRunSort} />
                  <SortableTableHeader className="py-3 px-4 text-right" label="Ukuran" sortBy={runSort} ascendingValue="smallest" descendingValue="largest" onSortChange={setRunSort} />
                  <SortableTableHeader className="py-3 px-4 text-right" label="Durasi" sortBy={runSort} ascendingValue="duration-asc" descendingValue="duration-desc" onSortChange={setRunSort} />
                  <SortableTableHeader className="py-3 px-6" label="Status" sortBy={runSort} ascendingValue="status-asc" descendingValue="status-desc" onSortChange={setRunSort} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {visibleRuns.map((run) => (
                  <tr
                    key={run.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-6 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
                      {formatDateTimeId(run.createdAt)}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100 font-mono text-xs truncate max-w-xs">
                        {run.archiveName || run.serverName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                        {run.summaryMessage}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {run.triggerType === 'scheduled' ? 'Otomatis' : 'Manual'}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300 font-mono tabular-nums text-right whitespace-nowrap">
                      {formatBytes(run.archiveSizeBytes)}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums text-right whitespace-nowrap">
                      {run.durationMs > 0 ? `${(run.durationMs / 1000).toFixed(1)}s` : '—'}
                    </td>
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      {run.status === 'completed' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4" />
                          Berhasil
                        </span>
                      ) : run.status === 'failed' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
                          <AlertCircle className="w-4 h-4" />
                          Gagal
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                          <Clock className="w-4 h-4" />
                          Proses
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {visibleRuns.length === 0 && (
                  <tr><td colSpan={6} className="px-6 py-8 text-center text-sm text-slate-500">
                    {runQuery ? 'Tidak ada hasil yang cocok.' : 'Belum ada riwayat backup.'}
                  </td></tr>
                )}
              </tbody>
            </table>
            </>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
