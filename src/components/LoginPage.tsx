import { useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { requestGoogleIdentityToken } from '../lib/auth';
import type { AuthStatus, AuthUser } from '../types/backup';

interface LoginPageProps {
  authStatus: AuthStatus;
  isDark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (user: AuthUser, sessionToken: string, driveToken: string | null) => void;
  onBootstrapComplete: () => void;
}

export function LoginPage({
  authStatus,
  isDark,
  onToggleTheme,
  onAuthenticated,
  onBootstrapComplete,
}: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleLocalBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password.length < 8) {
      setErrorMsg('Password admin minimal 8 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password tidak cocok.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Gagal membuat akun admin pertama.');
      }
      onBootstrapComplete();
      onAuthenticated(data.user, data.token, null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat akun admin.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLocalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Username atau password salah.');
      }
      onAuthenticated(data.user, data.token, null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Autentikasi gagal.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setIsLoading(true);
    try {
      const accessToken = await requestGoogleIdentityToken(authStatus.googleClientId);
      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
        pendingApproval?: boolean;
        message?: string;
      };
      if (res.status === 202 && data.pendingApproval) {
        setStatusMsg(data.message || 'Pendaftaran diterima dan menunggu persetujuan Super Admin.');
        return;
      }
      if (!res.ok || !data.token || !data.user) {
        throw new Error(data.error || 'Verifikasi akun Google gagal.');
      }
      onAuthenticated(data.user, data.token, null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Login Google gagal. Pastikan popup tidak diblokir browser.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#f4f7fb] dark:bg-slate-950 transition-colors">
      {/* Left Royal-Blue Brand & Feature Panel */}
      <div className="relative hidden lg:flex lg:col-span-6 bg-gradient-to-br from-[#1d63ed] via-[#0c45b6] to-[#062d85] overflow-hidden flex-col justify-between p-12 xl:p-16 text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 -right-24 w-96 h-96 rounded-full bg-white/8 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-24 w-96 h-96 rounded-full bg-blue-300/10 blur-3xl"
        />

        {/* Brand Identity */}
        <div className="relative z-10 flex items-center gap-3.5">
          <img src="/favicon.svg" alt="" className="w-11 h-11 rounded-xl shadow-md shrink-0" />
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-100/85">
              CYBERVAULT
            </div>
            <div className="text-base font-bold tracking-tight text-white">
              CyberVault Backup
            </div>
          </div>
        </div>

        <div className="relative z-10 max-w-lg my-auto py-10 space-y-5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-200/90">
            BACKUP SERVER
          </div>

          <h1 className="text-4xl xl:text-[42px] font-bold leading-[1.12] tracking-tight text-white">
            Kelola backup dengan mudah.
          </h1>

          <p className="text-blue-100/85 text-sm leading-relaxed">
            Satu panel untuk server, jadwal, dan arsip CyberPanel.
          </p>
        </div>

        <div className="relative z-10 text-xs text-blue-200/75 font-mono">
          Standalone VPS Console
        </div>
      </div>

      {/* Right Authentication Area */}
      <div className="lg:col-span-6 flex flex-col justify-between p-6 sm:p-10 bg-[#f4f7fb] dark:bg-slate-950">
        {/* Top Bar with Theme Toggle & Mobile Logo */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 lg:hidden">
            <img src="/favicon.svg" alt="" className="w-9 h-9 rounded-xl shadow-xs" />
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-[#1d63ed] dark:text-blue-400">
                CYBERVAULT
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white leading-none">
                CyberVault
              </div>
            </div>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs transition-colors cursor-pointer"
          >
            {isDark ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Mode terang</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#1d63ed]" />
                <span>Mode gelap</span>
              </>
            )}
          </button>
        </div>

        {/* Centered Header + Card */}
        <div className="w-full max-w-md mx-auto my-auto py-8">
          <div className="text-center mb-6">
            <h2 className="text-2xl sm:text-[26px] font-bold text-slate-900 dark:text-white tracking-tight">
              Masuk
            </h2>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-xl shadow-slate-200/60 dark:shadow-none p-7 sm:p-8">
            {errorMsg && (
              <div
                role="alert"
                className="mt-5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 text-xs text-red-700 dark:text-red-300 leading-relaxed"
              >
                {errorMsg}
              </div>
            )}

            {statusMsg && (
              <div role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs leading-relaxed text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {statusMsg}
              </div>
            )}

            {authStatus.needsFirstRunSetup ? (
                <form onSubmit={handleLocalBootstrap} className="mt-6 space-y-4">
                  <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                    Buat akun administrator untuk memulai.
                  </div>

                  <div>
                    <label
                      htmlFor="setup-username"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Username admin
                    </label>
                    <input
                      id="setup-username"
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-[#1d63ed] focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setup-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Kata sandi baru (min. 8 karakter)
                    </label>
                    <div className="relative">
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan password kuat"
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-[#1d63ed] focus:ring-2 focus:ring-blue-500/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-confirm"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Konfirmasi kata sandi
                    </label>
                    <div className="relative">
                      <input
                        id="setup-confirm"
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Ulangi kata sandi"
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-[#1d63ed] focus:ring-2 focus:ring-blue-500/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi' : 'Lihat konfirmasi'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-[#1d63ed] to-[#0c45b6] hover:from-[#1755d1] hover:to-[#0a3a99] disabled:opacity-60 rounded-xl shadow-sm transition-all cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    {isLoading ? 'Menyimpan Akun Admin...' : 'SIMPAN & MASUK'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleLocalLogin} className="mt-6 space-y-4">
                  <div>
                    <label
                      htmlFor="login-username"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Username admin
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Masukkan username"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-[#1d63ed] focus:ring-2 focus:ring-blue-500/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Kata sandi
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan kata sandi"
                        className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-slate-50/70 dark:bg-slate-800/70 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:border-[#1d63ed] focus:ring-2 focus:ring-blue-500/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-[#1d63ed] to-[#0c45b6] hover:from-[#1755d1] hover:to-[#0a3a99] disabled:opacity-60 rounded-xl shadow-sm transition-all cursor-pointer mt-2"
                  >
                    <Lock className="w-4 h-4" />
                    {isLoading ? 'MEMVERIFIKASI...' : 'MASUK'}
                  </button>
                </form>
              )}

            <div className="mt-5 border-t border-slate-100 pt-5 dark:border-slate-800">
              <button
                type="button"
                onClick={() => void handleGoogleLogin()}
                disabled={isLoading || !authStatus.googleClientId}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
              >
                {isLoading ? 'Menghubungkan Google...' : 'Masuk / Daftar dengan Google'}
              </button>
              {!authStatus.googleClientId && (
                <p className="mt-2 text-center text-xs text-amber-700 dark:text-amber-300">
                  Google Client ID belum dikonfigurasi.
                </p>
              )}
            </div>

            <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Data tersimpan aman di server Anda.
              </span>
            </div>
          </div>

          <p className="text-center text-xs text-slate-400 dark:text-slate-500 mt-6">
            © 2026 CyberVault. All rights reserved.
          </p>
        </div>

        <div className="h-2" />
      </div>
    </div>
  );
}
