# Panduan Pemasangan & Konfigurasi CyberVault di Website CyberPanel (`nurerna.my.id`)

Panduan ini menjelaskan langkah demi langkah untuk memasang aplikasi **CyberVault** (Mode **100% Mandiri di VPS**, tanpa Firebase) pada server **CyberPanel (OpenLiteSpeed)** untuk domain **`nurerna.my.id`** (disarankan menggunakan subdomain seperti `backup.nurerna.my.id`) dengan dua metode login: **Login Lokal** dan **Login Google Drive**.

---

## Arsitektur Mandiri di VPS CyberPanel

1. **Penyimpanan Permanen Lokal (`data/cybervault-db.json`)**:
   - Konfigurasi server, daftar website CyberPanel, jadwal otomatis, riwayat backup, dan hash password admin lokal disimpan permanen langsung di disk VPS Anda dengan permission file `0600`.
2. **Scheduler Otomatis 24/7 di Backend**:
   - Proses Node.js (`server.ts`) menjalankan loop penjadwalan otomatis secara terus-menerus di server, sehingga jadwal harian/mingguan/bulanan tetap berjalan meskipun browser admin sedang ditutup.
   - Dashboard memulihkan status, progres dan hingga 500 baris log setiap backup dari server setelah reload, lalu memperbaruinya setiap 2 detik. Maksimal 100 riwayat disimpan. Restart server menghentikan proses aplikasi dan menandai backup yang belum selesai sebagai terputus; periksa arsip sebelum mengulangi.
3. **Dua Opsi Login + Koneksi Google Drive**:
   - **Opsi 1 — Login Lokal**: Username & password administrator lokal (diatur saat *Setup Admin Pertama* di UI atau melalui `.env`).
   - **Login Google**: Google OAuth memverifikasi identitas; pendaftar baru menunggu persetujuan Super Admin. Akses Drive diotorisasi secara terpisah.
   - **Sinkronisasi `rclone` VPS (Direkomendasikan untuk File Besar & Cron Malam)**: Memungkinkan backup terjadwal 24/7 dan tampilan daftar file Google Drive berjalan langsung dari server VPS.

---

## Prasyarat Server

- VPS Linux dengan **CyberPanel** & **OpenLiteSpeed** aktif (`nurerna.my.id`).
- **Node.js v22 LTS** atau lebih baru (`node -v`).
- **systemd** (bawaan Linux) atau **PM2** (`npm install -g pm2`).
- Subdomain yang diarahkan ke IP server CyberPanel, misalnya `backup.nurerna.my.id` (agar website utama `nurerna.my.id` tidak terganggu).

---

## Langkah 1: Buat Website / Subdomain di CyberPanel

1. Masuk ke panel admin CyberPanel (`https://nurerna.my.id:8090`).
2. Buka menu **Websites** &rarr; **Create Website**.
3. Isi rincian berikut:
   - **Domain Name**: `backup.nurerna.my.id` *(atau domain tujuan Anda)*
   - **Email**: `datacenter2@nurerna.my.id`
   - **PHP**: Pilih versi apa saja (mis. PHP 8.2 — hanya untuk kerangka vHost)
   - Centang **SSL** agar sertifikat Let's Encrypt otomatis terpasang.
4. Klik **Create Website**.

---

## Langkah 2: Clone Branch `production` (Sudah Ter-build, Tanpa `npm install`)

Masuk ke server melalui SSH, lalu masuk ke direktori website yang baru dibuat:

```bash
cd /home/backup.nurerna.my.id
```

### Cara Cepat (Direkomendasikan — Dari Branch `production` hasil `deploy.sh`)

Jika Anda sudah menjalankan `./deploy.sh` dari Laragon/komputer lokal, branch **`production`** di GitHub sudah berisi folder `dist/` dan bundle server `dist/server.cjs` yang **siap dijalankan langsung tanpa `npm install` maupun `npm run build` di server**:

```bash
git clone -b production <URL_REPO_GITHUB_ANDA> app
cd app
```

*(Untuk update berikutnya setelah push dari Laragon, gunakan `git pull --ff-only origin production` dan restart service tanpa install ulang. Jika riwayat berbeda, ikuti bagian pemulihan di bawah.)*

### Menghubungkan Repository GitHub dari VPS dengan SSH

