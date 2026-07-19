# Deploy Modul Bank Soal

## 0. Jalankan migrasi database dulu (WAJIB, sekali saja)

Ada tabel baru untuk login guru, kode akses siswa, dan log pelanggaran (deteksi keluar tab/fullscreen). Di folder project (folder yang sama dengan `schema.sql`), taruh file `schema_v2.sql` dan `schema_v3.sql` yang baru, lalu jalankan **berurutan**:

```
$env:CLOUDFLARE_API_TOKEN="token_anda"
npx wrangler d1 execute absensi-ujian-db --remote --file=./schema_v2.sql
npx wrangler d1 execute absensi-ujian-db --remote --file=./schema_v3.sql
```

Ini akan membuat akun login pertama: **username `admin`, password `admin123`** — nanti bisa diganti (untuk saat ini belum ada menu ganti password, jadi kalau mau ganti, bisa minta bantuan saya lagi lain waktu).

## 1. Susun file di folder project Anda

Folder project Anda sekarang (`Downloads\utbk berbasis komputer`) perlu strukturnya seperti ini:

```
utbk berbasis komputer/
├── wrangler.toml       <- GANTI dengan file baru dari saya (ada tambahan "main" dan "[assets]")
├── schema.sql          <- yang sudah ada, tidak perlu diubah
├── src/
│   └── index.js        <- file BARU (backend)
└── public/
    └── index.html       <- file BARU (halaman bank soal)
```

**Langkah di File Explorer:**
1. Di folder `utbk berbasis komputer`, buat folder baru bernama `src`
2. Taruh file `index.js` (dari saya) ke dalam folder `src` itu
3. Buat folder baru lagi bernama `public`
4. Taruh file `index.html` (dari saya) ke dalam folder `public` itu
5. **Timpa/replace** file `wrangler.toml` yang lama dengan yang baru dari saya (isinya sudah ditambah bagian `main` dan `[assets]` untuk menghubungkan backend + halaman + database jadi satu)

## 2. Deploy

Buka PowerShell di folder itu (klik address bar File Explorer → ketik `powershell` → Enter), lalu:

```
$env:CLOUDFLARE_API_TOKEN="token_anda"
npx wrangler deploy
```

Tunggu sampai selesai — nanti akan muncul URL seperti:
```
https://ujian-online.<nama-anda>.workers.dev
```

## 3. Dua halaman yang tersedia

- **`https://ujian-online.<nama-anda>.workers.dev/`** → halaman **guru/admin** (login dulu dengan `admin` / `admin123`). Isinya: Mata Pelajaran, Bank Soal, Paket Ujian, **Sesi Ujian** (buat jadwal + dapat token), **Sinkron Siswa** (import NISN/Nama/Kelas supaya siswa bisa login), **Hasil & Koreksi** (lihat nilai, koreksi esai manual).
- **`https://ujian-online.<nama-anda>.workers.dev/ujian.html`** → halaman **siswa** mengerjakan ujian (login pakai NISN + token dari guru). Ini yang dibagikan/ditulis di papan tulis saat ujian berlangsung.

## 4. Alur pemakaian lengkap

1. Login sebagai guru → tab **Sinkron Siswa** → import data siswa (kalau belum ada)
2. Tab **Mata Pelajaran** → **Bank Soal** → **Paket Ujian** → siapkan soal & paketnya (atau import Excel seperti sebelumnya)
3. Tab **Sesi Ujian** → buat sesi baru → catat **token** yang muncul (6 karakter, mis. `A7K2QX`)
4. Saat waktu ujian tiba, klik **"Buka Ujian"** pada sesi itu (status berubah jadi "Sedang Berjalan")
5. Siswa buka `/ujian.html` di device masing-masing → masukkan NISN + token → mulai mengerjakan
6. Setelah waktu habis (otomatis submit) atau semua siswa selesai, klik **"Tutup Ujian"** di tab Sesi Ujian
7. Cek tab **Hasil & Koreksi** → pilih sesi → lihat nilai, koreksi soal esai yang menunggu penilaian manual

## Catatan keamanan

Sekarang panel guru **sudah dilindungi login** (tidak lagi terbuka bebas seperti sebelumnya). Password default `admin123` sebaiknya tidak dipakai selamanya — beri tahu saya kalau mau saya buatkan menu ganti password.

Kalau ada error saat deploy atau menjalankan migrasi, tinggal screenshot ke sini seperti biasa.
