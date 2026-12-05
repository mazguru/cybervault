import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  Database,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  History,
  Info,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  Settings,
  Server,
  ScrollText,
  Sun,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { BackupConsole } from './components/BackupConsole';
import { ApplicationInfoPage } from './components/ApplicationInfoPage';
import { ApplicationLogsPage } from './components/ApplicationLogsPage';
import { DriveFileManager } from './components/DriveFileManager';
import { LoginPage } from './components/LoginPage';
import { ScheduleSettings } from './components/ScheduleSettings';
import { ServerConfigPanel } from './components/ServerConfigPanel';
import { StorageUsageCard } from './components/StorageUsageCard';
import { SetupWizard } from './components/SetupWizard';
import { ProfilePage } from './components/ProfilePage';
import { UsersPage } from './components/UsersPage';
import { ServerUsersPage } from './components/ServerUsersPage';
import {
  clearAllTokens,
  getDriveToken,
  requestGoogleDriveAccessToken,
  restoreSession,
  setDriveToken as storeDriveToken,
  setSessionToken as storeSessionToken,
} from './lib/auth';
import {
  deleteDriveFile,
  downloadDriveFile,
  DriveAuthExpiredError,
  findOrCreateBackupFolder,
  getDriveStorageQuota,
  listBackupFiles,
} from './lib/driveApi';
import { getViewFromPath, VIEW_PATHS } from './lib/navigation';
import type {
  ActiveView,
  AuthStatus,
  AuthUser,
  BackupConfig,
  BackupLogEntry,
  BackupRun,
  BackupSchedule,
  DriveFileItem,
  DriveStorageQuota,
  HostInfo,
  UserRole,
} from './types/backup';

const DEFAULT_AUTH_STATUS: AuthStatus = {
  needsFirstRunSetup: false,
  envAdminConfigured: false,
  googleClientId: '',
  allowedEmailsConfigured: false,
  isCyberPanelHost: false,
  rcloneConfigured: false,
};

const DEFAULT_CONFIG: BackupConfig = {
  id: 'default-config',
  serverName: 'CyberPanel Server',
  cyberpanelUrl: '',
  cyberpanelUsername: 'admin',
  backupMode: 'snapshot_and_drive',
  domains: [],
  domainPaths: {},
  includeFiles: true,
  includeDatabases: true,
  includeEmails: true,
  includeSslDns: true,
  excludeHeavyDeps: true,
  driveFolderName: 'CyberPanel-Backups',
  driveFolderId: '',
  compressionFormat: 'tar.gz',
  retentionCount: 14,
};

const DEFAULT_SCHEDULE: BackupSchedule = {
  id: 'default-schedule',
  enabled: false,
  frequency: 'daily',
  timeOfDay: '02:00',
  dayOfWeek: 0,
  dayOfMonth: 1,
  timezone: 'Asia/Jakarta',
  autoPruneDrive: true,
  maxRetentionFiles: 14,
  notifyEmail: '',
  lastTriggeredAt: '',
};

const NAV_ITEMS: Array<{
  id: ActiveView;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
  adminOnly?: boolean;
  superAdminOnly?: boolean;
}> = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, group: 'Utama', adminOnly: true },
  { id: 'backup', label: 'Backup', icon: Database, group: 'Backup & Penyimpanan', adminOnly: true },
  { id: 'drive', label: 'Google Drive', icon: FolderOpen, group: 'Backup & Penyimpanan', adminOnly: true },
  { id: 'targets', label: 'Target Sync', icon: Globe, group: 'Backup & Penyimpanan', adminOnly: true },
  { id: 'storage', label: 'Penyimpanan', icon: HardDrive, group: 'Backup & Penyimpanan' },
  { id: 'history', label: 'Riwayat', icon: History, group: 'Backup & Penyimpanan' },
  { id: 'schedule', label: 'Jadwal', icon: CalendarClock, group: 'Backup & Penyimpanan', adminOnly: true },
  { id: 'config', label: 'Pengaturan', icon: Settings, group: 'Sistem', adminOnly: true },
  { id: 'appLogs', label: 'Log Aplikasi', icon: ScrollText, group: 'Sistem', adminOnly: true },
  { id: 'about', label: 'Informasi Aplikasi', icon: Info, group: 'Sistem' },
  { id: 'profile', label: 'Profil', icon: UserRound, group: 'Akun' },
  { id: 'users', label: 'Pengguna', icon: Users, group: 'Akun', superAdminOnly: true },
  { id: 'serverUsers', label: 'Pengguna Server', icon: Server, group: 'Akun', superAdminOnly: true },
];

function getNavigationForRole(role: UserRole) {
  return NAV_ITEMS.filter((item) =>
    item.superAdminOnly ? role === 'super_admin'
      : item.adminOnly ? role !== 'user'
        : role !== 'user' || ['history', 'storage', 'about', 'profile'].includes(item.id)
  );
}