Jika repository sudah di-clone menggunakan HTTPS, ubah remote `origin` ke SSH agar update berikutnya menggunakan kunci SSH:

1. Masuk ke VPS sebagai **user Linux yang sama** dengan user yang akan menjalankan `git pull`. Periksa kunci SSH yang tersedia:

   ```bash
   ls -la ~/.ssh
   ```

   Jika belum memiliki kunci Ed25519, buat kunci baru. Jangan menimpa kunci yang sudah digunakan untuk keperluan lain:

   ```bash
   ssh-keygen -t ed25519 -C "cybervault-vps"
   ```

   Tekan Enter untuk lokasi default. Passphrase boleh diisi untuk keamanan tambahan; jika update dijalankan secara manual, passphrase akan diminta saat kunci digunakan.

2. Tampilkan **kunci publik** untuk didaftarkan ke GitHub:

   ```bash
   cat ~/.ssh/id_ed25519.pub
   ```

   Salin seluruh output yang berakhiran `.pub`. Jangan pernah membagikan atau mengunggah file privat `~/.ssh/id_ed25519`.

3. Di GitHub, buka repository **Settings → Deploy keys → Add deploy key**. Beri judul seperti `CyberVault VPS`, tempel kunci publik, dan biarkan **Allow write access** tidak dicentang karena VPS hanya perlu membaca/pull source.

4. Di VPS, masuk ke direktori aplikasi dan periksa remote yang ada:

   ```bash
   cd /home/backup.nurerna.my.id/app
   git remote -v
   ```

   Jika belum ada remote `origin`, tambahkan dengan alamat SSH:

   ```bash
   git remote add origin git@github.com:mazguru/cybervault.git
   ```

   Jika `origin` sudah ada tetapi masih menggunakan HTTPS, ganti URL-nya:

   ```bash
   git remote set-url origin git@github.com:mazguru/cybervault.git
   git remote -v
   ```

   Ganti `OWNER/REPO` dengan pemilik dan nama repository GitHub. Untuk clone baru, gunakan alamat SSH sejak awal:

   ```bash
   cd /home/backup.nurerna.my.id
   git clone -b production git@github.com:mazguru/cybervault.git
   ```

5. Uji autentikasi dan izin baca repository:

   ```bash
   ssh -T git@github.com
   git ls-remote origin
   ```

   GitHub dapat menampilkan pesan bahwa autentikasi berhasil tetapi shell tidak disediakan; itu normal. Pastikan `git ls-remote origin` menampilkan referensi branch tanpa error izin.

Setelah remote SSH siap, update aplikasi dapat dilakukan dengan:

```bash
cd /home/backup.nurerna.my.id/app
git pull --ff-only origin production && sudo systemctl restart cybervault
```

Jika muncul `Not possible to fast-forward`, versi lama `deploy.sh` pernah menulis ulang riwayat branch production. Restart saja tidak memperbarui file. Periksa dulu direktori aplikasi yang sebenarnya pada `systemctl show cybervault -p WorkingDirectory` dan periksa perubahan lokal dengan `git status --short`. Jika ada perubahan, simpan atau periksa terlebih dahulu; jangan jalankan reset paksa.

Jika working tree bersih, sebagai user pemilik clone dan dari direktori aplikasi tersebut, pindah sekali ke branch baru yang mengikuti production terbaru:

```bash
git fetch origin production
git switch -c production-vps --track origin/production
sudo systemctl restart cybervault
git log -1 --oneline
```

Jika nama `production-vps` sudah digunakan atau perintah gagal, hentikan dan periksa pesan error. `.env` dan `data/` tetap berada di direktori aplikasi; jangan menghapusnya. Rilis yang dibuat dengan `deploy.sh` terbaru mempertahankan riwayat production sehingga update berikutnya dapat menggunakan `git pull --ff-only origin production`.

### Cara Alternatif (Jika Clone Branch `main` / Source Mentah)

Jika Anda tidak memakai branch `production` dan men-clone branch `main`, baru jalankan build manual:

```bash
git clone <URL_REPO_GITHUB_ANDA> app
cd app
npm install
npm run build:prod
```

---

### Konfigurasi File `.env` di Server

Buat file `.env` berdasarkan `.env.example`:

```bash
cp .env.example .env
nano .env
```

