import { useState } from 'react';
import { HardDrive, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatBytes } from '../lib/format';
import type { StorageUsageReport } from '../types/backup';

export function StorageUsageCard({ sessionToken }: { sessionToken: string }) {
  const [report, setReport] = useState<StorageUsageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scanStorage = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/storage-usage', {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const data = (await response.json()) as StorageUsageReport & { error?: string };
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memeriksa penyimpanan.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h3 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
            <HardDrive className="w-4 h-4 text-[#1d63ed]" /> Penyimpanan Website
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Website, cache, database, dan email · pemeriksaan baca-saja
          </p>
        </div>
        <button
          type="button"
          onClick={() => void scanStorage()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[#0c45b6] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Memindai...' : report ? 'Periksa Ulang' : 'Periksa Penggunaan'}
        </button>
      </div>

      {error && <p role="alert" className="px-5 py-3 text-sm text-red-700 dark:text-red-300">{error}</p>}

      {!report && !error && (
        <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
          Pemindaian dimulai saat diminta dan dapat memerlukan waktu pada website besar.
        </p>
      )}

      {report && (
        <>
          {report.websites.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
              Belum ada website yang dikonfigurasi.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Website</th>
                    <th className="px-3 py-3 font-semibold">Total Website</th>
                    <th className="px-3 py-3 font-semibold">Cache</th>
                    <th className="px-3 py-3 font-semibold">Database</th>
                    <th className="px-5 py-3 font-semibold">Email</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {report.websites.map((website) => (
                    <tr key={website.domain}>
                      <td className="px-5 py-3 align-top">
                        <div className="font-semibold text-slate-900 dark:text-white">{website.domain}</div>
                        <div className="mt-1 max-w-64 truncate font-mono text-[10px] text-slate-500" title={website.path}>
                          {website.path}
                        </div>
                        {website.additionalPaths.length > 0 && (
                          <div className="mt-1 max-w-64 truncate text-[10px] text-slate-500" title={website.additionalPaths.join(', ')}>
                            Data tambahan: {website.additionalPaths.join(', ')}
                          </div>
                        )}
                        {website.websiteStatus === 'not_found' && (
                          <div className="mt-1 text-amber-700 dark:text-amber-300">Direktori tidak ditemukan</div>
                        )}
                        {website.partial && (
                          <div className="mt-1 text-amber-700 dark:text-amber-300">Pemindaian parsial</div>
                        )}
                        {website.scanIssues.map((issue, index) => (
                          <div key={`${website.domain}-issue-${index}`} className="mt-1 text-amber-700 dark:text-amber-300">
                            {issue}
                          </div>
                        ))}
                      </td>
                      <td className="px-3 py-3 align-top font-medium text-slate-800 dark:text-slate-200">
                        {website.websiteBytes === null ? 'Tidak tersedia' : formatBytes(website.websiteBytes)}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-700 dark:text-slate-300">
                        {website.cacheBytes === null ? 'Tidak tersedia' : formatBytes(website.cacheBytes)}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-700 dark:text-slate-300">
                        {website.database.status === 'available' && website.database.sizeBytes !== null
                          ? `${formatBytes(website.database.sizeBytes)}${website.database.database ? ` · ${website.database.database}` : ''}`
                          : website.database.message || 'Tidak tersedia'}
                      </td>
                      <td className="px-5 py-3 align-top text-slate-700 dark:text-slate-300">
                        {website.emailBytes === null
                          ? website.emailMessage || (website.emailStatus === 'not_found' ? 'Tidak ditemukan' : 'Tidak tersedia')
                          : formatBytes(website.emailBytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="border-t border-slate-200 dark:border-slate-800 px-5 py-4">
            <h4 className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Cache &amp; Log Server
            </h4>
            {report.serverPaths.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pemeriksaan direktori server tersedia pada Linux/Ubuntu.
              </p>
            ) : (
              <div className="max-h-56 overflow-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="sticky top-0 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">Kategori</th>
                      <th className="py-2 px-3 font-semibold">Lokasi</th>
                      <th className="py-2 pl-3 text-right font-semibold">Ukuran</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.serverPaths.map((item) => (
                      <tr key={`${item.category}-${item.path}`}>
                        <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{item.category}</td>
                        <td className="py-2 px-3 font-mono text-[10px] text-slate-500">{item.path}</td>
                        <td className="py-2 pl-3 text-right text-slate-700 dark:text-slate-300">
                          {item.sizeBytes === null
                            ? item.status === 'not_found' ? 'Tidak ditemukan' : 'Tidak tersedia'
                            : `${formatBytes(item.sizeBytes)}${item.partial ? ' · Parsial' : ''}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid gap-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 px-5 py-4 sm:grid-cols-[1fr_auto]">
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Audit optimasi server
              </h4>
              <ul className="mt-1 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {report.recommendations.map((recommendation) => (
                  <li key={recommendation}>{recommendation}</li>
                ))}
              </ul>
            </div>
            <p className="self-end text-[10px] text-slate-500 dark:text-slate-400">
              Cache yang terdeteksi termasuk dalam total. Symlink di dalam lokasi tidak dihitung. Tidak ada file atau layanan yang diubah.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
