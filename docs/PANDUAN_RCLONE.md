# Panduan rclone Google Drive di VPS CyberPanel

Panduan ini menyiapkan remote rclone agar CyberVault dapat mengunggah backup terjadwal ke Google Drive, meskipun VPS tidak memiliki browser. Pada pemasangan ini service CyberVault berjalan sebagai `root`, jadi konfigurasi rclone harus dibuat dengan akun root yang sama.

## 1. Pasang rclone

Periksa apakah rclone sudah tersedia:

```bash
rclone version
```

Jika perintah tidak ditemukan, jalankan sebagai root:

```bash
curl https://rclone.org/install.sh | bash
```

## 2. Siapkan OAuth Google

OAuth untuk rclone menggunakan client **Desktop app**. Ini berbeda dari client **Web application** untuk tombol login di browser; petunjuknya ada di [panduan CyberPanel](./PANDUAN_CYBERPANEL.md).

### 2.1 Buat project dan aktifkan Drive API

1. Masuk ke [Google Cloud Console](https://console.cloud.google.com/) dengan akun yang dapat mengelola project Google Cloud.
2. Pada pemilih project di bagian atas, pilih project yang sudah ada atau klik **New Project**, beri nama, lalu klik **Create**. Pastikan project tersebut dipilih.
3. Buka **APIs & Services → Library**, cari **Google Drive API**, lalu klik **Enable**.

### 2.2 Konfigurasikan layar persetujuan

1. Buka **Google Auth Platform → Branding**. Jika diminta, klik **Get started**, isi nama aplikasi, email dukungan, serta email kontak developer, lalu simpan.
2. Pada **Audience**, pilih **Internal** hanya jika project berada dalam organisasi Google Workspace dan semua pengguna yang akan mengotorisasi termasuk organisasi tersebut. Jika tidak tersedia atau akun berada di luar organisasi, pilih **External**.
3. Untuk aplikasi External berstatus **Testing**, buka **Audience → Test users → Add users**, tambahkan alamat akun Google Drive yang akan menyimpan backup, lalu simpan.
4. Di **Data Access**, tambahkan scope `https://www.googleapis.com/auth/drive` jika diperlukan oleh konfigurasi consent screen. Scope ini memberikan akses luas ke Drive; hanya berikan izin kepada aplikasi yang dipercaya. Verifikasi Google dapat diperlukan untuk publikasi, terutama karena scope Drive ini bersifat terbatas.

Untuk aplikasi External yang masih **Testing**, refresh token dengan scope Drive dapat kedaluwarsa setelah 7 hari. Untuk backup 24/7, gunakan Internal jika memenuhi syarat atau periksa persyaratan publikasi dan verifikasi Google sebelum mengandalkannya. Ketersediaan dan nama menu dapat berbeda menurut jenis akun dan kebijakan organisasi.

### 2.3 Buat client Desktop app

1. Buka **Google Auth Platform → Clients** (atau **APIs & Services → Credentials**), lalu pilih **Create client** / **Create credentials → OAuth client ID**.
2. Pada **Application type**, pilih **Desktop app**, beri nama misalnya `CyberVault rclone`, lalu klik **Create**.
3. Salin **Client ID** dan **Client Secret** dari dialog hasil pembuatan; simpan dengan aman. Masukkan keduanya langsung pada prompt `rclone config` di langkah berikutnya, bukan ke `.env` CyberVault.
4. Jika dialog menawarkan unduhan JSON, simpan secara aman bila diperlukan. Jangan mengunggah file ini ke Git atau membagikan secret maupun token.

Lihat juga dokumentasi Google tentang [konfigurasi Google Auth Platform](https://support.google.com/cloud/answer/15544987) dan [pembuatan OAuth client](https://support.google.com/cloud/answer/15549257).

> **Penting:** Jika Client Secret pernah dibagikan atau ditempel ke chat, jangan gunakan kembali. Rotasi secret tersebut atau buat OAuth Client baru.

## 3. Buat remote sebagai root

Pastikan prompt shell menunjukkan root, lalu mulai konfigurasi:

```bash
rclone config
```

Ikuti prompt berikut:

1. Pilih `n` untuk membuat remote baru.
2. Beri nama `gdrive`, lalu pilih storage `drive`.
3. Masukkan Client ID dan Client Secret Desktop app yang telah dibuat.
4. Pilih scope `1` (`drive`) agar rclone dapat mengunggah, membaca, dan menghapus arsip untuk retensi.
5. Kosongkan `service_account_file`.
6. Pilih `n` untuk advanced config dan `n` untuk auto config karena VPS tidak memiliki browser.
7. Pada prompt `config_token>`, rclone menampilkan perintah `rclone authorize ...`. Jalankan perintah itu di komputer lokal yang memiliki browser dan rclone dengan versi yang sama. Login ke akun Drive yang akan menyimpan backup, izinkan akses, lalu tempel hasil token JSON **langsung ke prompt VPS**.
8. Jika ditanya apakah remote menggunakan Shared Drive, pilih `n`, kecuali backup memang akan disimpan di Shared Drive.

Perintah `rclone authorize` berisi data OAuth dan hasilnya adalah token akses. Jalankan dan tempelkan hanya di terminal yang sesuai; jangan bagikan keduanya.

Setelah konfigurasi selesai, batasi izin file konfigurasi rclone:

```bash
chmod 600 /root/.config/rclone/rclone.conf
```

## 4. Uji koneksi dan hubungkan ke CyberVault

Uji remote sebagai root:

```bash
rclone lsd gdrive:
```

Jika berhasil, pastikan `.env` CyberVault berisi nama remote yang sama:

```env
RCLONE_REMOTE=gdrive
```

Setelah mengubah `.env`, restart service:

```bash
systemctl restart cybervault
```

Scheduler backend kemudian dapat mengunggah backup ke `gdrive:CyberPanel-Backups`. Menu **File Google Drive** juga dapat menggunakan remote tersebut meskipun operator masuk memakai **Login Lokal**.
