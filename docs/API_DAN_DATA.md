# API dan Data CyberVault

Dokumen ini menjelaskan fungsi aplikasi, endpoint backend, data yang diperlukan untuk menjalankan fitur, dan data yang disimpan.

## Gambaran Aplikasi

CyberVault adalah panel web untuk mengatur dan menjalankan backup server CyberPanel. Frontend React berkomunikasi dengan backend Express melalui `/api`. Backend mengelola autentikasi, konfigurasi, jadwal backup, status/log eksekusi, deteksi website CyberPanel, koneksi rclone, dan pembuatan arsip backup. Arsip dapat disimpan di server atau dikirim ke Google Drive melalui OAuth/rclone.

## API

### Route halaman

Setiap halaman punya URL sendiri, sehingga halaman aktif tetap terbuka setelah reload:

| Halaman | URL |
|---|---|
| Dashboard monitoring | `/dashboard` |
| Backup | `/backup` |
| Sinkronisasi target CyberPanel | `/targets` |
| Penyimpanan website dan audit server | `/storage` |
| Riwayat | `/history` |
| Jadwal | `/schedule` |
| Google Drive | `/drive` |
| Pengaturan | `/settings` |

Endpoint yang menerima body JSON mengharapkan `Content-Type: application/json`. Respons endpoint berupa JSON kecuali `DELETE /api/backup/logs` (status `204` tanpa body) dan `POST /api/backup/run`, yang mengirimkan Server-Sent Events (SSE) setelah eksekusi dimulai. Endpoint terproteksi memerlukan header:

```http
Authorization: Bearer <session-token>
```

| Method dan path | Akses | Fungsi dan data utama |
|---|---|---|
| `GET /api/health` | Publik | Health check dan status kemampuan host (CyberPanel/rclone); tidak memerlukan body. |
| `GET /api/auth/status` | Publik | Status setup admin, konfigurasi OAuth yang aman untuk frontend, dan kemampuan host. Tidak mengembalikan password atau secret. |
| `POST /api/auth/bootstrap` | Publik, hanya sekali | Membuat admin lokal pertama. Body: `username`, `password`. Ditolak jika admin sudah dikonfigurasi. |
| `POST /api/auth/login` | Publik | Login admin lokal. Body: `username`, `password`. |
| `POST /api/auth/google` | Publik | Memverifikasi token Google dan membuat sesi. Body: `accessToken`; email dapat dibatasi dengan `ALLOWED_GOOGLE_EMAILS`. |
| `GET /api/auth/me` | Terproteksi | Memvalidasi sesi aktif dan mengembalikan identitas pengguna. |
| `GET /api/server-info` | Terproteksi | Informasi aplikasi/runtime dan host: hostname, CPU, core, memori, uptime, disk, dan alamat jaringan. |
| `GET /api/storage-usage` | Terproteksi | Memindai path website yang dikonfigurasi (Laravel, CodeIgniter, Moodle, dan PHP umum), cache framework, database MySQL/PostgreSQL dari `.env` atau config literal, email CyberPanel, serta cache/log sistem Ubuntu dan OpenLiteSpeed. Maksimal 25.000 entri per path; audit hanya memberi rekomendasi dan tidak mengubah file/layanan. |
| `GET /api/state` | Terproteksi | Membaca konfigurasi backup, jadwal, riwayat run tanpa log, dan status kemampuan host. |
| `GET /api/backup/status` | Terproteksi | Membaca run terbaru beserta status/progres dan daftar riwayat tanpa log. Respons tidak di-cache. |
| `DELETE /api/backup/logs` | Terproteksi | Menghapus log run terbaru; mengembalikan `409` jika backup masih berjalan. |
| `PUT /api/config` | Terproteksi | Menyimpan konfigurasi server, domain/path, cakupan backup, folder Drive, kompresi, dan retensi. |
| `PUT /api/schedule` | Terproteksi | Menyimpan status dan aturan jadwal, zona waktu, retensi, serta alamat notifikasi. |
| `POST /api/cyberpanel/websites` | Terproteksi | Mendeteksi website dan document root pada host CyberPanel lokal. Tidak memerlukan body. |
| `POST /api/cyberpanel/probe` | Terproteksi | Menguji endpoint CyberPanel. Body: `cyberpanelUrl`. URL localhost dan jaringan privat ditolak. |
| `GET /api/rclone/files?folder=<nama>` | Terproteksi | Mendaftar file dalam folder remote rclone yang dikonfigurasi di server. |
| `DELETE /api/rclone/files` | Terproteksi | Menghapus file dari remote rclone. Body: `fileName`, opsional `folderName`. |
| `POST /api/backup/run` | Terproteksi | Memulai backup dan mengirim event SSE `progress`, `log`, `complete`, atau `error`. Menerima parameter konfigurasi backup opsional dan header `X-Drive-Token` opsional untuk unggah OAuth ke Google Drive. Run lain yang masih berlangsung menghasilkan `409`. |

