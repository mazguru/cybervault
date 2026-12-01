import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ScrollText } from 'lucide-react';
import type { ApplicationLogEntry } from '../types/backup';
import { TableControls } from './TableControls';
import { SortableTableHeader } from './SortableTableHeader';

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'medium' }).format(date);
}

export function ApplicationLogsPage({ sessionToken }: { sessionToken: string }) {
  const [logs, setLogs] = useState<ApplicationLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const filteredLogs = useMemo(() => {
    const search = query.trim().toLowerCase();
    return logs
      .filter((entry) => !search || `${entry.timestamp} ${entry.level} ${entry.message}`.toLowerCase().includes(search))
      .sort((left, right) => {
        if (sortBy.startsWith('level')) {
          const order = left.level.localeCompare(right.level);
          return sortBy === 'level-desc' ? -order : order;
        }
        const order = new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime();
        return sortBy === 'oldest' ? order : -order;
      });
  }, [logs, query, sortBy]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/application-logs', {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const data = (await response.json()) as { logs?: ApplicationLogEntry[]; error?: string };
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setLogs(data.logs || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Gagal memuat log aplikasi.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-5 dark:border-slate-800">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
            <ScrollText className="h-5 w-5 text-[#1d63ed]" /> Log Aplikasi
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Aktivitas server terbaru; isi request dan kredensial tidak disimpan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Memuat...' : 'Perbarui'}
        </button>
      </header>

      <div className="p-5">
        {error && <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        {loading && logs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Memuat log...</p>
        ) : logs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Belum ada aktivitas tercatat.</p>
        ) : (
          <>
          <div className="mb-3">
            <TableControls
              query={query}
              onQueryChange={setQuery}
              sortBy={sortBy}
              onSortChange={setSortBy}
              placeholder="Cari aktivitas atau level..."
              sortOptions={[
                { value: 'newest', label: 'Terbaru' },
                { value: 'oldest', label: 'Terlama' },
                { value: 'level', label: 'Level A–Z' },
                { value: 'level-desc', label: 'Level Z–A' },
              ]}
            />
          </div>
          <div className="max-h-[65vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Waktu" sortBy={sortBy} ascendingValue="oldest" descendingValue="newest" onSortChange={setSortBy} />
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Level" sortBy={sortBy} ascendingValue="level" descendingValue="level-desc" onSortChange={setSortBy} />
                  <th className="px-4 py-3 font-semibold">Aktivitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLogs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                      {formatDateTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`font-semibold ${
                        entry.level === 'ERROR'
                          ? 'text-red-600 dark:text-red-400'
                          : entry.level === 'WARN'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}>{entry.level}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                      {entry.message}
                    </td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-500">Tidak ada hasil yang cocok.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          </>
        )}
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Maksimal 1.000 aktivitas terbaru disimpan pada server.
        </p>
      </div>
    </section>
  );
}
