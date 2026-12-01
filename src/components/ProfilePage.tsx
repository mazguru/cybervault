import { useEffect, useState } from 'react';
import { Link2, LoaderCircle, Save, Unlink } from 'lucide-react';
import { requestGoogleIdentityToken } from '../lib/auth';
import type { AuthUser, UserRole } from '../types/backup';

interface Profile {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  googleLinked: boolean;
  googleEmail: string | null;
  googleLinkedAt: string | null;
  hasLocalPassword: boolean;
  canChangePassword: boolean;
  canUnlinkGoogle: boolean;
}

interface ProfilePageProps {
  sessionToken: string;
  googleClientId: string;
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  user: 'User',
};

export function ProfilePage({ sessionToken, googleClientId, user, onUserUpdated }: ProfilePageProps) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const updateProfile = async (url: string, method: string, body?: unknown) => {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${sessionToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = (await response.json()) as { profile?: Profile; error?: string };
    if (!response.ok || !data.profile) {
      throw new Error(data.error || 'Gagal memperbarui profil.');
    }
    setProfile(data.profile);
    setDisplayName(data.profile.displayName);
    onUserUpdated({
      ...user,
      displayName: data.profile.displayName,
      email: data.profile.googleEmail || undefined,
      role: data.profile.role,
    });
    return data.profile;
  };

  useEffect(() => {
    let active = true;
    void fetch('/api/profile', {
      headers: { Authorization: `Bearer ${sessionToken}` },
      cache: 'no-store',
    })
      .then(async (response) => {
        const data = (await response.json()) as { profile?: Profile; error?: string };
        if (!response.ok || !data.profile) throw new Error(data.error || 'Gagal memuat profil.');
        if (active) {
          setProfile(data.profile);
          setDisplayName(data.profile.displayName);
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Gagal memuat profil.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [sessionToken]);

  const runAction = async (action: () => Promise<unknown>, successMessage: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      setMessage(successMessage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Tindakan gagal.');
    } finally {
      setBusy(false);
    }
  };

  const linkGoogle = async () => {
    await runAction(async () => {
      const accessToken = await requestGoogleIdentityToken(googleClientId);
      await updateProfile('/api/profile/google', 'PUT', { accessToken });
    }, 'Akun Google berhasil dihubungkan.');
  };

  const unlinkGoogle = async () => {
    await runAction(() => updateProfile('/api/profile/google', 'DELETE'), 'Akun Google berhasil diputuskan.');
  };

  const saveName = async (event: React.FormEvent) => {
    event.preventDefault();
    await runAction(() => updateProfile('/api/profile', 'PATCH', { displayName }), 'Profil berhasil disimpan.');
  };

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    await runAction(async () => {
      await updateProfile('/api/profile/password', 'PATCH', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    }, 'Kata sandi berhasil diperbarui.');
  };

  return (
    <section className="space-y-5">
      <header>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Profil</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Kelola nama dan metode masuk akun.</p>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{message}</p>}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Memuat profil...</div>
      ) : profile ? (
        <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <form onSubmit={(event) => void saveName(event)} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-semibold text-slate-900 dark:text-white">Informasi akun</h3>
            <label htmlFor="profile-username" className="mt-4 block text-xs font-medium text-slate-500">Username</label>
            <input id="profile-username" value={profile.username} readOnly className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300" />
            <label htmlFor="profile-display-name" className="mt-4 block text-xs font-medium text-slate-500">Nama tampilan</label>
            <input id="profile-display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} minLength={2} maxLength={64} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            <p className="mt-4 text-xs text-slate-500">Hak akses <span className="font-semibold text-slate-700 dark:text-slate-200">{ROLE_LABELS[profile.role]}</span></p>
            <button disabled={busy} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"><Save className="h-4 w-4" />Simpan</button>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-semibold text-slate-900 dark:text-white">Akun Google</h3>
            {profile.googleLinked ? (
              <>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{profile.googleEmail}</p>
                <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">Terhubung</p>
                {profile.canUnlinkGoogle && (
                  <button type="button" disabled={busy} onClick={() => void unlinkGoogle()} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Unlink className="h-4 w-4" />Putuskan
                  </button>
                )}
                {!profile.canUnlinkGoogle && (
                  <p className="mt-4 text-xs text-slate-500">
                    {profile.hasLocalPassword
                      ? 'Masuk dengan username dan kata sandi untuk memutuskan tautan.'
                      : 'Tautan Google diperlukan sebagai metode masuk akun ini.'}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="mt-3 text-sm text-slate-500">Belum ada akun Google yang terhubung.</p>
                <button type="button" disabled={busy || !googleClientId} onClick={() => void linkGoogle()} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900">
                  <Link2 className="h-4 w-4" />Hubungkan Google
                </button>
                {!googleClientId && <p className="mt-2 text-xs text-amber-600">Google Client ID belum dikonfigurasi.</p>}
              </>
            )}
          </div>
        </div>
        {profile.canChangePassword ? <form onSubmit={(event) => void savePassword(event)} className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-semibold text-slate-900 dark:text-white">Kata sandi</h3>
          {profile.hasLocalPassword ? (
            <label htmlFor="current-password" className="mt-4 block text-xs font-medium text-slate-500">
              Kata sandi saat ini
              <input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            </label>
          ) : (
            <p className="mt-2 text-xs text-slate-500">Akun Google-only: buat kata sandi lokal baru agar tersedia metode login alternatif.</p>
          )}
          <label htmlFor="new-password" className="mt-4 block text-xs font-medium text-slate-500">
            Kata sandi baru (8–128 karakter)
            <input id="new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} maxLength={128} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
          </label>
          <label htmlFor="confirm-new-password" className="mt-4 block text-xs font-medium text-slate-500">
            Konfirmasi kata sandi baru
            <input id="confirm-new-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} maxLength={128} required className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
          </label>
          <button disabled={busy} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            <Save className="h-4 w-4" />Ubah kata sandi
          </button>
        </form> : (
          <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            Kata sandi akun environment dikelola melalui konfigurasi server.
          </div>
        )}
        </div>
      ) : null}
    </section>
  );
}
