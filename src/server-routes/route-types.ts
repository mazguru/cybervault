import type { NextFunction, Request, Response } from 'express';

import type { UserRole } from '../types/backup.ts';

export interface SessionPayload {
  sub: string;
  userId: string;
  authMethod: 'local' | 'google';
  displayName: string;
  email?: string;
  role: UserRole;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  sessionUser?: SessionPayload;
}

export type RequireAuth = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => void;

export type RequireRole = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => void;

export interface BackupRunPayload {
  serverName: string;
  cyberpanelUrl: string;
  cyberpanelUsername: string;
  backupMode: 'api_and_drive' | 'snapshot_and_drive';
  domains: string[];
  domainPaths: Record<string, string>;
  includeFiles: boolean;
  includeDatabases: boolean;
  includeEmails: boolean;
  includeSslDns: boolean;
  excludeHeavyDeps: boolean;
  driveFolderName: string;
  driveFolderId: string;
  compressionFormat: 'tar.gz' | 'tar.zst';
  triggerType: 'manual' | 'scheduled';
  autoPruneDrive: boolean;
  maxRetentionFiles: number;
}
