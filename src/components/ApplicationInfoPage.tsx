import { useEffect, useState } from 'react';
import { FileText, Info, ShieldCheck } from 'lucide-react';
import type { ServerInfo } from '../types/backup';

type InfoTab = 'about' | 'privacy' | 'terms';

const TABS: Array<{ id: InfoTab; label: string; icon: typeof Info }> = [
  { id: 'about', label: 'Tentang', icon: Info },
  { id: 'privacy', label: 'Kebijakan Privasi', icon: ShieldCheck },
  { id: 'terms', label: 'Ketentuan Layanan', icon: FileText },
];

export function ApplicationInfoPage({ sessionToken }: { sessionToken: string }) {
  const [activeTab, setActiveTab] = useState<InfoTab>('about');
  const [application, setApplication] = useState<ServerInfo['application']>(null);
  const [applicationInfoError, setApplicationInfoError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadApplicationInfo = async () => {
      try {
        const response = await fetch('/api/server-info', {
          headers: { Authorization: `Bearer ${sessionToken}` },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as ServerInfo;
        if (active) {
          setApplication(data.application || null);
          setApplicationInfoError(null);
        }
      } catch (error) {
        if (active) {
          setApplication(null);
          setApplicationInfoError(
            error instanceof Error ? error.message : 'Gagal memuat informasi runtime.'
          );
        }
      }
    };
    void loadApplicationInfo();
    return () => {
      active = false;
    };
  }, [sessionToken]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <header className="border-b border-slate-200 px-5 py-5 dark:border-slate-800">
        <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
          <Info className="h-5 w-5 text-[#1d63ed]" /> Informasi Aplikasi
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Tentang CyberVault, kebijakan privasi, dan ketentuan layanan.
        </p>
        <nav aria-label="Informasi aplikasi" className="mt-4 flex flex-wrap gap-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                activeTab === id
                  ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </nav>
      </header>

      <div className="p-5">
        {activeTab === 'about' && (
          <div className="max-w-3xl">
            <h2 className="text-xl font-semibold text-slate-900 dark:text-white">CyberVault</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
              Panel self-hosted untuk mengelola backup website CyberPanel, memantau penyimpanan,
              dan meninjau aktivitas server dari satu tempat.
            </p>
            <dl className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Lingkungan</dt>
                <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">
                  {application
                    ? application.environment === 'production' ? 'Produksi' : 'Pengembangan'
                    : 'Tidak tersedia'}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Runtime</dt>
                <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">
                  {application?.runtime || 'Tidak tersedia'}
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Uptime aplikasi</dt>
                <dd className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">
                  {application ? `${Math.floor(application.uptime / 60)} menit` : 'Tidak tersedia'}
                </dd>
              </div>
            </dl>
            {applicationInfoError && (
              <p role="alert" className="mt-3 text-xs text-amber-700 dark:text-amber-300">
                Informasi runtime tidak tersedia: {applicationInfoError}
              </p>
            )}
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              CyberVault berjalan pada server yang dikelola operator Anda. Pastikan akses, kredensial,
              dan lokasi backup dikonfigurasi dengan aman.
            </p>
          </div>
        )}

        {activeTab === 'privacy' && (
          <div className="max-w-3xl space-y-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="font-semibold text-slate-900 dark:text-white">Kebijakan Privasi</h2>
            <p>
              CyberVault bersifat self-hosted. Data operasional disimpan pada server yang dikelola
              operator, dan aksesnya harus dibatasi oleh operator tersebut.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li>
                Konfigurasi, akun admin (hash password), jadwal, dan metadata backup disimpan di{' '}
                <code>data/cybervault-db.json</code>.
              </li>
              <li>
                Log backup, riwayat audit penyimpanan, dan aktivitas aplikasi disimpan terpisah di folder{' '}
                <code>data/</code>.
              </li>
              <li>Arsip dapat berisi file website, database, email, atau SSL/DNS sesuai pilihan backup dan disimpan di server atau tujuan cloud yang dikonfigurasi.</li>
              <li>Log aktivitas mencatat endpoint dan status permintaan tanpa menyimpan isi request, password, atau token.</li>
              <li>Data Google Drive dapat diproses oleh Google sesuai konfigurasi integrasi dan kebijakan Google yang berlaku.</li>
            </ul>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Operator bertanggung jawab atas retensi, akses server, penghapusan data, dan pemberitahuan privasi yang sesuai dengan penggunaan masing-masing.
            </p>
          </div>
        )}

        {activeTab === 'terms' && (
          <div className="max-w-3xl space-y-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
            <h2 className="font-semibold text-slate-900 dark:text-white">Ketentuan Layanan</h2>
            <ul className="list-disc space-y-2 pl-5">
              <li>Gunakan CyberVault hanya pada server, website, database, dan akun penyimpanan yang Anda miliki atau berwenang kelola.</li>
              <li>Operator bertanggung jawab menjaga kredensial, membatasi akses admin, dan menguji pemulihan backup secara berkala.</li>
              <li>Pemeriksaan penyimpanan bersifat baca-saja; operasi backup, upload, penghapusan file, dan retensi mengikuti konfigurasi yang dipilih.</li>
              <li>Pastikan tujuan backup memiliki ruang yang cukup dan memenuhi kebutuhan keamanan serta retensi Anda.</li>
              <li>CyberVault disediakan sebagai alat operasional tanpa jaminan ketersediaan atau pemulihan tertentu; operator tetap perlu memantau proses dan log.</li>
            </ul>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Teks ini adalah ringkasan bawaan aplikasi, bukan nasihat hukum. Sesuaikan dengan kebijakan organisasi dan ketentuan yang berlaku sebelum penggunaan publik.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