const SETUP_DONE_STORAGE_KEY = 'cybervault_setup_done_v2';
const THEME_STORAGE_KEY = 'cybervault_theme';

export default function App() {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [isDark]);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionRetry, setSessionRetry] = useState(0);
  const [authStatus, setAuthStatus] = useState<AuthStatus>(DEFAULT_AUTH_STATUS);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(() => getDriveToken());

  const [activeView, setActiveView] = useState<ActiveView>(() => getViewFromPath(window.location.pathname));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigateToView = useCallback((view: ActiveView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
    const path = VIEW_PATHS[view];
    if (window.location.pathname !== path) {
      window.history.pushState({ view }, '', path);
    }
  }, []);
  useEffect(() => {
    if (!user) return;
    const allowedViews = getNavigationForRole(user.role);
    if (!allowedViews.some((item) => item.id === activeView)) {
      navigateToView(allowedViews[0]?.id || 'history');
    }
  }, [activeView, navigateToView, user]);

  useEffect(() => {
    const currentView = getViewFromPath(window.location.pathname);
    const canonicalPath = VIEW_PATHS[currentView];
    if (window.location.pathname !== canonicalPath) {
      window.history.replaceState({ view: currentView }, '', canonicalPath);
    }
    setActiveView(currentView);

    const handlePopState = () => {
      const view = getViewFromPath(window.location.pathname);
      setActiveView(view);
      const path = VIEW_PATHS[view];
      if (window.location.pathname !== path) {
        window.history.replaceState({ view }, '', path);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [config, setConfig] = useState<BackupConfig>(DEFAULT_CONFIG);
  const [schedule, setSchedule] = useState<BackupSchedule>(DEFAULT_SCHEDULE);
  const [runs, setRuns] = useState<BackupRun[]>([]);
  const [hostInfo, setHostInfo] = useState<HostInfo>({
    isCyberPanelHost: false,
    rcloneConfigured: false,
    rcloneRemote: 'gdrive',
  });
  const [selectedDomains, setSelectedDomains] = useState<string[]>(DEFAULT_CONFIG.domains);

  const [isSyncingWebsites, setIsSyncingWebsites] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [showSetupWizard, setShowSetupWizard] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveQuota, setDriveQuota] = useState<DriveStorageQuota | null>(null);
  const [driveScope, setDriveScope] = useState<'folder' | 'all_backups'>('folder');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isStartingBackup, setIsStartingBackup] = useState(false);
  const [backupStatusReady, setBackupStatusReady] = useState(false);
  const [backupStatusError, setBackupStatusError] = useState<string | null>(null);
  const [backupActionError, setBackupActionError] = useState<string | null>(null);
  const [backupProgress, setBackupProgress] = useState(0);
  const [backupStage, setBackupStage] = useState('Menunggu perintah eksekusi');
  const [logs, setLogs] = useState<BackupLogEntry[]>([]);
  const wasBackupRunning = useRef(false);

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (res.ok) {
        const data = (await res.json()) as AuthStatus;
        setAuthStatus(data);
        setHostInfo((prev) => ({
          ...prev,
          isCyberPanelHost: Boolean(data.isCyberPanelHost),
          rcloneConfigured: Boolean(data.rcloneConfigured),
        }));
      }
    } catch {
      // Ignore transient network errors during boot
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    let active = true;
    setSessionReady(false);
    setSessionError(null);
    void restoreSession().then((restored) => {
      if (!active) return;
      if (restored) {
        setSessionToken(restored.token);
        setUser(restored.user);
      }
      setSessionReady(true);
    }).catch((error: unknown) => {
      if (!active) return;
      setSessionError(error instanceof Error ? error.message : 'Gagal memeriksa sesi.');
    });
    return () => { active = false; };
  }, [sessionRetry]);

  const handleLogout = useCallback(() => {
    try {
      clearAllTokens();
    } catch (error) {
      setSessionError(`Gagal menghapus sesi: ${error instanceof Error ? error.message : 'penyimpanan tidak tersedia'}`);
      setSessionReady(false);
      return;
    }
    setSessionToken(null);
    setDriveToken(null);
    setUser(null);
    setDriveFiles([]);
    setDriveQuota(null);
    setDriveError(null);
    setBackupStatusReady(false);
    setBackupStatusError(null);
    setBackupActionError(null);
    setIsBackingUp(false);
    setShowSetupWizard(false);
    void loadAuthStatus();
  }, [loadAuthStatus]);

  const fetchServerState = useCallback(
    async (activeSessionToken?: string) => {
      const tokenToUse = activeSessionToken || sessionToken;
      if (!tokenToUse) return;
      const res = await fetch('/api/state', {
        headers: {
          Authorization: `Bearer ${tokenToUse}`,
        },
      });
      if (res.status === 401) {
        handleLogout();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        config: BackupConfig;
        schedule: BackupSchedule;
        hostInfo: HostInfo;
      };
      setConfig(data.config);
      setSchedule(data.schedule);
      setHostInfo(data.hostInfo);
      setSelectedDomains((prev) => {
        if (prev.length === 0) return data.config.domains;
        const allowed = new Set(data.config.domains);
        const kept = prev.filter((d) => allowed.has(d));
        const newlyAdded = data.config.domains.filter((d) => !prev.includes(d));
        return kept.length === 0 && newlyAdded.length === 0
          ? data.config.domains
          : [...kept, ...newlyAdded];
      });
    },
    [sessionToken, handleLogout]
  );

  useEffect(() => {
    if (!user || !sessionToken) return;
    void fetchServerState(sessionToken);

    if (!window.localStorage.getItem(SETUP_DONE_STORAGE_KEY)) {
      setShowSetupWizard(true);
    }

    const pollTimer = window.setInterval(() => {
      if (!isBackingUp) {
        void fetchServerState(sessionToken);
      }
    }, 60000);

    return () => window.clearInterval(pollTimer);
  }, [user, sessionToken, isBackingUp, fetchServerState]);

  useEffect(() => {
    if (!user || !sessionToken) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const response = await fetch('/api/backup/status', {
          headers: { Authorization: `Bearer ${sessionToken}` },
          cache: 'no-store',
        });
        if (response.status === 401) {
          handleLogout();
          return;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { run: BackupRun | null; runs: BackupRun[] };
        if (!active) return;
        setRuns(data.runs);
        setIsBackingUp(data.run?.status === 'running');
        setBackupProgress(data.run?.progress ?? 0);
        setBackupStage(data.run?.stage || data.run?.summaryMessage || 'Menunggu perintah eksekusi');
        setLogs(data.run?.logs || []);
        setBackupStatusError(null);
        setBackupStatusReady(true);
      } catch (error) {
        if (!active) return;
        setBackupStatusReady(false);
        setBackupStatusError(`Gagal memperbarui status backup: ${error instanceof Error ? error.message : 'kesalahan jaringan'}`);
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), 2000);
      }
    };
    void poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [user, sessionToken, handleLogout]);

  const handleDriveTokenExpired = useCallback(() => {
    storeDriveToken(null);
    setDriveToken(null);
    setDriveError(
      'Token sesi Google Drive berakhir. Klik "Hubungkan Akun Google Drive" untuk memperbarui otorisasi.'
    );
  }, []);

  const handleConnectGoogleDrive = useCallback(async (): Promise<string> => {
    setDriveError(null);
    const token = await requestGoogleDriveAccessToken(authStatus.googleClientId);
    storeDriveToken(token);
    setDriveToken(token);
    return token;
  }, [authStatus.googleClientId]);

  const driveSourceMode: 'oauth' | 'rclone' | 'disconnected' = driveToken
    ? 'oauth'
    : hostInfo.rcloneConfigured
      ? 'rclone'
      : 'disconnected';

  const refreshDriveData = useCallback(
    async (overrideFolderId?: string, overrideScope?: 'folder' | 'all_backups') => {
      if (!user || !sessionToken) return;

      if (driveToken) {
        setDriveLoading(true);
        setDriveError(null);
        try {
          let resolvedFolderId = overrideFolderId ?? config.driveFolderId;
          const targetScope = overrideScope ?? driveScope;

          if (targetScope === 'folder' && !resolvedFolderId) {
            const folder = await findOrCreateBackupFolder(driveToken, config.driveFolderName);
            resolvedFolderId = folder.id;
            const saveRes = await fetch('/api/config', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${sessionToken}`,
              },
              body: JSON.stringify({
                ...config,
                driveFolderName: folder.name,
                driveFolderId: folder.id,
              }),
            });
            if (saveRes.ok) {
              const saved = (await saveRes.json()) as { config: BackupConfig };
              setConfig(saved.config);
            }
          }

          const [filesRes, quotaRes] = await Promise.all([
            listBackupFiles(driveToken, {
              folderId: resolvedFolderId,
              scope: targetScope,
            }),
            getDriveStorageQuota(driveToken),
          ]);

          setDriveFiles(filesRes);
          setDriveQuota(quotaRes);
        } catch (err) {
          if (err instanceof DriveAuthExpiredError) {
            handleDriveTokenExpired();
            return;
          }
          setDriveError(err instanceof Error ? err.message : 'Gagal memuat data Google Drive.');
        } finally {
          setDriveLoading(false);
        }
        return;
      }

      if (hostInfo.rcloneConfigured) {
        setDriveLoading(true);
        setDriveError(null);
        try {
          const res = await fetch(
            `/api/rclone/files?folder=${encodeURIComponent(config.driveFolderName)}`,
            {
              headers: { Authorization: `Bearer ${sessionToken}` },
            }
          );
          if (res.status === 401) {
            handleLogout();
            return;
          }
          const data = (await res.json()) as { files?: DriveFileItem[]; error?: string };
          if (!res.ok) {
            throw new Error(data.error || 'Gagal membaca daftar file melalui rclone.');
          }
          setDriveFiles(data.files || []);
          setDriveQuota(null);
        } catch (err) {
          setDriveError(err instanceof Error ? err.message : 'Gagal memuat file via rclone.');
        } finally {
          setDriveLoading(false);
        }
      }
    },
    [
      user,
      sessionToken,
      driveToken,
      hostInfo.rcloneConfigured,
      config,
      driveScope,
      handleDriveTokenExpired,
      handleLogout,
    ]
  );

  useEffect(() => {
    if (user && sessionToken && (driveToken || hostInfo.rcloneConfigured)) {
      void refreshDriveData();
    }
  }, [
    user,
    sessionToken,
    driveToken,
    hostInfo.rcloneConfigured,
    config.driveFolderName,
    config.driveFolderId,
    driveScope,
    refreshDriveData,
  ]);

  useEffect(() => {
    if (!user || !sessionToken) {
      wasBackupRunning.current = false;
      return;
    }
    if (backupStatusReady && wasBackupRunning.current && !isBackingUp && (driveToken || hostInfo.rcloneConfigured)) {
      void refreshDriveData();
    }
    if (backupStatusReady) wasBackupRunning.current = isBackingUp;
  }, [user, sessionToken, backupStatusReady, isBackingUp, driveToken, hostInfo.rcloneConfigured, refreshDriveData]);

  const handleSaveConfig = async (
    updated: Omit<BackupConfig, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!sessionToken) throw new Error('Sesi belum aktif.');
    const res = await fetch('/api/config', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(updated),
    });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Sesi berakhir.');
    }
    const data = (await res.json()) as { config?: BackupConfig; error?: string };
    if (!res.ok || !data.config) {
      throw new Error(data.error || 'Gagal menyimpan konfigurasi server.');
    }
    setConfig(data.config);
    setSelectedDomains(data.config.domains);
  };

  const handleSaveSchedule = async (
    updated: Omit<BackupSchedule, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!sessionToken) throw new Error('Sesi belum aktif.');
    const res = await fetch('/api/schedule', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(updated),
    });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Sesi berakhir.');
    }
    const data = (await res.json()) as { schedule?: BackupSchedule; error?: string };
    if (!res.ok || !data.schedule) {
      throw new Error(data.error || 'Gagal menyimpan jadwal otomatis.');
    }
    setSchedule(data.schedule);
  };

  const handleSyncCyberPanelWebsites = useCallback(async (): Promise<string[]> => {
    if (!sessionToken) return config.domains;
    setIsSyncingWebsites(true);
    setSyncStatusMsg(null);
    try {
      const res = await fetch('/api/cyberpanel/websites', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
      });
      if (res.status === 401) {
        handleLogout();
        return config.domains;
      }
      const data = (await res.json()) as {
        isCyberPanelHost?: boolean;
        websites?: Array<{
          domain: string;
          state: string;
          docRoot?: string;
          projectRoot?: string;
          framework?: string;
        }>;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyinkronkan website CyberPanel.');
      }
      setSyncStatusMsg(data.message || 'Pemeriksaan website selesai.');

      const discoveredList = data.websites || [];
      const discovered = discoveredList.map((w) => w.domain);
      if (discovered.length === 0) {
        return config.domains;
      }

      const merged = Array.from(new Set([...discovered, ...config.domains])).slice(0, 100);
      const nextPaths: Record<string, string> = { ...(config.domainPaths || {}) };
      for (const site of discoveredList) {
        const detectedPath = site.projectRoot || site.docRoot;
        if (detectedPath && !nextPaths[site.domain]) {
          nextPaths[site.domain] = detectedPath;
        } else if (
          detectedPath &&
          nextPaths[site.domain] === `/home/${site.domain}/public_html` &&
          detectedPath !== nextPaths[site.domain]
        ) {
          nextPaths[site.domain] = detectedPath;
        }
      }

      const saveRes = await fetch('/api/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          ...config,
          domains: merged,
          domainPaths: nextPaths,
        }),
      });
      if (saveRes.ok) {
        const saved = (await saveRes.json()) as { config: BackupConfig };
        setConfig(saved.config);
      }
      setSelectedDomains(merged);
      return merged;
    } catch (err) {
      setSyncStatusMsg(
        err instanceof Error ? err.message : 'Gagal mengambil daftar website CyberPanel.'
      );
      return config.domains;
    } finally {
      setIsSyncingWebsites(false);
    }
  }, [sessionToken, config, handleLogout]);

  const handleToggleDomain = (domain: string) => {
    setSelectedDomains((prev) =>
      prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]
    );
  };

  const handleToggleAllDomains = () => {
    if (selectedDomains.length === config.domains.length) {
      setSelectedDomains([]);
    } else {
      setSelectedDomains(config.domains);
    }
  };

  const runBackupJob = useCallback(
    async (triggerType: 'manual' | 'scheduled') => {
      if (!user || !sessionToken || isBackingUp || isStartingBackup || !backupStatusReady) return;

      const domainsToBackup =
        triggerType === 'scheduled'
          ? config.domains
          : selectedDomains.length > 0
            ? selectedDomains
            : config.domains;

      setIsStartingBackup(true);
      setBackupActionError(null);
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        };
        if (driveToken) {
          headers['X-Drive-Token'] = driveToken;
        }

        const response = await fetch('/api/backup/run', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            serverName: config.serverName,
            cyberpanelUrl: config.cyberpanelUrl,
            cyberpanelUsername: config.cyberpanelUsername,
            backupMode: config.backupMode,
            domains: domainsToBackup,
            domainPaths: config.domainPaths || {},
            includeFiles: config.includeFiles,
            includeDatabases: config.includeDatabases,
            includeEmails: config.includeEmails,
            includeSslDns: config.includeSslDns,
            excludeHeavyDeps: config.excludeHeavyDeps ?? true,
            driveFolderName: config.driveFolderName,
            driveFolderId: config.driveFolderId,
            compressionFormat: config.compressionFormat,
            triggerType,
            autoPruneDrive: schedule.autoPruneDrive,
            maxRetentionFiles: schedule.maxRetentionFiles,
          }),
        });

        if (response.status === 401) {
          handleLogout();
          return;
        }
        if (!response.ok || !response.body) {
          const data = response.headers.get('content-type')?.includes('application/json')
            ? (await response.json()) as { error?: string }
            : null;
          throw new Error(data?.error || `Server merespons status ${response.status}`);
        }
        setIsBackingUp(true);
        setIsStartingBackup(false);

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let completedPayload: {
          archiveName: string;
          archiveSizeBytes: number;
          driveFileId: string;
          driveFolderId: string;
          durationMs: number;
          storageTarget?: string;
        } | null = null;
        let streamError: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            let eventType = 'message';
            let dataStr = '';
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataStr += line.slice(5).trim();
              }
            }
            if (!dataStr) continue;

            const parsed = JSON.parse(dataStr) as Record<string, unknown>;
            if (eventType === 'complete') {
              completedPayload = {
                archiveName: String(parsed.archiveName || ''),
                archiveSizeBytes: Number(parsed.archiveSizeBytes || 0),
                driveFileId: String(parsed.driveFileId || ''),
                driveFolderId: String(parsed.driveFolderId || ''),
                durationMs: Number(parsed.durationMs || 0),
                storageTarget: parsed.storageTarget ? String(parsed.storageTarget) : undefined,
              };
            } else if (eventType === 'error') {
              streamError = String(parsed.message || 'Eksekusi backup gagal.');
            }
          }
        }

        if (streamError) {
          if (streamError.includes('(401)') && driveToken) {
            handleDriveTokenExpired();
          }
          throw new Error(streamError);
        }

        if (completedPayload) {
          await fetchServerState(sessionToken);
          if (driveToken || hostInfo.rcloneConfigured) {
            await refreshDriveData(completedPayload.driveFolderId || undefined);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menjalankan backup.';
        setBackupActionError(`Permintaan backup: ${msg}. Periksa status backup sebelum mencoba lagi.`);
      } finally {
        setIsStartingBackup(false);
      }
    },
    [
      user,
      sessionToken,
      driveToken,
      config,
      schedule,
      selectedDomains,
      isBackingUp,
      isStartingBackup,
      backupStatusReady,
      hostInfo.rcloneConfigured,
      fetchServerState,
      refreshDriveData,
      handleLogout,
      handleDriveTokenExpired,
    ]
  );

  const handleClearBackupLogs = async () => {
    if (!sessionToken) return;
    setBackupActionError(null);
    try {
      const response = await fetch('/api/backup/logs', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (response.status === 401) {
        handleLogout();
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setLogs([]);
    } catch (error) {
      setBackupActionError(`Gagal membersihkan log: ${error instanceof Error ? error.message : 'kesalahan jaringan'}`);
    }
  };

  const handleProbeEndpoint = async (url: string) => {
    if (!sessionToken) throw new Error('Sesi belum aktif.');
    const res = await fetch('/api/cyberpanel/probe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({ cyberpanelUrl: url }),
    });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Sesi berakhir.');
    }
    const data = (await res.json()) as {
      reachable?: boolean;
      statusCode?: number;
      latencyMs?: number;
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Gagal menguji koneksi.');
    }
    return {
      reachable: Boolean(data.reachable),
      statusCode: Number(data.statusCode || 0),
      latencyMs: Number(data.latencyMs || 0),
      message: data.message || 'Selesai',
    };
  };

  const handleVerifyDriveFolder = async (folderName: string) => {
    let activeDriveToken = driveToken;
    if (!activeDriveToken) {
      activeDriveToken = await handleConnectGoogleDrive();
    }
    try {
      return await findOrCreateBackupFolder(activeDriveToken, folderName);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        handleDriveTokenExpired();
      }
      throw err;
    }
  };

  const handleDeleteDriveFiles = async (filesToDelete: DriveFileItem[]) => {
    if (driveToken) {
      try {
        for (const file of filesToDelete) {
          await deleteDriveFile(driveToken, file.id);
        }
        await refreshDriveData();
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          handleDriveTokenExpired();
          return;
        }
        setDriveError(err instanceof Error ? err.message : 'Gagal menghapus file di Google Drive.');
      }
      return;
    }

    if (hostInfo.rcloneConfigured && sessionToken) {
      try {
        for (const file of filesToDelete) {
          const res = await fetch('/api/rclone/files', {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({
              fileName: file.name,
              folderName: config.driveFolderName,
            }),
          });
          if (!res.ok) {
            const data = (await res.json()) as { error?: string };
            throw new Error(data.error || `Gagal menghapus ${file.name} via rclone.`);
          }
        }
        await refreshDriveData();
      } catch (err) {
        setDriveError(err instanceof Error ? err.message : 'Gagal menghapus file via rclone.');
      }
    }
  };

  const handleDownloadDriveFile = async (file: DriveFileItem) => {
    if (!driveToken) return;
    try {
      await downloadDriveFile(driveToken, file.id, file.name);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        handleDriveTokenExpired();
        return;
      }
      setDriveError(err instanceof Error ? err.message : 'Gagal mengunduh file dari Google Drive.');
    }
  };

  const handleStageRestore = async (file: DriveFileItem, domain: string): Promise<string> => {
    if (!sessionToken) throw new Error('Sesi login tidak tersedia.');
    const response = await fetch('/api/rclone/restore/stage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({
        fileName: file.name,
        domain,
        folderName: config.driveFolderName,
      }),
    });
    const data = (await response.json()) as { stagedPath?: string; error?: string };
    if (!response.ok) {
      throw new Error(data.error || 'Gagal menyiapkan arsip restore.');
    }
    if (!data.stagedPath) {
      throw new Error('Server tidak mengembalikan lokasi arsip yang disiapkan.');
    }
    return data.stagedPath;
  };

  const handleCompleteSetup = () => {
    window.localStorage.setItem(SETUP_DONE_STORAGE_KEY, '1');
    setShowSetupWizard(false);
  };

  const handleSaveFolderFromWizard = async (folderName: string, folderId: string) => {
    await handleSaveConfig({
      serverName: config.serverName,
      cyberpanelUrl: config.cyberpanelUrl,
      cyberpanelUsername: config.cyberpanelUsername,
      backupMode: config.backupMode,
      domains: config.domains,
      domainPaths: config.domainPaths || {},
      includeFiles: config.includeFiles,
      includeDatabases: config.includeDatabases,
      includeEmails: config.includeEmails,
      includeSslDns: config.includeSslDns,
      excludeHeavyDeps: config.excludeHeavyDeps ?? true,
      driveFolderName: folderName,
      driveFolderId: folderId,
      compressionFormat: config.compressionFormat,
      retentionCount: config.retentionCount,
    });
  };

  if (sessionError) {
    return (
      <div className="min-h-screen bg-[#f4f7fb] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-center space-y-4">
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">{sessionError}</p>
          <button type="button" onClick={() => setSessionRetry((value) => value + 1)}
            className="px-4 py-2 rounded-lg bg-[#1d63ed] text-white">Coba lagi</button>
        </div>
      </div>
    );
  }

  if (!authReady || !sessionReady) {
    return (
      <div className="min-h-screen bg-[#f4f7fb] dark:bg-slate-950 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Memeriksa konfigurasi server...
        </div>
      </div>
    );
  }

  if (!user || !sessionToken) {
    return (
      <LoginPage
        authStatus={authStatus}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onAuthenticated={(signedUser, token, nextDriveToken) => {
          storeSessionToken(token);
          setSessionToken(token);
          if (nextDriveToken) {
            storeDriveToken(nextDriveToken);
            setDriveToken(nextDriveToken);
          }
          setUser(signedUser);
        }}
        onBootstrapComplete={() => {
          setAuthStatus((prev) => ({ ...prev, needsFirstRunSetup: false }));
        }}
      />
    );
  }

  const visibleNavItems = getNavigationForRole(user.role);
  const activeNavItem = visibleNavItems.find((n) => n.id === activeView) || visibleNavItems[0];
  const canOperate = user.role !== 'user';
  const canManageUsers = user.role === 'super_admin';
  const operatorLabel = user.email || user.username || user.displayName;
  const operatorDisplayName = user.displayName || user.username || user.email || 'Administrator';
  const avatarInitial = operatorDisplayName.trim().charAt(0).toUpperCase() || 'A';

  return (
    <div className="min-h-screen bg-[#f4f7fb] dark:bg-slate-950 flex transition-colors">
      <aside className="hidden lg:flex lg:w-60 lg:flex-col h-screen sticky top-0 z-40 bg-[#123b91] text-white shrink-0">
        <div className="px-5 py-5 flex items-center gap-3 border-b border-white/10">
          <img src="/favicon.svg" alt="" className="w-10 h-10 rounded-xl shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight truncate">CyberVault</div>
            <div className="text-[11px] text-blue-200/80 truncate">Backup Console</div>
          </div>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-1">
          {visibleNavItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <div
                key={item.id}
                className={index > 0 && visibleNavItems[index - 1].group !== item.group ? 'mt-4' : ''}
              >
                {(index === 0 || visibleNavItems[index - 1].group !== item.group) && (
                  <div className={`px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-200/60 ${index === 0 ? '' : 'pt-3'}`}>
                    {item.group}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => navigateToView(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white text-blue-800 font-semibold shadow-sm'
                      : 'text-blue-100 hover:bg-white/10 hover:text-white font-medium'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : ''}`} />
                  <span>{item.label}</span>
                </button>
              </div>
            );
          })}
        </nav>

        <div className="shrink-0 p-3.5 border-t border-white/10 space-y-2">
          {canOperate && !driveToken && !hostInfo.rcloneConfigured && Boolean(authStatus.googleClientId) && (
            <button
              type="button"
              onClick={() => void handleConnectGoogleDrive()}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-emerald-500/20 hover:bg-emerald-500/30 rounded-lg transition-colors cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              Hubungkan Drive
            </button>
          )}
          {canOperate && <button
            type="button"
            onClick={() => setShowSetupWizard(true)}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-blue-100 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            Panduan Setup
          </button>}

          <div className="mt-2 p-3 rounded-xl bg-white/10 border border-white/10">
            <div className="text-xs font-semibold text-white truncate">{operatorDisplayName}</div>
            <div className="text-[11px] text-blue-200/80 truncate">
              {user.authMethod === 'google' ? user.email : `Admin Lokal · ${user.username}`}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-blue-100 hover:bg-white/10 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#123b91] text-white h-full flex flex-col z-10 shadow-xl">
            <div className="px-5 py-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <img src="/favicon.svg" alt="" className="w-8 h-8 rounded-lg" />
                <span className="text-sm font-bold">CyberVault</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-blue-100 hover:text-white rounded-lg"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-1">
              {visibleNavItems.map((item, index) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <div key={item.id} className={index > 0 && visibleNavItems[index - 1].group !== item.group ? 'mt-3' : ''}>
                    {(index === 0 || visibleNavItems[index - 1].group !== item.group) && (
                      <div className={`px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-blue-200/60 ${index === 0 ? '' : 'pt-3'}`}>
                        {item.group}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => navigateToView(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                        isActive
                          ? 'bg-white text-blue-800 font-semibold shadow-sm'
                          : 'text-blue-100 hover:bg-white/10 hover:text-white font-medium'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  </div>
                );
              })}
            </nav>
            <div className="shrink-0 p-4 border-t border-white/10 space-y-2.5">
              {canOperate && !driveToken && !hostInfo.rcloneConfigured && Boolean(authStatus.googleClientId) && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleConnectGoogleDrive();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-emerald-500/20 rounded-lg"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Hubungkan Google Drive
                </button>
              )}
              {canOperate && <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowSetupWizard(true);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-blue-100 hover:bg-white/10 hover:text-white rounded-lg"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Panduan Setup
              </button>}
              <div className="text-xs text-blue-200/80 truncate">{operatorLabel}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-blue-100 hover:bg-white/10 hover:text-white rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30 transition-colors">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
                CyberPanel Backup
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-bold text-slate-900 dark:text-white truncate">
                {activeNavItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={isDark ? 'Mode terang' : 'Mode gelap'}
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors cursor-pointer"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-[#1d63ed]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateToView('config')}
              aria-label="Konfigurasi Server"
              title="Konfigurasi Server"
              className="hidden sm:flex w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 items-center justify-center transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 pl-1 border-l border-slate-200 dark:border-slate-800">
              <div
                title={operatorDisplayName}
                className="w-9 h-9 rounded-full bg-gradient-to-br from-[#1d63ed] to-[#0c45b6] text-white text-xs font-bold flex items-center justify-center shadow-xs select-none"
              >
                {avatarInitial}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Keluar panel"
                title="Keluar panel"
                className="p-2 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto">
          {(activeView === 'history' || (canOperate && ['overview', 'backup', 'targets'].includes(activeView))) && sessionToken && (
            <BackupConsole
              page={
                activeView === 'overview' ? 'dashboard'
                  : activeView === 'backup' ? 'backup'
                    : activeView === 'targets' ? 'targets'
                      : 'history'
              }
              sessionToken={sessionToken}
              config={config}
              schedule={schedule}
              runs={runs}
              selectedDomains={selectedDomains}
              isSyncingWebsites={isSyncingWebsites}
              syncStatusMsg={syncStatusMsg}
              driveFileCount={driveFiles.length}
              driveQuota={driveQuota}
              isBackingUp={isStartingBackup || isBackingUp}
              backupStatusReady={backupStatusReady}
              backupStatusError={backupActionError || backupStatusError}
              progress={backupProgress}
              stageLabel={backupStage}
              logs={logs}
              onToggleDomain={handleToggleDomain}
              onToggleAllDomains={handleToggleAllDomains}
              onSyncWebsites={() => void handleSyncCyberPanelWebsites()}
              onStartBackup={() => void runBackupJob('manual')}
              onClearLogs={() => void handleClearBackupLogs()}
              onNavigate={navigateToView}
            />
          )}

          {canOperate && activeView === 'schedule' && (
            <ScheduleSettings schedule={schedule} onSaveSchedule={handleSaveSchedule} />
          )}

          {activeView === 'storage' && sessionToken && (
            <StorageUsageCard sessionToken={sessionToken} canScan={canOperate} />
          )}

          {activeView === 'about' && sessionToken && (
            <ApplicationInfoPage sessionToken={sessionToken} />
          )}

          {canOperate && activeView === 'appLogs' && sessionToken && (
            <ApplicationLogsPage sessionToken={sessionToken} />
          )}

          {activeView === 'profile' && sessionToken && (
            <ProfilePage
              sessionToken={sessionToken}
              googleClientId={authStatus.googleClientId}
              user={user}
              onUserUpdated={setUser}
            />
          )}

          {activeView === 'users' && sessionToken && canManageUsers && (
            <UsersPage sessionToken={sessionToken} currentUserId={user.id} />
          )}

          {activeView === 'serverUsers' && sessionToken && canManageUsers && (
            <ServerUsersPage sessionToken={sessionToken} />
          )}

          {canOperate && activeView === 'drive' && (
            <DriveFileManager
              files={driveFiles}
              domains={config.domains}
              quota={driveQuota}
              folderName={config.driveFolderName}
              scope={driveScope}
              driveSourceMode={driveSourceMode}
              canConnectGoogleDrive={Boolean(authStatus.googleClientId)}
              isLoading={driveLoading}
              errorMsg={driveError}
              onConnectGoogleDrive={async () => {
                await handleConnectGoogleDrive();
              }}
              onChangeScope={setDriveScope}
              onRefresh={() => void refreshDriveData()}
              onDownloadFile={handleDownloadDriveFile}
              onStageRestore={handleStageRestore}
              onDeleteFiles={handleDeleteDriveFiles}
            />
          )}

          {canOperate && activeView === 'config' && (
            <ServerConfigPanel
              config={config}
              schedule={schedule}
              onSaveConfig={handleSaveConfig}
              onProbeEndpoint={handleProbeEndpoint}
              onVerifyDriveFolder={handleVerifyDriveFolder}
            />
          )}
        </main>
      </div>

      {canOperate && <SetupWizard
        isOpen={showSetupWizard}
        operatorLabel={operatorLabel}
        config={config}
        schedule={schedule}
        isCyberPanelHost={hostInfo.isCyberPanelHost}
        rcloneConfigured={hostInfo.rcloneConfigured}
        hasDriveOAuth={Boolean(driveToken)}
        canConnectGoogleDrive={Boolean(authStatus.googleClientId)}
        isSyncingWebsites={isSyncingWebsites}
        syncStatusMsg={syncStatusMsg}
        onSyncWebsites={handleSyncCyberPanelWebsites}
        onConnectGoogleDrive={async () => {
          await handleConnectGoogleDrive();
        }}
        onVerifyDriveFolder={handleVerifyDriveFolder}
        onSaveFolderToConfig={handleSaveFolderFromWizard}
        onNavigate={navigateToView}
        onComplete={handleCompleteSetup}
      />}
    </div>
  );
}