Isi variabel sesuai kebutuhan Anda (semua variabel bersifat opsional kecuali jika Anda ingin mengunci dari `.env`):

```env
PORT=3000
NODE_ENV=production

# Opsional: Jika dikosongkan, halaman login pertama akan menampilkan form
# "Setup Admin Pertama" untuk membuat username & password admin langsung dari UI.
ADMIN_USERNAME=admin
ADMIN_PASSWORD=GantiDenganPasswordKuatMinimal12Karakter

# Opsional: secret acak yang tetap agar sesi tetap valid setelah restart server
SESSION_SECRET=

# Opsional: Batasi email Google Drive yang boleh masuk lewat tombol Google Login
ALLOWED_GOOGLE_EMAILS=datacenter2@nurerna.my.id

# Opsional: Nama remote rclone di VPS (default: gdrive)
RCLONE_REMOTE=gdrive

# Opsional: isi Client ID Web application yang dibuat pada Langkah 5
VITE_GOOGLE_CLIENT_ID=
```

> **Catatan Keamanan:** Jangan pernah membagikan file `.env` atau folder `data/` ke repositori publik. Folder `data/` sudah dimasukkan ke `.gitignore`.

Sesi login bertahan saat reload dalam tab yang sama sampai logout atau kedaluwarsa setelah 12 jam. Jika `SESSION_SECRET` kosong, restart server membatalkan sesi; untuk mempertahankannya, isi dengan nilai acak yang kuat dan rahasiakan. Token Google Drive browser tidak disimpan setelah reload, sehingga perlu dihubungkan kembali jika tidak memakai `rclone`.

---

## Langkah 3: Jalankan Server Node.js di Port 3000

### Opsi A — Menggunakan Systemd (Direkomendasikan untuk Akses CyberPanel CLI Penuh)

Cara ini menjalankan aplikasi sebagai **root** agar dapat mengakses perintah dan file CyberPanel. Jalankan langkah-langkah berikut melalui SSH. Periksa akun aktif:

```bash
whoami
```

Jika hasilnya `root`, lanjutkan ke langkah berikutnya—tidak perlu menjalankan `sudo -i`. Jika Anda login sebagai user biasa dan memiliki izin sudo, masuk ke shell root dengan `sudo -i`. Jika tidak memiliki izin sudo, gunakan `su -` dan masukkan password root, atau sambungkan SSH langsung sebagai root. Jika sebelumnya menjalankan `su - namauser` dari sesi root, ketik `exit` untuk kembali ke sesi root. Pastikan `whoami` menampilkan `root` sebelum membuat file service. Jangan menambahkan akun ke `sudoers` hanya untuk mengikuti panduan ini.

Jika perintah `cd /home/backup.nurerna.my.id/app` menampilkan `No such file or directory`, aplikasi belum di-clone ke lokasi tersebut. Pastikan website/subdomain sudah dibuat di CyberPanel, lalu periksa direktori home domain:

```bash
ls -ld /home/backup.nurerna.my.id
```

Jika direktori domain tersedia, clone branch `production` ke dalamnya (ganti `OWNER/REPO` dengan repository GitHub Anda; gunakan URL SSH jika SSH GitHub sudah disiapkan):

```bash
cd /home/backup.nurerna.my.id
git clone -b production git@github.com:OWNER/REPO.git app
```

Jika direktori domain tidak ditemukan, periksa nama domain dan lokasi home website yang dibuat CyberPanel. Gunakan lokasi yang benar sebelum melanjutkan; jangan membuat folder pengganti sebelum memastikan konfigurasi website.

Setelah clone selesai, lanjutkan:

```bash
cd /home/backup.nurerna.my.id/app
test -f dist/server.cjs && echo "Bundle server ditemukan"
test -f .env && echo "File .env ditemukan"
command -v node
```

Pastikan kedua pesan file ditemukan muncul. Jika `.env` belum ada, ikuti langkah pembuatan `.env` pada bagian sebelumnya sebelum menjalankan service.

Buat file unit systemd:

```bash
nano /etc/systemd/system/cybervault.service
```

Tempel konfigurasi berikut, lalu simpan (`Ctrl+O`, `Enter`) dan keluar (`Ctrl+X`). Jika path Node.js berbeda, ganti `/usr/bin/node` dengan path yang tadi dicatat.

