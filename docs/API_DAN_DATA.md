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
| Informasi Aplikasi | `/about` |
| Log Aplikasi | `/application-logs` |
| Profil | `/profile` |
| Pengguna (Super Admin) | `/users` |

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
| `POST /api/auth/google` | Publik | Memverifikasi token identitas Google. Pengguna baru disimpan sebagai `pending` dan mendapat HTTP `202`; akun aktif mendapat sesi. Body: `accessToken`; email dapat dibatasi dengan `ALLOWED_GOOGLE_EMAILS`. |
| `GET /api/auth/me` | Terproteksi | Memvalidasi sesi aktif dan mengembalikan identitas pengguna. |
| `GET /api/profile` | Semua role aktif | Membaca profil dan status tautan Google. |
| `PATCH /api/profile` | Semua role aktif | Mengubah nama tampilan. Body: `displayName`. |
| `PATCH /api/profile/password` | Semua role aktif | Mengubah kata sandi lokal. Body: `currentPassword`, `newPassword`; akun Google-only dapat membuat kata sandi lokal tanpa kata sandi lama. |
| `PUT /api/profile/google` | Semua role aktif | Menautkan akun Google terverifikasi. Body: `accessToken`; token tidak disimpan. Identitas yang sama tidak dapat ditautkan ke beberapa pengguna. |
| `DELETE /api/profile/google` | Semua role aktif | Memutuskan tautan jika akun juga memiliki kata sandi lokal. |
| `GET /api/users` | Super Admin | Mendaftar pengguna termasuk permintaan Google yang menunggu persetujuan. |
| `POST /api/users` | Super Admin | Membuat pengguna lokal aktif. Body: `username`, `displayName`, `password`, dan `role`. |
| `PATCH /api/users/:id` | Super Admin | Menyetujui/menolak akun pending atau mengubah role. Body: `status` dan/atau `role`. Super Admin aktif terakhir dilindungi. |
| `DELETE /api/users/:id` | Super Admin | Menghapus pengguna; akun environment, akun sendiri, dan Super Admin aktif terakhir dilindungi. |
| `GET /api/server-info` | Terproteksi | Informasi aplikasi/runtime dan host: hostname, CPU, core, memori, uptime, disk, dan alamat jaringan. |
| `GET /api/server-users` | Super Admin | Membaca akun sistem lokal dari `/etc/passwd` pada host Linux; tidak mengembalikan hash kata sandi. |
| `GET /api/application-logs` | Super Admin/Admin | Mengembalikan maksimal 1.000 aktivitas aplikasi terbaru. Log memuat startup serta metode, path, status HTTP, waktu, dan level; body request tidak dicatat. |
| `GET /api/storage-usage` | Terproteksi | Mengembalikan hasil pemeriksaan terakhir dan riwayat yang tersimpan. |
| `POST /api/storage-usage/scan` | Super Admin/Admin | Memindai path proyek website, seluruh folder domain `/home/<domain>` (termasuk subfolder yang dapat dibaca seperti public_html/mail/logs), database MySQL/PostgreSQL, email, serta cache/log sistem Ubuntu dan OpenLiteSpeed. Setiap pemindaian filesystem dibatasi 25.000 entri dan menandai hasil parsial; hasil disimpan dan audit tidak mengubah file/layanan. Folder home Linux pemilik aplikasi (mis. `/home/operator/app`) bukan folder domain dan tidak otomatis dimasukkan. |
| `GET /api/state` | Terproteksi | Membaca konfigurasi backup, jadwal, riwayat run tanpa log, dan status kemampuan host. Data konfigurasi sensitif disamarkan untuk role User. |
| `GET /api/backup/status` | Terproteksi | Membaca status/progres serta daftar riwayat. Role User tidak menerima log run. Respons tidak di-cache. |
| `DELETE /api/backup/logs` | Super Admin/Admin | Menghapus log run terbaru; mengembalikan `409` jika backup masih berjalan. |
| `PUT /api/config` | Super Admin/Admin | Menyimpan konfigurasi server, domain/path, cakupan backup, folder Drive, kompresi, dan retensi. |
| `PUT /api/schedule` | Super Admin/Admin | Menyimpan status dan aturan jadwal, zona waktu, retensi, serta alamat notifikasi. |
| `POST /api/cyberpanel/websites` | Super Admin/Admin | Sinkronisasi website CyberPanel lokal termasuk nama pemilik akun dan email admin yang tersedia. Menu Pengguna Server mengelompokkan pemilik dari website; ini bukan daftar seluruh akun CyberPanel yang tidak memiliki website. Tidak memerlukan body. |
| `POST /api/cyberpanel/probe` | Super Admin/Admin | Menguji endpoint CyberPanel. Body: `cyberpanelUrl`. URL localhost dan jaringan privat ditolak. |
| `GET /api/rclone/files?folder=<nama>` | Super Admin/Admin | Mendaftar file dalam folder remote rclone yang dikonfigurasi di server. |
| `DELETE /api/rclone/files` | Super Admin/Admin | Menghapus file dari remote rclone. Body: `fileName`, opsional `folderName`. |
| `POST /api/rclone/restore/stage` | Super Admin/Admin | Menyalin arsip native `backup-<domain>-*.tar.gz` dari rclone ke `/home/backup` tanpa menimpa arsip yang ada. Body: `fileName`, `domain`, opsional `folderName`; arsip harus cocok persis dengan domain yang dipilih. Lanjutkan pemulihan melalui CyberPanel → Backups → Restore Backup; endpoint ini tidak mengekstrak atau menimpa website/database. |
| `POST /api/backup/run` | Super Admin/Admin | Memulai backup dan mengirim event SSE `progress`, `log`, `complete`, atau `error`. Menerima parameter konfigurasi backup opsional dan header `X-Drive-Token` opsional untuk unggah OAuth ke Google Drive. Run lain yang masih berlangsung menghasilkan `409`. |

