# Catatan Perubahan CyberVault

Dokumen ini mencatat perubahan penting pada fitur dan perilaku aplikasi.

## 2026-11-22

### Rilis awal

- CyberVault dirilis sebagai aplikasi mandiri untuk mengelola backup website CyberPanel, jadwal otomatis, dan penyimpanan Google Drive melalui OAuth atau rclone.
- Ditambahkan panduan pemasangan di Laragon dan CyberPanel serta skrip build dan deploy untuk produksi.
- Data/demo lokal dan nilai bawaan khusus lingkungan pengembangan dibersihkan agar tidak terbawa ke pemasangan produksi.

## 2026-12-01

### Ditambahkan

- Arsip native CyberPanel di Google Drive via rclone dapat disiapkan untuk restore setelah memilih domain yang cocok; arsip disalin ke `/home/backup` dan pemulihan akhir tetap dikonfirmasi melalui CyberPanel.
- Navigasi sidebar dikelompokkan menjadi Utama, Backup & Penyimpanan, Sistem, dan Akun. Google Drive berada di kategori Backup & Penyimpanan.
- Kolom tabel yang mendukung pengurutan dapat diurutkan langsung dengan mengeklik judul kolom; pencarian tabel tetap tersedia.
- Audit penyimpanan menampilkan ukuran folder domain `/home/<domain>` terpisah dari folder website, dengan penanda bila hasil pemindaian parsial.
- Pengelolaan akun mencakup role Super Admin, Admin, dan User; pendaftaran mandiri dengan Google menunggu persetujuan Super Admin.
- Login dilindungi pembatasan percobaan gagal, dan pengaturan profil mendukung perubahan kata sandi serta tautan akun Google.
- Panduan OAuth Google dan konfigurasi rclone untuk Google Drive tersedia di direktori dokumentasi.

### Catatan

- Kolom **Email Laporan Status** pada pengaturan jadwal belum mengirim email. Fitur notifikasi email masih dalam pengembangan.


