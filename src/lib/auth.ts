import type { AuthUser } from '../types/backup';

const SESSION_STORAGE_KEY = 'cybervault_session_token';
let sessionToken: string | null = null;
let driveAccessToken: string | null = null;

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GoogleTokenResponse) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  }
}

export function setSessionToken(token: string | null): void {
  if (token) {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, token);
  } else {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  }
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken || window.sessionStorage.getItem(SESSION_STORAGE_KEY);
}

export async function restoreSession(): Promise<{ user: AuthUser; token: string } | null> {
  const token = getSessionToken();
  if (!token) return null;

  const response = await fetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (response.status === 401) {
    setSessionToken(null);
    return null;
  }
  if (!response.ok) throw new Error(`Pemeriksaan sesi gagal (HTTP ${response.status}).`);

  const data = (await response.json()) as {
    user?: {
      sub?: string;
      userId?: string;
      authMethod?: string;
      displayName?: string;
      email?: string;
      role?: AuthUser['role'];
    };
  };
  const session = data.user;
  if (
    !session?.sub ||
    !session.userId ||
    !session.displayName ||
    !session.role ||
    (session.authMethod !== 'local' && session.authMethod !== 'google')
  ) {
    throw new Error('Respons pemeriksaan sesi tidak valid.');
  }
  return {
    token,
    user: {
      id: session.userId,
      authMethod: session.authMethod,
      displayName: session.displayName,
      role: session.role,
      ...(session.authMethod === 'local' ? { username: session.sub.slice('local:'.length) } : {}),
      ...(session.email ? { email: session.email } : {}),
    },
  };
}

export function setDriveToken(token: string | null): void {
  driveAccessToken = token;
}

export function getDriveToken(): string | null {
  return driveAccessToken;
}

export function clearAllTokens(): void {
  setSessionToken(null);
  driveAccessToken = null;
}

function waitForGoogleGsi(timeoutMs = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (window.google?.accounts?.oauth2) {
        window.clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        window.clearInterval(timer);
        reject(
          new Error(
            'Layanan Google Identity Services belum termuat. Periksa koneksi internet atau coba muat ulang halaman.'
          )
        );
      }
    }, 100);
  });
}

export async function requestGoogleDriveAccessToken(clientId: string): Promise<string> {
  const token = await requestGoogleToken(
    clientId,
    'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile'
  );
  driveAccessToken = token;
  return token;
}

export function requestGoogleIdentityToken(clientId: string): Promise<string> {
  return requestGoogleToken(clientId, 'openid email profile');
}

async function requestGoogleToken(clientId: string, scope: string): Promise<string> {
  if (!clientId) {
    throw new Error(
      'Google Client ID belum dikonfigurasi. Tambahkan VITE_GOOGLE_CLIENT_ID pada file .env server.'
    );
  }

  await waitForGoogleGsi();

  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('Google OAuth client tidak tersedia.'));
      return;
    }

    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(resp.error_description || resp.error || 'Otorisasi Google Drive dibatalkan.')
          );
          return;
        }
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || `Popup Google OAuth gagal (${err.type}).`));
      },
    });

    tokenClient.requestAccessToken({ prompt: 'select_account' });
  });
}
