# Panduan Developer: Google OAuth

Dokumen ini menjelaskan konfigurasi Google OAuth untuk login CyberVault, tautan akun pada Profil, dan akses Google Drive. Ketiganya memakai satu Google OAuth **Web application Client ID**, tetapi meminta scope yang berbeda.

## Alur yang digunakan aplikasi

| Fitur | Scope | Kegunaan |
|---|---|---|
| Masuk / daftar Google | `openid email profile` | Memverifikasi identitas. Pendaftar baru disimpan sebagai `pending` sampai disetujui Super Admin. |
| Hubungkan Google di Profil | `openid email profile` | Menautkan `sub` dan email terverifikasi ke pengguna yang sudah masuk. Access token hanya dipakai untuk verifikasi, tidak disimpan. |
| Google Drive | `https://www.googleapis.com/auth/drive`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/userinfo.profile` | Mengakses Drive untuk melihat, mengunggah, mengunduh, atau menghapus arsip sesuai fitur yang dipakai. Ini bukan login CyberVault. |

Login dan tautan akun menggunakan Google Identity Services Token Client dengan popup. Aplikasi tidak memakai OAuth redirect flow, jadi **Authorized redirect URIs tidak diperlukan**. Jangan menyamakan Client ID Web aplikasi ini dengan OAuth Client tipe Desktop yang digunakan `rclone`.

## 1. Buat Google Cloud project dan consent screen

1. Buat atau pilih project di [Google Cloud Console](https://console.cloud.google.com/).
2. Pada **Google Auth Platform → Branding**, lengkapi nama aplikasi, email dukungan, dan informasi kontak yang diminta.
3. Pada **Audience**, pilih tipe audiens sesuai kebijakan organisasi. Untuk akun Google di luar satu Google Workspace, gunakan **External**.
4. Selama status aplikasi External adalah **Testing**, tambahkan setiap akun yang akan diuji ke daftar **Test users**. Status Testing tidak mengizinkan akun lain masuk.
5. Untuk operasi backup melalui OAuth browser, buka **APIs & Services → Library** dan aktifkan **Google Drive API**. Login identitas saja tidak memerlukan Drive API.

Scope Drive dapat memicu persyaratan verifikasi Google tambahan apabila aplikasi dipublikasikan ke pengguna umum. Untuk instalasi self-hosted, batasi audiens dan akun sesuai kebutuhan; jangan meminta scope Drive jika fitur Drive OAuth tidak digunakan.

## 2. Buat OAuth Client ID Web

1. Buka **Google Auth Platform → Clients** atau **APIs & Services → Credentials**.
2. Buat OAuth Client ID dengan tipe **Web application**.
3. Isi **Authorized JavaScript origins** dengan origin yang benar-benar digunakan, contohnya:
   - Development: `http://localhost:3000`
   - Production: `https://backup.example.com`
4. Origin hanya berisi skema, hostname, dan port non-default. Jangan menambahkan path, query, atau slash di belakangnya. Setiap origin berbeda (misalnya `localhost` dan domain produksi) perlu didaftarkan terpisah.
5. Tidak perlu mengisi **Authorized redirect URIs** untuk flow popup yang dipakai CyberVault.
6. Salin **Client ID**. Jangan membuat atau memasukkan Client Secret untuk flow browser ini.

Sesuaikan alamat development dengan port yang benar pada konfigurasi server lokal. Gunakan HTTPS untuk domain produksi.

## 3. Konfigurasi CyberVault

Tambahkan ke `.env` pada direktori kerja server:

```dotenv
VITE_GOOGLE_CLIENT_ID=123456789-example.apps.googleusercontent.com

# Opsional: email yang diizinkan memakai login Google, dipisahkan koma.
# Jika diisi, aturan berlaku untuk login maupun pendaftaran Google.
ALLOWED_GOOGLE_EMAILS=
```

Variabel ini dibaca backend dan Client ID dikirim ke browser melalui endpoint status yang memang publik. Client ID bukan secret. **Jangan** menaruh Client Secret, access token, refresh token, atau isi `.env` di Git, frontend, log, atau dokumentasi publik.

Restart proses backend setelah mengubah `.env`, misalnya:

```bash
sudo systemctl restart cybervault
```

Jika backend berada di belakang reverse proxy, konfigurasi `TRUST_PROXY` hanya untuk proxy yang Anda kendalikan (misalnya `loopback` jika proxy lokal), lalu pastikan firewall menutup akses publik langsung ke port Node. Ini penting agar rate limit login memakai alamat klien yang tepercaya, bukan alamat proxy bersama atau header yang dapat dipalsukan.

## 4. Uji login dan approval

1. Pastikan URL yang dibuka cocok dengan salah satu JavaScript origin terdaftar.
2. Login lokal sebagai Super Admin, lalu buka **Pengguna** untuk memeriksa persetujuan pendaftar.
3. Buka sesi privat atau browser lain dan pilih **Masuk / Daftar dengan Google**.
4. Untuk akun Google yang belum terdaftar, UI harus menyatakan pendaftaran menunggu persetujuan. Super Admin kemudian dapat mengaktifkan atau menolak akun serta menentukan role.
5. Setelah disetujui, ulangi login Google. Akun aktif yang tertaut akan memperoleh sesi.
6. Untuk menguji Drive, sambungkan Drive secara terpisah dari halaman Google Drive atau tombol koneksi Drive. Persetujuan login tidak otomatis memberikan akses Drive.

Jika login ditolak saat Testing, periksa **Test users** dan `ALLOWED_GOOGLE_EMAILS`. Jika popup menampilkan `origin_mismatch`, periksa ejaan origin, skema HTTP/HTTPS, hostname, dan port. Perubahan origin tidak menggantikan kebutuhan mengaktifkan Drive API untuk operasi Drive.

## 5. Data dan keamanan

- Server memverifikasi access token ke endpoint Google UserInfo, memerlukan `sub` dan email terverifikasi, lalu menyimpan ID Google (`sub`), email, dan waktu tautan.
- Access token Google tidak ditulis ke database CyberVault. Login Drive memakai token di memori browser; token dapat perlu diminta kembali setelah reload.
- Satu Google identity/email tidak dapat dihubungkan ke beberapa pengguna CyberVault.
- Penghapusan tautan Google hanya tersedia jika akun masih memiliki kata sandi lokal. Ini menghindari penguncian akun yang hanya bisa masuk melalui Google.
- Pengguna Google-only dapat membuat kata sandi lokal dari **Profil**; akun yang sudah memakai kata sandi harus memasukkan kata sandi lama terlebih dahulu. Kredensial akun environment diubah melalui konfigurasi server.
- Akun Google baru mendapat role `user` dan status `pending`; tidak ada sesi yang diterbitkan sebelum disetujui Super Admin.
- `ALLOWED_GOOGLE_EMAILS` adalah allowlist opsional tambahan, bukan pengganti approval Super Admin.

Untuk jalur Google Drive tanpa browser di VPS, konfigurasi `rclone` menggunakan OAuth Client tipe **Desktop app** dan dikelola terpisah. Lihat [Panduan rclone](./PANDUAN_RCLONE.md).
