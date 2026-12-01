import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, LoaderCircle, Plus, Trash2, X } from 'lucide-react';
import type { ManagedUser, UserRole } from '../types/backup';
import { TableControls } from './TableControls';
import { SortableTableHeader } from './SortableTableHeader';

interface UsersPageProps {
  sessionToken: string;
  currentUserId: string;
}

const ROLES: Array<{ value: UserRole; label: string }> = [
  { value: 'super_admin', label: 'Super Admin' },
  { value: 'admin', label: 'Admin' },
  { value: 'user', label: 'User' },
];

export function UsersPage({ sessionToken, currentUserId }: UsersPageProps) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('username-asc');

  const loadUsers = useCallback(async () => {
    const response = await fetch('/api/users', {
      headers: { Authorization: `Bearer ${sessionToken}` },
      cache: 'no-store',
    });
    const data = (await response.json()) as { users?: ManagedUser[]; error?: string };
    if (!response.ok || !data.users) throw new Error(data.error || 'Gagal memuat pengguna.');
    setUsers(data.users);
  }, [sessionToken]);
  const filteredUsers = useMemo(() => {
    const search = query.trim().toLowerCase();
    return users
      .filter((user) =>
        !search ||
        `${user.displayName} ${user.username} ${user.email || ''} ${user.role} ${user.status} ${user.accountSource}`.toLowerCase().includes(search)
      )
      .sort((left, right) => {
        const order = sortBy.startsWith('role-')
          ? left.role.localeCompare(right.role)
          : sortBy.startsWith('status-')
            ? left.status.localeCompare(right.status)
            : (left.username || '').localeCompare(right.username || '');
        return sortBy.endsWith('-desc') ? -order : order;
      });
  }, [users, query, sortBy]);

  useEffect(() => {
    let active = true;
    void loadUsers()
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Gagal memuat pengguna.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [loadUsers]);

  const updateUser = async (user: ManagedUser, changes: { role?: UserRole; status?: ManagedUser['status'] }) => {
    setBusyId(user.id);
    setError(null);
    try {
      const response = await fetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal memperbarui pengguna.');
      await loadUsers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal memperbarui pengguna.');
    } finally {
      setBusyId(null);
    }
  };

  const deleteUser = async (user: ManagedUser) => {
    if (!window.confirm(`Hapus pengguna ${user.username}?`)) return;
    setBusyId(user.id);
    setError(null);
    try {
      const response = await fetch(`/api/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || 'Gagal menghapus pengguna.');
      }
      await loadUsers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menghapus pengguna.');
    } finally {
      setBusyId(null);
    }
  };

  const createUser = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusyId('new-user');
    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, displayName, password, role }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Gagal membuat pengguna.');
      setUsername('');
      setDisplayName('');
      setPassword('');
      setFormOpen(false);
      await loadUsers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal membuat pengguna.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Pengguna</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Persetujuan pendaftaran dan hak akses.</p>
        </div>
        <button type="button" onClick={() => setFormOpen((open) => !open)} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          <Plus className="h-4 w-4" />Tambah pengguna
        </button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      {formOpen && (
        <form onSubmit={(event) => void createUser(event)} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900">
          <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Username" minLength={3} maxLength={32} required className="rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700" />
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Nama tampilan" minLength={2} maxLength={64} required className="rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700" />
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Kata sandi (min. 8 karakter)" minLength={8} maxLength={128} required className="rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700" />
          <div className="flex gap-2">
            <select value={role} onChange={(event) => setRole(event.target.value as UserRole)} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700">
              {ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <button disabled={busyId === 'new-user'} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Simpan</button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Memuat pengguna...</div>
        ) : (
          <>
          <div className="border-b border-slate-200 p-3 dark:border-slate-800">
            <TableControls
              query={query}
              onQueryChange={setQuery}
              sortBy={sortBy}
              onSortChange={setSortBy}
              placeholder="Cari nama, email, role, atau status..."
              sortOptions={[
                { value: 'username-asc', label: 'Username A–Z' },
                { value: 'username-desc', label: 'Username Z–A' },
                { value: 'role-asc', label: 'Role' },
                { value: 'role-desc', label: 'Role Z–A' },
                { value: 'status-asc', label: 'Status' },
                { value: 'status-desc', label: 'Status Z–A' },
              ]}
            />
          </div>
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60">
              <tr>
                <SortableTableHeader className="px-4 py-3 font-semibold" label="Akun" sortBy={sortBy} ascendingValue="username-asc" descendingValue="username-desc" onSortChange={setSortBy} />
                <th className="px-4 py-3 font-semibold">Metode</th>
                <SortableTableHeader className="px-4 py-3 font-semibold" label="Status" sortBy={sortBy} ascendingValue="status-asc" descendingValue="status-desc" onSortChange={setSortBy} />
                <SortableTableHeader className="px-4 py-3 font-semibold" label="Role" sortBy={sortBy} ascendingValue="role-asc" descendingValue="role-desc" onSortChange={setSortBy} />
                <th className="px-4 py-3 font-semibold">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.map((user) => (
                <tr key={user.id}>
                  <td className="px-4 py-3"><div className="font-medium text-slate-900 dark:text-white">{user.displayName}</div><div className="text-xs text-slate-500">{user.username}{user.googleAccount ? ` · ${user.googleAccount.email}` : ''}</div></td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{user.accountSource === 'google' ? 'Google' : user.accountSource === 'environment' ? 'Environment' : 'Lokal'}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-medium ${user.status === 'active' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : user.status === 'pending' ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{user.status === 'active' ? 'Aktif' : user.status === 'pending' ? 'Menunggu' : 'Ditolak'}</span></td>
                  <td className="px-4 py-3"><select aria-label={`Role ${user.username}`} disabled={user.accountSource === 'environment' || busyId === user.id} value={user.role} onChange={(event) => void updateUser(user, { role: event.target.value as UserRole })} className="rounded-lg border border-slate-200 bg-transparent px-2 py-1.5 text-xs dark:border-slate-700">{ROLES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      {user.status === 'pending' && <button type="button" disabled={busyId === user.id} onClick={() => void updateUser(user, { status: 'active' })} title="Setujui" className="rounded-md p-2 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"><Check className="h-4 w-4" /></button>}
                      {user.status === 'pending' && <button type="button" disabled={busyId === user.id} onClick={() => void updateUser(user, { status: 'rejected' })} title="Tolak" className="rounded-md p-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"><X className="h-4 w-4" /></button>}
                      {user.id !== currentUserId && user.accountSource !== 'environment' && <button type="button" disabled={busyId === user.id} onClick={() => void deleteUser(user)} title="Hapus" className="rounded-md p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredUsers.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">{query ? 'Tidak ada hasil yang cocok.' : 'Belum ada pengguna.'}</td></tr>}
            </tbody>
          </table>
          </>
        )}
      </div>
    </section>
  );
}
