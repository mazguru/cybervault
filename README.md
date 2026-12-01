# CyberVault — Panel Konfigurasi Backup CyberPanel Mandiri

CyberVault adalah aplikasi web full-stack **100% mandiri di VPS CyberPanel** (React + Vite + Express + Penyimpanan Permanen Server + Google Drive API / `rclone`) untuk mengelola backup server **CyberPanel** secara terpusat tanpa ketergantungan Firebase.

## Fitur Utama

1. **Dua Opsi Login Terproteksi**:
   - **Login Lokal (Username & Password)**: Di-hash dengan `scrypt` + *salt* di server (`data/cybervault-db.json`) atau dikonfigurasi melalui `ADMIN_USERNAME` & `ADMIN_PASSWORD` di `.env`. Jika belum diatur, form *Setup Admin Pertama* akan muncul otomatis dan langsung terkunci begitu kredensial dibuat.
   - **Login dengan Google Drive**: Autentikasi melalui Google OAuth yang diverifikasi oleh backend sekaligus langsung memberikan akses ke **Google Drive API**. Operator yang masuk via Login Lokal juga dapat menghubungkan Google Drive kapan saja dari sidebar atau wizard.
   - Sesi CyberVault disimpan di `sessionStorage` tab browser dan diverifikasi kembali saat reload. Sesi berakhir setelah 12 jam, saat logout, atau saat tab ditutup; tanpa `SESSION_SECRET` yang tetap, restart server juga membatalkan sesi. Token Google Drive hanya berada di memori dan perlu dihubungkan kembali setelah reload.
2. **Setup Awal Interaktif**: Panduan 4 langkah otomatis saat pertama kali masuk untuk menyinkronkan daftar website CyberPanel, menghubungkan Google Drive (`OAuth` atau `rclone`), meninjau jadwal otomatis 24/7, dan memeriksa kesiapan pemasangan di VPS.
3. **Daftar Website yang Di-Backup**: Menampilkan daftar website CyberPanel beserta pilihan website yang disertakan, serta tombol **Sinkronkan CyberPanel** (`cyberpanel listWebsitesJson` / `/usr/local/lsws/conf/vhosts`) otomatis saat dijalankan di server CyberPanel.
4. **Tombol "Backup Sekarang" Real-Time**: Menampilkan tahap dan domain yang sedang diproses serta log mulai dari eksekusi `cyberpanel createBackup`, pengemasan `.tar.gz`, hingga pengunggahan ke Google Drive (`OAuth` maupun `rclone`) atau penyimpanan snapshot lokal (`data/backups/`). Status, progres, dan hingga 500 baris log per backup tersimpan di server dan diperbarui setiap 2 detik, termasuk setelah reload. Riwayat mencakup hingga 100 backup; restart server menandai backup yang belum selesai sebagai terputus. Persentase adalah perkiraan tahapan, bukan progres ukuran data atau jaminan seluruh arsip berhasil.
5. **Pengaturan Jadwal Otomatis Permanen 24/7**: Konfigurasi frekuensi (*Harian*, *Mingguan*, *Bulanan*, *Per 6 Jam*, *Per 12 Jam*), jam eksekusi, zona waktu (`WIB`/`WITA`/`WIT`/`UTC`), serta kebijakan retensi (*auto-prune*) yang tersimpan permanen di `data/cybervault-db.json` dan dijalankan langsung oleh scheduler backend 24/7 meskipun browser ditutup.
6. **Manajemen File Google Drive**: Melihat kuota penyimpanan, daftar arsip backup lengkap dengan ukuran file dan waktu upload, tombol unduh, serta tombol hapus (tunggal/massal) dengan dialog konfirmasi—mendukung mode **Google Drive OAuth** maupun **rclone VPS**.
7. **Informasi Server**: Dashboard menampilkan model server jika tersedia, CPU dan core logis, RAM, kapasitas filesystem lokasi snapshot CyberVault, uptime, serta alamat IPv4/IPv6 interface non-loopback. Informasi berasal dari host tempat CyberVault berjalan dan diperbarui setiap 60 detik.

## Panduan Pengembangan & Pemasangan

- **Dokumentasi API dan data**: [`docs/API_DAN_DATA.md`](docs/API_DAN_DATA.md)
- **Pengembangan Lokal di Laragon (Windows)**: [`docs/PANDUAN_LARAGON.md`](docs/PANDUAN_LARAGON.md)
- **Pemasangan di VPS CyberPanel**: [`docs/PANDUAN_CYBERPANEL.md`](docs/PANDUAN_CYBERPANEL.md)

## Menjalankan Secara Lokal (Development)

```bash
npm install
npm run dev
```

Aplikasi berjalan pada port `3000` (`http://localhost:3000`).

## Build & Deploy ke GitHub untuk CyberPanel (Tanpa `npm install` di VPS)

Dari terminal Laragon / Git Bash:

```bash
bash deploy.sh "pesan commit"
```

Pada repositori Git baru yang belum memiliki commit, pastikan branch source (mis. `main`) dan remote `origin` sudah dibuat. Skrip akan membuat commit source pertama dari perubahan yang ada sebelum melakukan push. Jika Git belum memiliki identitas commit, atur `git config user.name` dan `git config user.email` terlebih dahulu.

Script `deploy.sh` mem-build frontend (`dist/`) dan bundle server mandiri (`dist/server.cjs`), lalu mem-push hasilnya ke branch `production` di GitHub. Di VPS CyberPanel, Anda cukup melakukan:

```bash
git clone -b production <URL_REPO_GITHUB_ANDA> app
cd app
NODE_ENV=production node dist/server.cjs
```

Rilis baru mempertahankan riwayat branch `production`, sehingga update berikutnya dapat menggunakan `git pull --ff-only origin production`. Jika clone VPS masih memiliki riwayat yang ditulis ulang oleh versi lama skrip, ikuti langkah pemulihan pada [panduan CyberPanel](docs/PANDUAN_CYBERPANEL.md).