Untuk permintaan konfigurasi dan jadwal, backend memvalidasi nilai serta menggunakan konfigurasi tersimpan untuk field yang tidak dikirim. Cakupan field tersimpan dirangkum pada bagian [Data yang Disimpan](#data-yang-disimpan).

### Susunan route

Route API dipisahkan menurut tanggung jawab di `src/server-routes/`; `server.ts` memasang router serta menjalankan bootstrap dan scheduler.

| Modul | Tanggung jawab |
|---|---|
| `auth.ts` | Status autentikasi, bootstrap admin, login lokal/Google, dan pemeriksaan sesi. |
| `system.ts` | Health check, informasi host, dan state aplikasi. |
| `storage-usage.ts` | Pemindaian penyimpanan website/cache/database/email serta rekomendasi audit baca-saja. |
| `config.ts` | Konfigurasi server dan jadwal backup. |
| `integrations.ts` | Deteksi/probe CyberPanel dan manajemen file rclone. |
| `backup.ts` | Status backup, log, dan eksekusi backup SSE. |
| `route-types.ts` | Tipe sesi, request terautentikasi, dan payload backup yang digunakan antar-router. |

## Data yang Dibutuhkan

- **Admin lokal:** username dan password admin pertama, atau `ADMIN_USERNAME` dan `ADMIN_PASSWORD` melalui environment. Password yang tersimpan di file database berupa hash scrypt dengan salt, bukan teks biasa.
- **Google Drive via OAuth:** Google OAuth Client ID pada `VITE_GOOGLE_CLIENT_ID`; URL aplikasi produksi harus didaftarkan pada konfigurasi OAuth Google. Bila perlu membatasi operator, isi `ALLOWED_GOOGLE_EMAILS` dengan daftar email dipisahkan koma.
- **Google Drive via rclone:** rclone terpasang dan remote telah dikonfigurasi pada akun sistem yang menjalankan backend. `RCLONE_REMOTE` menentukan nama remote (default `gdrive`).
- **Target backup:** nama server, domain yang dipilih, path website bila perlu, pilihan file/database/email/SSL-DNS, format arsip, dan tujuan penyimpanan. Untuk backup lokal CyberPanel, jalankan aplikasi pada host yang memiliki CyberPanel/berkas website serta utilitas yang diperlukan.
- **Sesi server:** tetapkan `SESSION_SECRET` acak yang tetap agar sesi tetap dapat diverifikasi setelah backend restart. Tanpa nilai tetap, sesi menggunakan secret sementara dan akan tidak berlaku saat server restart.
- **Jadwal:** frekuensi, jam, zona waktu, dan retensi. Jadwal nonaktif secara default; aktifkan setelah target dan penyimpanan backup siap.

File `.env.example` mencantumkan variabel environment yang tersedia. Jangan masukkan `.env` atau kredensial ke Git.

## Data yang Disimpan

### Persisten pada server

Backend menyimpan state JSON relatif terhadap direktori kerja:

- `data/cybervault-db.json` berisi:
  - `adminCredential`: username admin, hash password, dan waktu pembuatan.
  - `config`: nama server, URL/user CyberPanel, mode backup, daftar domain dan path, pilihan cakupan, folder dan ID Google Drive, format kompresi, retensi, dan waktu perubahan.
  - `schedule`: status aktif, frekuensi, waktu, hari, zona waktu, aturan auto-prune, jumlah retensi, email notifikasi, waktu pemicu terakhir, dan waktu perubahan.
  - `runs`: hingga 100 catatan backup tanpa isi log. Setiap run menyimpan pemicu, status/progres, ringkasan target, nama/ukuran arsip, ID file Drive bila ada, durasi, waktu, dan tahap.
- `data/backup-logs.json`: log dipisahkan dari database utama dan disimpan berdasarkan ID run, maksimal 500 entri per run.

Saat membaca data lama, log yang sebelumnya tersimpan pada `runs[].logs` dipindahkan ke `data/backup-logs.json`.

Arsip snapshot lokal disimpan di `data/backups/`. Penghapusan log dari API tidak menghapus arsip backup. Retensi backup dan penghapusan arsip dilakukan terpisah sesuai jalur penyimpanan yang digunakan.

Field penting pada `config`:

| Field | Isi |
|---|---|
| `serverName`, `cyberpanelUrl`, `cyberpanelUsername` | Identitas server dan endpoint/user CyberPanel. |
| `backupMode`, `domains`, `domainPaths` | Mode backup, domain target, dan path website yang akan dicadangkan. |
| `includeFiles`, `includeDatabases`, `includeEmails`, `includeSslDns`, `excludeHeavyDeps` | Pilihan cakupan isi arsip dan pengecualian dependensi besar. |
| `driveFolderName`, `driveFolderId` | Folder tujuan Google Drive/rclone. |
| `compressionFormat`, `retentionCount` | Format arsip dan jumlah retensi yang dikonfigurasi. |
| `updatedAt` | Waktu terakhir konfigurasi diperbarui. |

Field penting pada `schedule`:

| Field | Isi |
|---|---|
| `enabled`, `frequency`, `timeOfDay` | Status jadwal, frekuensi, dan jam eksekusi. |
| `dayOfWeek`, `dayOfMonth`, `timezone` | Hari dan zona waktu untuk frekuensi terkait. |
| `autoPruneDrive`, `maxRetentionFiles` | Aturan penghapusan backup lama di Drive dan batas jumlah file. |
| `notifyEmail`, `lastTriggeredAt`, `updatedAt` | Email notifikasi, waktu pemicu terakhir, dan waktu perubahan jadwal. |

### Data yang tidak disimpan sebagai kredensial aplikasi

- Password admin tidak disimpan dalam teks biasa.
- Token OAuth Google yang dipakai frontend berada di memori browser; token Drive untuk satu permintaan upload diteruskan melalui header `X-Drive-Token` dan tidak ditulis ke database CyberVault.
- Session token disimpan di `sessionStorage` tab browser. Backend tidak menyimpan daftar token sesi; validasi dilakukan dengan signature dan masa berlaku.
- Preferensi tema dan penanda bahwa wizard setup telah diselesaikan disimpan di `localStorage` browser, bukan di database server.
- Token/berkas konfigurasi autentikasi rclone dikelola oleh instalasi rclone pada host, bukan di database CyberVault.
- Hasil ukuran website/cache/database/email serta rekomendasi audit server dihitung saat diminta dan tidak disimpan.

Database lokal, arsip backup, dan alamat email operator merupakan data operasional. Atur hak akses dan backup file tersebut sesuai kebijakan server Anda.