```ini
[Unit]
Description=CyberVault Backup Panel (SMKN 1 Temon)
After=network.target

[Service]
Type=simple
WorkingDirectory=/home/backup.nurerna.my.id/app
EnvironmentFile=/home/backup.nurerna.my.id/app/.env
Environment=NODE_ENV=production
Environment=PORT=3000
ExecStart=/usr/bin/node /home/backup.nurerna.my.id/app/dist/server.cjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Muat ulang konfigurasi systemd, aktifkan service agar berjalan otomatis saat VPS menyala, lalu mulai:

```bash
systemctl daemon-reload
systemctl enable cybervault
systemctl start cybervault
systemctl status cybervault
```

Pastikan status menunjukkan `active (running)`. Jika service gagal, lihat log untuk mengetahui penyebabnya:

```bash
journalctl -u cybervault -n 100 --no-pager
```

Uji API dari VPS. Perintah ini seharusnya menampilkan respons JSON dengan `"ok":true`:

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

Setelah mengubah file service atau konfigurasi, muat ulang dan restart service:

```bash
systemctl daemon-reload
systemctl restart cybervault
systemctl status cybervault
```

> **Catatan keamanan:** Karena service berjalan sebagai root, aplikasi Node.js juga memiliki hak root. Amankan panel dengan HTTPS, password admin yang kuat, dan batasi akses jaringan ke panel.

### Opsi B — Menggunakan PM2

```bash
cd /home/backup.nurerna.my.id/app
NODE_ENV=production PORT=3000 pm2 start dist/server.cjs --name cybervault
pm2 save
pm2 startup
```

---

## Langkah 4: Konfigurasi Reverse Proxy OpenLiteSpeed di CyberPanel

Agar `https://backup.nurerna.my.id` meneruskan trafik ke Node.js di port `3000`:

1. Di CyberPanel, buka **Websites** &rarr; **List Websites** &rarr; klik **Manage** pada `backup.nurerna.my.id`.
2. Buka menu **vHost Conf**.
3. Tambahkan blok berikut di konfigurasi vHost:

```apacheconf
extprocessor cybervault_node {
  type                    proxy
  address                 127.0.0.1:3000
  maxConns                100
  pcKeepAliveTimeout      60
  initTimeout             60
  retryTimeout            0
  respBuffer              0
}

context / {
  type                    proxy
  handler                 cybervault_node
  addDefaultCharset       off
}
```

> Jika di dalam `vHost Conf` sudah ada blok `context / { ... }`, ganti/gabungkan dengan `type proxy` dan `handler cybervault_node` di atas agar tidak terjadi duplikasi `context /`.

4. Klik **Save**, lalu restart OpenLiteSpeed melalui SSH:

```bash
systemctl restart lsws
```

---

## Langkah 5: Mengaktifkan Login Google dan Google Drive di Domain Sendiri (Opsional)

Tanpa langkah ini pun, **Login Lokal** dan **`rclone` VPS** sudah langsung bisa dipakai. Jika ingin mengaktifkan Login Google atau koneksi Google Drive browser di `https://backup.nurerna.my.id`:

