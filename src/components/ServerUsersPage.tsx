import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoaderCircle, RefreshCw, Server, Users } from 'lucide-react';
import { TableControls } from './TableControls';
import { SortableTableHeader } from './SortableTableHeader';

interface ServerUser {
  username: string;
  uid: number;
  gid: number;
  home: string;
  shell: string;
}

interface ServerUsersPageProps {
  sessionToken: string;
}

interface CyberPanelWebsite {
  domain: string;
  state: string;
  ownerUsername?: string;
  adminEmail?: string;
}

interface CyberPanelDiscovery {
  isCyberPanelHost: boolean;
  source: 'cyberpanel_cli' | 'lsws_vhosts' | 'none';
  websites: CyberPanelWebsite[];
  message: string;
}

export function ServerUsersPage({ sessionToken }: ServerUsersPageProps) {
  const [users, setUsers] = useState<ServerUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cyberPanelDiscovery, setCyberPanelDiscovery] = useState<CyberPanelDiscovery | null>(null);
  const [cyberPanelLoading, setCyberPanelLoading] = useState(true);
  const [cyberPanelError, setCyberPanelError] = useState<string | null>(null);
  const [cyberPanelQuery, setCyberPanelQuery] = useState('');
  const [cyberPanelSort, setCyberPanelSort] = useState('username-asc');
  const [linuxQuery, setLinuxQuery] = useState('');
  const [linuxSort, setLinuxSort] = useState('username-asc');

  const loadUsers = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch('/api/server-users', {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const data = (await response.json()) as { users?: ServerUser[]; error?: string };
      if (!response.ok || !data.users) throw new Error(data.error || 'Gagal memuat daftar akun server.');
      setUsers(data.users);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal memuat daftar akun server.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  const loadCyberPanelAccounts = useCallback(async () => {
    setCyberPanelError(null);
    try {
      const response = await fetch('/api/cyberpanel/websites', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: 'no-store',
      });
      const data = (await response.json()) as CyberPanelDiscovery & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal menyinkronkan akun CyberPanel.');
      setCyberPanelDiscovery(data);
    } catch (cause) {
      setCyberPanelError(cause instanceof Error ? cause.message : 'Gagal menyinkronkan akun CyberPanel.');
    } finally {
      setCyberPanelLoading(false);
    }
  }, [sessionToken]);

  const cyberPanelAccounts = useMemo(() => {
    const accounts = new Map<string, { username: string; email?: string; websites: string[] }>();
    for (const website of cyberPanelDiscovery?.websites || []) {
      const username = website.ownerUsername?.trim();
      if (!username) continue;
      const account = accounts.get(username) || {
        username,
        email: website.adminEmail,
        websites: [],
      };
      account.websites.push(website.domain);
      accounts.set(username, account);
    }
    return Array.from(accounts.values()).sort((left, right) => left.username.localeCompare(right.username));
  }, [cyberPanelDiscovery]);
  const filteredCyberPanelAccounts = useMemo(() => {
    const query = cyberPanelQuery.trim().toLowerCase();
    return cyberPanelAccounts
      .filter((account) =>
        !query || `${account.username} ${account.email || ''} ${account.websites.join(' ')}`.toLowerCase().includes(query)
      )
      .sort((left, right) => {
        const order = cyberPanelSort.startsWith('email-')
          ? (left.email || '').localeCompare(right.email || '')
          : cyberPanelSort.startsWith('websites-')
            ? left.websites.length - right.websites.length
            : left.username.localeCompare(right.username);
        return cyberPanelSort.endsWith('-desc') ? -order : order;
      });
  }, [cyberPanelAccounts, cyberPanelQuery, cyberPanelSort]);
  const filteredLinuxUsers = useMemo(() => {
    const query = linuxQuery.trim().toLowerCase();
    return users
      .filter((user) => !query || `${user.username} ${user.uid} ${user.gid} ${user.home} ${user.shell}`.toLowerCase().includes(query))
      .sort((left, right) => {
        const order = linuxSort.startsWith('uid-')
          ? left.uid - right.uid
          : linuxSort.startsWith('home-')
            ? left.home.localeCompare(right.home)
            : linuxSort.startsWith('shell-')
              ? left.shell.localeCompare(right.shell)
              : left.username.localeCompare(right.username);
        return linuxSort.endsWith('-desc') ? -order : order;
      });
  }, [users, linuxQuery, linuxSort]);

  useEffect(() => {
    void Promise.all([loadUsers(), loadCyberPanelAccounts()]);
  }, [loadUsers, loadCyberPanelAccounts]);

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Pengguna Server</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Akun Linux VPS dan akun pemilik website CyberPanel, terpisah dari akun aplikasi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setCyberPanelLoading(true);
            void Promise.all([loadUsers(), loadCyberPanelAccounts()]);
          }}
          disabled={loading || cyberPanelLoading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-4 w-4" />Sinkronkan ulang
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      <section className="space-y-3">
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-white">Akun CyberPanel</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Akun yang terhubung sebagai pemilik website dari hasil sinkronisasi CyberPanel.</p>
        </div>
        {cyberPanelError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{cyberPanelError}</p>}
        {!cyberPanelLoading && !cyberPanelError && cyberPanelDiscovery && !cyberPanelDiscovery.isCyberPanelHost && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            CyberPanel tidak terdeteksi pada host aplikasi. Sinkronisasi akun harus dijalankan dari VPS CyberPanel.
          </p>
        )}
        {cyberPanelDiscovery?.message && <p className="text-xs text-slate-500 dark:text-slate-400">{cyberPanelDiscovery.message}</p>}
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {cyberPanelLoading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Menyinkronkan akun CyberPanel...</div>
          ) : (
            <>
            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <TableControls
                query={cyberPanelQuery}
                onQueryChange={setCyberPanelQuery}
                sortBy={cyberPanelSort}
                onSortChange={setCyberPanelSort}
                placeholder="Cari pengguna, email, atau website..."
                sortOptions={[
                  { value: 'username-asc', label: 'Pengguna A–Z' },
                  { value: 'username-desc', label: 'Pengguna Z–A' },
                  { value: 'email-asc', label: 'Email A–Z' },
                  { value: 'email-desc', label: 'Email Z–A' },
                  { value: 'websites-desc', label: 'Website terbanyak' },
                  { value: 'websites-asc', label: 'Website tersedikit' },
                ]}
              />
            </div>
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60">
                <tr>
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Nama pengguna" sortBy={cyberPanelSort} ascendingValue="username-asc" descendingValue="username-desc" onSortChange={setCyberPanelSort} />
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Email" sortBy={cyberPanelSort} ascendingValue="email-asc" descendingValue="email-desc" onSortChange={setCyberPanelSort} />
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Website" sortBy={cyberPanelSort} ascendingValue="websites-asc" descendingValue="websites-desc" onSortChange={setCyberPanelSort} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCyberPanelAccounts.map((account) => (
                  <tr key={account.username}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{account.username}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{account.email || '—'}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{account.websites.join(', ')}</td>
                  </tr>
                ))}
                {filteredCyberPanelAccounts.length === 0 && (
                  <tr><td colSpan={3} className="px-4 py-8 text-center text-sm text-slate-500"><span className="inline-flex items-center gap-2"><Users className="h-4 w-4" />{cyberPanelQuery ? 'Tidak ada hasil yang cocok.' : 'Belum ada akun pemilik website dari CyberPanel.'}</span></td></tr>
                )}
              </tbody>
            </table>
            </>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="font-semibold text-slate-900 dark:text-white">Akun Linux VPS</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Daftar akun sistem Linux dari `/etc/passwd`.</p>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Memuat akun Linux...</div>
          ) : (
            <>
            <div className="border-b border-slate-200 p-3 dark:border-slate-800">
              <TableControls
                query={linuxQuery}
                onQueryChange={setLinuxQuery}
                sortBy={linuxSort}
                onSortChange={setLinuxSort}
                placeholder="Cari username, UID, home, atau shell..."
                sortOptions={[
                  { value: 'username-asc', label: 'Pengguna A–Z' },
                  { value: 'username-desc', label: 'Pengguna Z–A' },
                  { value: 'uid-asc', label: 'UID terkecil' },
                  { value: 'uid-desc', label: 'UID terbesar' },
                  { value: 'home-asc', label: 'Home A–Z' },
                  { value: 'home-desc', label: 'Home Z–A' },
                  { value: 'shell-asc', label: 'Shell A–Z' },
                  { value: 'shell-desc', label: 'Shell Z–A' },
                ]}
              />
            </div>
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60">
                <tr>
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Nama pengguna" sortBy={linuxSort} ascendingValue="username-asc" descendingValue="username-desc" onSortChange={setLinuxSort} />
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="UID / GID" sortBy={linuxSort} ascendingValue="uid-asc" descendingValue="uid-desc" onSortChange={setLinuxSort} />
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Direktori home" sortBy={linuxSort} ascendingValue="home-asc" descendingValue="home-desc" onSortChange={setLinuxSort} />
                  <SortableTableHeader className="px-4 py-3 font-semibold" label="Shell" sortBy={linuxSort} ascendingValue="shell-asc" descendingValue="shell-desc" onSortChange={setLinuxSort} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredLinuxUsers.map((user) => (
                  <tr key={`${user.username}-${user.uid}`}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{user.username}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{user.uid} / {user.gid}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{user.home}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{user.shell}</td>
                  </tr>
                ))}
                {filteredLinuxUsers.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500"><span className="inline-flex items-center gap-2"><Server className="h-4 w-4" />{linuxQuery ? 'Tidak ada hasil yang cocok.' : 'Tidak ada akun sistem ditemukan.'}</span></td></tr>}
              </tbody>
            </table>
            </>
          )}
        </div>
      </section>
    </section>
  );
}