Semua endpoint terproteksi memvalidasi ulang status dan role akun dari database pada setiap request. **User** hanya dapat membaca halaman yang diizinkan, melihat riwayat dan hasil audit, serta mengubah profilnya sendiri. **Admin** dapat mengoperasikan konfigurasi, backup, jadwal, audit, dan log, tetapi tidak mengelola pengguna. **Super Admin** memiliki akses penuh termasuk persetujuan pendaftaran dan pengelolaan role.

Untuk permintaan konfigurasi dan jadwal, backend memvalidasi nilai serta menggunakan konfigurasi tersimpan untuk field yang tidak dikirim. Cakupan field tersimpan dirangkum pada bagian [Data yang Disimpan](#data-yang-disimpan).

### Susunan route

Route API dipisahkan menurut tanggung jawab di `src/server-routes/`; `server.ts` memasang router serta menjalankan bootstrap dan scheduler.

| Modul | Tanggung jawab |
|---|---|
| `auth.ts` | Status autentikasi, bootstrap admin, login lokal/Google, dan pemeriksaan sesi. |
| `profile.ts` | Profil pengguna dan tautan akun Google. |
| `users.ts` | Pembuatan, persetujuan, perubahan role, dan penghapusan pengguna oleh Super Admin. |
| `system.ts` | Health check, informasi host, dan state aplikasi. |
| `application-logs.ts` | Membaca log aktivitas aplikasi yang tersimpan di server. |
| `storage-usage.ts` | Pemindaian penyimpanan website/cache/database/email serta rekomendasi audit baca-saja. |
| `config.ts` | Konfigurasi server dan jadwal backup. |
| `integrations.ts` | Deteksi/probe CyberPanel dan manajemen file rclone. |
| `backup.ts` | Status backup, log, dan eksekusi backup SSE. |
| `route-types.ts` | Tipe sesi, request terautentikasi, dan payload backup yang digunakan antar-router. |

## Data yang Dibutuhkan

- **Admin lokal:** username dan password admin pertama, atau `ADMIN_USERNAME` dan `ADMIN_PASSWORD` melalui environment. Password yang tersimpan di file database berupa hash scrypt dengan salt, bukan teks biasa.
- **Google login/profil/Drive:** Web OAuth Client ID pada `VITE_GOOGLE_CLIENT_ID`, scope login `openid email profile`, dan JavaScript origin aplikasi yang didaftarkan. Pendaftar baru wajib memakai Google dan menunggu persetujuan Super Admin. Langkah konfigurasi rinci ada di [Panduan OAuth Google](./PANDUAN_OAUTH_GOOGLE.md). Bila perlu membatasi email Google, isi `ALLOWED_GOOGLE_EMAILS` dengan daftar email dipisahkan koma.
- **Google Drive via rclone:** rclone terpasang dan remote telah dikonfigurasi pada akun sistem yang menjalankan backend. `RCLONE_REMOTE` menentukan nama remote (default `gdrive`).
- **Target backup:** nama server, domain yang dipilih, path website bila perlu, pilihan file/database/email/SSL-DNS, format arsip, dan tujuan penyimpanan. Untuk backup lokal CyberPanel, jalankan aplikasi pada host yang memiliki CyberPanel/berkas website serta utilitas yang diperlukan.
- **Sesi server:** tetapkan `SESSION_SECRET` acak yang tetap agar sesi tetap dapat diverifikasi setelah backend restart. Tanpa nilai tetap, sesi menggunakan secret sementara dan akan tidak berlaku saat server restart.
- **Proteksi login:** kegagalan login dibatasi per IP dan per username/IP dalam jendela 15 menit; percobaan berlebih menerima HTTP `429` dan `Retry-After`. Pembatasan disimpan dalam memori proses dan kembali kosong setelah restart. Jika berjalan di balik reverse proxy, set `TRUST_PROXY` hanya ke alamat/range proxy yang benar dan batasi akses langsung ke port backend agar header IP tidak dapat dipalsukan.
- **Jadwal:** frekuensi, jam, zona waktu, dan retensi. Jadwal nonaktif secara default; aktifkan setelah target dan penyimpanan backup siap.

File `.env.example` mencantumkan variabel environment yang tersedia. Jangan masukkan `.env` atau kredensial ke Git.

## Data yang Disimpan

### Persisten pada server

Backend menyimpan state JSON relatif terhadap direktori kerja:

- `data/cybervault-db.json` berisi:
  - `users`: akun lokal, environment, dan Google; menyimpan username, nama tampilan, email, hash kata sandi lokal (jika ada), role, status approval, sumber akun, waktu pembuatan, serta Google subject/email/waktu tautan (jika tertaut). Token Google tidak disimpan.
  - `config`: nama server, URL/user CyberPanel, mode backup, daftar domain dan path, pilihan cakupan, folder dan ID Google Drive, format kompresi, retensi, dan waktu perubahan.
  - `schedule`: status aktif, frekuensi, waktu, hari, zona waktu, aturan auto-prune, jumlah retensi, email notifikasi, waktu pemicu terakhir, dan waktu perubahan.
  - `runs`: hingga 100 catatan backup tanpa isi log. Setiap run menyimpan pemicu, status/progres, ringkasan target, nama/ukuran arsip, ID file Drive bila ada, durasi, waktu, dan tahap.
- `data/backup-logs.json`: log dipisahkan dari database utama dan disimpan berdasarkan ID run, maksimal 500 entri per run.
- `data/storage-usage-history.json`: hasil pemeriksaan penyimpanan lengkap, termasuk waktu, ukuran folder domain, root website, cache, database, email, cache/log server, status parsial, dan rekomendasi; maksimal 20 pemeriksaan terbaru.
- `data/application-logs.json`: log startup dan aktivitas API (metode, path, status HTTP, waktu, dan level), maksimal 1.000 entri. Body request, password, dan token tidak dicatat.
- CyberVault menggunakan favicon SVG dan mengirim instruksi `noindex` untuk mencegah halaman aplikasi masuk hasil pencarian. `robots.txt` tetap mengizinkan crawler membaca halaman agar instruksi `noindex` dapat diketahui.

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
- Access token Google hanya dipakai sementara di browser/server verification; token Drive untuk satu permintaan upload diteruskan melalui header `X-Drive-Token` dan tidak ditulis ke database CyberVault. Google subject, email terverifikasi, dan waktu tautan tetap disimpan sebagai metadata akun.
- Session token disimpan di `sessionStorage` tab browser. Backend tidak menyimpan daftar token sesi; validasi dilakukan dengan signature dan masa berlaku.
- Preferensi tema dan penanda bahwa wizard setup telah diselesaikan disimpan di `localStorage` browser, bukan di database server.
- Token/berkas konfigurasi autentikasi rclone dikelola oleh instalasi rclone pada host, bukan di database CyberVault.
- Laporan audit lengkap disimpan pada `data/storage-usage-history.json`; pemindaian baru hanya dapat dimulai Super Admin/Admin. Role User dapat membaca riwayat yang sudah tersimpan.

Database lokal, arsip backup, dan alamat email operator merupakan data operasional. Atur hak akses dan backup file tersebut sesuai kebijakan server Anda.