1. Buat atau pilih project di [Google Cloud Console](https://console.cloud.google.com/), aktifkan **Google Drive API**, dan siapkan layar persetujuan OAuth. Ikuti langkah 2.1–2.2 pada [panduan rclone](./PANDUAN_RCLONE.md); project yang sama boleh digunakan untuk kedua client.
2. Buka **Google Auth Platform → Clients** (atau **APIs & Services → Credentials**) dan pilih **Create client** / **Create credentials → OAuth client ID**.
3. Pilih **Web application**, beri nama client, lalu pada **Authorized JavaScript origins** masukkan origin aplikasi yang benar, misalnya `https://backup.nurerna.my.id`. Origin terdiri dari skema, host, dan port jika bukan port default, tanpa path atau garis miring di akhir. Tambahkan origin lain hanya jika aplikasi memang diakses dari sana.
4. Klik **Create**, lalu salin **Client ID**. Untuk alur popup aplikasi ini tidak perlu mengisi redirect URI. Client ini berbeda dari client **Desktop app** untuk rclone.
5. Di file `.env` server, isi `VITE_GOOGLE_CLIENT_ID` dengan Client ID Web application tersebut. Untuk membatasi siapa yang bisa login, isi `ALLOWED_GOOGLE_EMAILS` dengan alamat operator yang diizinkan, dipisahkan koma. Jika kosong, aplikasi tidak membatasi email operator Google. Jangan masukkan Client Secret ke `.env` atau frontend.
6. Restart service dengan `systemctl restart cybervault`, lalu uji login Google. Pendaftar baru perlu disetujui Super Admin. Jika consent screen External berstatus Testing, akun yang login harus terdaftar sebagai test user. Login Google hanya memverifikasi identitas; koneksi Google Drive diminta secara terpisah pada halaman Drive.

Panduan developer lengkap, termasuk scope login/Drive, pengaturan origin, dan troubleshooting, ada di [Panduan OAuth Google](./PANDUAN_OAUTH_GOOGLE.md).

---

## Langkah 6: Pasang `rclone` untuk Backup Otomatis 24/7 & Arsip Besar (> 45 MB)

Panduan lengkap instalasi dan autentikasi rclone pada VPS tanpa browser tersedia di [`PANDUAN_RCLONE.md`](./PANDUAN_RCLONE.md).

---

## Langkah 7: Setup Awal Setelah Website Dibuka

1. Buka `https://backup.nurerna.my.id` di browser.
2. Pilih cara masuk:
   - **Tab Login Lokal**: Jika `ADMIN_PASSWORD` di `.env` dikosongkan, isi form **Setup Admin Pertama** untuk mengklaim username & password admin Anda. Setelah dibuat, form tersebut otomatis terkunci menjadi form login biasa.
   - **Login Google**: Pendaftar baru menunggu persetujuan Super Admin sebelum dapat masuk.
3. Jendela **Setup Awal Panel Backup CyberPanel** akan muncul otomatis:
   - **Langkah 1**: Klik **Ambil dari CyberPanel** untuk menarik seluruh daftar website di server `nurerna.my.id`.
   - **Langkah 2**: Pastikan koneksi Google Drive (`OAuth` atau `rclone VPS`) dan folder `CyberPanel-Backups` sudah siap.
   - **Langkah 3**: Tinjau jadwal otomatis 24/7 dan retensi arsip.
   - **Langkah 4**: Tinjau status host server dan mulai gunakan **Backup Sekarang**.

Dashboard **Informasi Server** menampilkan model server jika tersedia, CPU dan core logis, RAM, kapasitas filesystem lokasi snapshot CyberVault, uptime, dan alamat IPv4/IPv6 pada interface non-loopback. Arsip native CyberPanel dapat berada pada filesystem lain. Informasi ini berasal dari host yang menjalankan CyberVault, bukan otomatis dari server CyberPanel lain. Alamat interface bisa berupa IP privat; IP publik di balik NAT tidak dideteksi.

---

## Langkah 8: Penanganan Website Laravel di Luar `public_html`

CyberVault mendukung proyek **Laravel** meskipun `docRoot` tidak berada di `/home/<domain>/public_html`:

1. **Laravel di dalam `/home/<domain>/nama-proyek` (mis. `/home/ppdb.nurerna.my.id/laravel/public`)**:
   - Perintah native `cyberpanel createBackup` otomatis mem-backup seluruh direktori `/home/<domain>/` termasuk `.env`, `app/`, `storage/`, `public/`, dan database MariaDB.
   - Saat Anda klik **Sinkronkan CyberPanel**, CyberVault membaca `docRoot` dari `/usr/local/lsws/conf/vhosts/<domain>/vhost.conf`, mengecek folder parent-nya (`artisan` / `composer.json`), dan otomatis menampilkan path root proyek Laravel di panel.
2. **Laravel di luar `/home/<domain>/` (mis. `/var/www/siakad` atau `/opt/elearning`)**:
   - Karena `cyberpanel createBackup` bawaan hanya mem-backup `/home/<domain>/`, isi path root proyek pada menu **Konfigurasi Server** untuk domain tersebut.
   - CyberVault (dan script `.sh` yang dihasilkan) akan otomatis membuat arsip tambahan `custom-<domain>-*.tar.gz` untuk folder tersebut, dengan opsi mengecualikan `vendor/` dan `node_modules/` agar ukuran backup ringan dan cepat diunggah ke Google Drive.

