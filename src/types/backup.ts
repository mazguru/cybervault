export type ActiveView =
  | 'overview'
  | 'backup'
  | 'targets'
  | 'storage'
  | 'history'
  | 'schedule'
  | 'drive'
  | 'config'
  | 'about'
  | 'appLogs'
  | 'profile'
  | 'users'
  | 'serverUsers';

export type BackupFrequency = 'daily' | 'weekly' | 'monthly' | 'interval_6h' | 'interval_12h';

export type ServerTimezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura' | 'UTC';
export type UserRole = 'super_admin' | 'admin' | 'user';
export type UserLoginMethod = 'local' | 'environment' | 'google';

export interface AuthUser {
  id: string;
  username?: string;
  email?: string;
  displayName: string;
  authMethod: 'local' | 'google';
  role: UserRole;
}

export interface ManagedUser extends AuthUser {
  createdAt: string;
  accountSource: UserLoginMethod;
  hasLocalPassword: boolean;
  status: 'pending' | 'active' | 'rejected';
  googleAccount: {
    email: string;
    linkedAt: string;
  } | null;
}

export interface AuthStatus {
  needsFirstRunSetup: boolean;
  envAdminConfigured: boolean;
  googleClientId: string;
  allowedEmailsConfigured: boolean;
  isCyberPanelHost: boolean;
  rcloneConfigured: boolean;
}

export interface HostInfo {
  isCyberPanelHost: boolean;
  rcloneConfigured: boolean;
  rcloneRemote: string;
}

export interface ServerInfo {
  application?: {
    name: string;
    environment: 'production' | 'development';
    runtime: string;
    uptime: number;
  } | null;
  hostname: string;
  model: string | null;
  cpuModel: string | null;
  logicalCores: number;
  memoryTotal: number;
  memoryFree: number;
  uptime: number;
  disk: { path: string; total: number; used: number; available: number } | null;
  addresses: Array<{ interface: string; family: string; address: string }>;
}

export interface StorageUsageReport {
  scannedAt: string;
  auditMode: 'read-only';
  websites: Array<{
    domain: string;
    path: string;
    additionalPaths: string[];
    websiteStatus: 'available' | 'not_found' | 'unavailable';
    websiteBytes: number | null;
    domainHomePath?: string;
    domainHomeBytes?: number | null;
    domainHomeStatus?: 'available' | 'not_found' | 'unavailable';
    domainHomePartial?: boolean;
    domainHomeIssues?: string[];
    cacheBytes: number | null;
    entriesScanned: number;
    partial: boolean;
    scanIssues: string[];
    database: {
      status: 'available' | 'not_detected' | 'unavailable';
      database: string | null;
      sizeBytes: number | null;
      message?: string;
    };
    emailBytes: number | null;
    emailStatus: 'available' | 'not_found' | 'unavailable';
    emailMessage?: string;
  }>;
  serverPaths: Array<{
    category: string;
    path: string;
    sizeBytes: number | null;
    status: 'available' | 'not_found' | 'unavailable';
    partial: boolean;
    entriesScanned: number;
    issues: string[];
  }>;
  recommendations: string[];
}

export interface StorageUsageHistoryResponse {
  latest: StorageUsageReport | null;
  history: StorageUsageReport[];
}

export interface ApplicationLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
}

export interface BackupConfig {
  id: string;
  ownerId?: string;
  serverName: string;
  cyberpanelUrl: string;
  cyberpanelUsername: string;
  backupMode: 'api_and_drive' | 'snapshot_and_drive';
  domains: string[];
  domainPaths?: Record<string, string>;
  includeFiles: boolean;
  includeDatabases: boolean;
  includeEmails: boolean;
  includeSslDns: boolean;
  excludeHeavyDeps?: boolean;
  driveFolderName: string;
  driveFolderId: string;
  compressionFormat: 'tar.gz' | 'tar.zst';
  retentionCount: number;
  updatedAt?: string;
}

export interface BackupSchedule {
  id: string;
  ownerId?: string;
  enabled: boolean;
  frequency: BackupFrequency;
  timeOfDay: string;
  dayOfWeek: number;
  dayOfMonth: number;
  timezone: ServerTimezone;
  autoPruneDrive: boolean;
  maxRetentionFiles: number;
  notifyEmail: string;
  lastTriggeredAt: string;
  updatedAt?: string;
}

export interface BackupRun {
  id: string;
  ownerId?: string;
  triggerType: 'manual' | 'scheduled';
  status: 'running' | 'completed' | 'failed';
  progress: number;
  serverName: string;
  domainsCount: number;
  archiveName: string;
  archiveSizeBytes: number;
  driveFileId: string;
  summaryMessage: string;
  durationMs: number;
  createdAt?: string;
  updatedAt?: string;
  stage?: string;
  logs?: BackupLogEntry[];
}

export interface BackupLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'OK' | 'WARN' | 'ERROR';
  message: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdTime: string;
  modifiedTime: string;
  parents?: string[];
  webViewLink?: string;
  description?: string;
}

export interface DriveStorageQuota {
  limit: number;
  usage: number;
  usageInDrive: number;
  usageInDriveTrash: number;
}
