import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Server } from 'lucide-react';
import { formatBytes } from '../lib/format';
import type { ServerInfo } from '../types/backup';

function formatUptime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return `${days} hari ${hours} jam ${minutes % 60} menit`;
}

export function ServerInfoCard({ sessionToken }: { sessionToken: string }) {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/server-info', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setInfo((await response.json()) as ServerInfo);
      setError(null);
    } catch (err) {
      setError(`Gagal memuat informasi server: ${err instanceof Error ? err.message : 'kesalahan jaringan'}`);
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs p-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
            <Server className="w-5 h-5 text-[#1d63ed]" /> Informasi Server
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Server tempat CyberVault berjalan · diperbarui setiap 60 detik
          </p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading}
          aria-label="Perbarui informasi server"
          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400 mt-4">{error}</p>}
      {!info && !error && <p className="text-sm text-slate-500 mt-4">Memuat informasi server...</p>}
      {info && (
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-5 text-sm">
          <div><dt className="text-slate-500 dark:text-slate-400">Hostname / model server</dt>
            <dd className="mt-1 text-slate-900 dark:text-white break-words">{info.hostname} · {info.model || 'Model tidak tersedia'}</dd></div>
          <div><dt className="text-slate-500 dark:text-slate-400">CPU</dt>
            <dd className="mt-1 text-slate-900 dark:text-white break-words">{info.cpuModel || 'Model tidak tersedia'} · {info.logicalCores} core logis</dd></div>
          <div><dt className="text-slate-500 dark:text-slate-400">RAM</dt>
            <dd className="mt-1 text-slate-900 dark:text-white">{formatBytes(info.memoryFree)} bebas / {formatBytes(info.memoryTotal)} total</dd></div>
          <div><dt className="text-slate-500 dark:text-slate-400">Disk snapshot CyberVault</dt>
            <dd className="mt-1 text-slate-900 dark:text-white">{info.disk ? `${formatBytes(info.disk.used)} terpakai / ${formatBytes(info.disk.total)} · ${formatBytes(info.disk.available)} tersedia` : 'Tidak tersedia'}</dd>
            {info.disk && <dd className="text-xs text-slate-500 break-all">{info.disk.path}</dd>}</div>
          <div><dt className="text-slate-500 dark:text-slate-400">Uptime</dt>
            <dd className="mt-1 text-slate-900 dark:text-white">{formatUptime(info.uptime)}</dd></div>
          <div><dt className="text-slate-500 dark:text-slate-400">IPv4 / IPv6 interface</dt>
            <dd className="mt-1 text-slate-900 dark:text-white break-all">
              {info.addresses.length ? info.addresses.map((item) => (
                <div key={`${item.interface}-${item.address}`}>{item.interface} ({item.family}): {item.address}</div>
              )) : 'Tidak ada alamat non-loopback'}
            </dd></div>
        </dl>
      )}
    </section>
  );
}
