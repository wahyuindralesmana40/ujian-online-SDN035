# Panduan Lengkap — Aplikasi Ujian Online Sekolah

*Dibuat oleh **Wahyu Indra Lesmana***

Sistem ujian berbasis komputer (mirip semangat ANBK/TKA) untuk keperluan internal sekolah — ulangan harian, PTS/PAS, atau try out. Berjalan di **Cloudflare Workers** (hosting gratis) dengan database **Cloudflare D1** (SQL gratis).

---

## 1. Gambaran Umum Sistem

```
┌─────────────────────┐        ┌──────────────────────┐
│  Panel Guru/Admin    │        │  Halaman Siswa        │
│  ( /index.html )     │        │  ( /ujian.html )      │
│  - Bank soal         │        │  - Login NISN+token   │
│  - Paket ujian       │        │  - Kerjakan soal      │
│  - Sesi ujian        │        │  - Timer & auto-save  │
│  - Hasil & koreksi   │        │  - Deteksi kecurangan │
└──────────┬───────────┘        └──────────┬────────────┘
           │                               │
           └───────────► /api ◄────────────┘
                          │
                 Cloudflare Worker
                    (src/index.js)
                          │
                 Cloudflare D1 (SQL)
                  (absensi-ujian-db)
```

Satu Worker melayani 2 halaman (guru & siswa) plus 1 backend API (`/api`), semua tersambung ke satu database D1.

---

## 2. Struktur Database (12 Tabel)

### Data induk
| Tabel | Fungsi |
|---|---|
| **siswa** | Cache NISN, nama, kelas — disinkron manual oleh guru lewat menu "Sinkron Siswa", dipakai untuk login siswa saat ujian |
| **mapel** | Daftar mata pelajaran |
| **admin_user** | Akun login guru/admin (username, password, role) |
| **admin_session** | Token sesi login guru yang sedang aktif (kadaluarsa otomatis setelah 8 jam) |

### Bank soal
| Tabel | Fungsi |
|---|---|
| **soal** | Semua soal — kolom `tipe` menentukan bentuk `pilihan_json`/`kunci_jawaban` (lihat tabel jenis soal di bawah). Kolom `mode_penilaian_pgk` mengatur cara nilai PG Kompleks dihitung, diatur per soal |
| **paket_soal** | Kumpulan/paket soal untuk satu ujian |
| **paket_soal_item** | Soal-soal mana saja yang masuk ke satu paket, beserta urutannya |

### Jenis soal yang didukung (kolom `tipe` di tabel `soal`)
| Tipe | Cara jawab | Koreksi |
|---|---|---|
| `pg_tunggal` | Pilih 1 jawaban | Otomatis |
| `pg_kompleks` | Pilih ≥1 jawaban | Otomatis, proporsional atau semua-benar (diatur per soal) |
| `menjodohkan` | Pasangkan item kiri-kanan | Otomatis, proporsional dari jumlah pasangan benar |
| `isian_singkat` | Ketik jawaban pendek | Otomatis, cocokkan ke daftar jawaban yang diterima |
| `esai` | Tulis jawaban panjang | **Manual oleh guru** lewat menu Hasil & Koreksi |

### Pelaksanaan ujian
| Tabel | Fungsi |
|---|---|
| **sesi_ujian** | Jadwal ujian: nama, paket soal, kelas, tanggal, jam, durasi, token akses 6 karakter, status (`draft`/`berjalan`/`selesai`) |
| **peserta_ujian** | "Kartu ujian" tiap siswa per sesi — status pengerjaan, waktu mulai/selesai, nilai akhir, `kode_akses` rahasia |
| **peserta_soal_acak** | Urutan soal & posisi pilihan jawaban HASIL ACAK, dikunci permanen begitu siswa klik "Mulai" |
| **jawaban_siswa** | Jawaban siswa per soal, auto-save tiap kali dijawab, sudah termasuk status benar/salah & nilai |
| **log_pelanggaran** | Catatan tiap kali siswa terdeteksi pindah tab / keluar mode layar penuh selama ujian |

---

## 3. Persiapan Awal

Yang dibutuhkan sebelum mulai deploy:

1. **Node.js versi 22 LTS** terpasang di komputer (bukan v24 — ada bug khusus Windows di v24 yang bikin `wrangler` gagal konek). Download: https://nodejs.org/dist/v22.23.1/node-v22.23.1-x64.msi
2. **Akun Cloudflare** gratis di [dash.cloudflare.com](https://dash.cloudflare.com)
3. **API Token Cloudflare** dengan izin:
   - `Account` → `D1` → `Edit`
   - `Account` → `Workers Scripts` → `Edit`
   - `Account` → `Account Settings` → `Read`

   Dibuat di [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens) → **Create Token** → **Create Custom Token**.

---

## 4. Struktur Folder Project

Semua file ditaruh dalam satu folder, strukturnya harus persis begini:

```
folder-project-anda/
├── wrangler.toml         <- konfigurasi Worker + database
├── schema.sql            <- skema utama (9 tabel awal)
├── schema_v2.sql          <- migrasi: login guru + kode akses siswa
├── schema_v3.sql          <- migrasi: log pelanggaran
├── src/
│   └── index.js          <- backend (semua logika ujian)
└── public/
    ├── index.html         <- panel guru/admin
    └── ujian.html          <- halaman siswa mengerjakan ujian
```

---

## 5. Langkah Deploy dari Nol

Buka **PowerShell di dalam folder project** (klik address bar File Explorer → ketik `powershell` → Enter).

### 5.1 Set token supaya wrangler bisa login
```powershell
$env:CLOUDFLARE_API_TOKEN="token_anda"
```

### 5.2 Buat database D1 (sekali saja)
```powershell
npx wrangler d1 create absensi-ujian-db
```
Hasilnya berupa blok `[[d1_databases]]` — cocokkan `database_id`-nya dengan yang ada di `wrangler.toml` yang sudah disiapkan (kalau beda, ganti manual).

### 5.3 Jalankan semua migrasi database, berurutan
```powershell
npx wrangler d1 execute absensi-ujian-db --remote --file=./schema.sql
npx wrangler d1 execute absensi-ujian-db --remote --file=./schema_v2.sql
npx wrangler d1 execute absensi-ujian-db --remote --file=./schema_v3.sql
```
`schema_v2.sql` otomatis membuat akun login pertama: **username `admin`, password `admin123`**.

### 5.4 Deploy
```powershell
npx wrangler deploy
```
Kalau berhasil, akan muncul URL seperti:
```
https://ujian-online.<nama-anda>.workers.dev
```

### 5.5 Verifikasi tabel sudah lengkap (opsional, untuk memastikan)
```powershell
npx wrangler d1 execute absensi-ujian-db --remote --command="SELECT name FROM sqlite_master WHERE type='table';"
```
Harus muncul 12 tabel yang disebut di Bagian 2 (plus `_cf_KV` dan `sqlite_sequence` bawaan sistem, itu normal).

---

## 6. Panduan Pemakaian — Guru/Admin

Buka `https://ujian-online.<nama-anda>.workers.dev/` → login (`admin` / `admin123`).

| Tab | Fungsi |
|---|---|
| **Mata Pelajaran** | Tambah/hapus daftar mapel |
| **Bank Soal** | Tambah soal manual (form berubah sesuai jenis soal), atau **import massal dari Excel** (ada tombol download template), atau export soal yang sudah ada. Ada **kotak pencarian kata kunci** dan **filter jenis soal** untuk memudahkan cari soal kalau bank soal sudah banyak |
| **Paket Ujian** | Kumpulkan soal-soal jadi satu paket untuk dipakai di sesi ujian. Ada tombol **👁️ Preview Soal** (cek format/typo, jawaban benar disorot hijau, tanpa perlu login sebagai siswa), **cetak naskah soal**, dan **cetak kunci jawaban** ke PDF (lewat dialog print browser) sebagai cadangan kalau ada gangguan teknis mendadak saat ujian. Ada juga tombol **Duplikat** untuk menyalin paket (misal jadi versi B setelah revisi) |
| **Sesi Ujian** | Buat jadwal ujian: pilih paket, kelas, tanggal, jam, durasi → dapat **token 6 karakter**. Klik **"Buka Ujian"** saat waktunya tiba, **"Tutup Ujian"** setelah selesai. Tombol **Duplikat** untuk membuat sesi baru dari paket yang sama — tinggal ganti kelas/tanggal/jam (berguna untuk kelas paralel), token baru dibuat otomatis |
| **Sinkron Siswa** | Import NISN/Nama/Kelas dari Excel (boleh pakai file yang sama dengan sistem absensi) — wajib diisi dulu supaya siswa bisa login |
| **Hasil & Koreksi** | Pilih sesi → lihat nilai tiap siswa, status pengerjaan (halaman ini **auto-refresh tiap 8 detik** selama dibuka, jadi bisa dipantau langsung saat ujian berlangsung), badge peringatan kalau ada yang terdeteksi keluar halaman ujian, **koreksi manual soal esai**, export nilai ke Excel, dan tombol **Reset** untuk mengembalikan siswa ke status "Belum Mulai" (misal karena laptop mati listrik di tengah ujian) — ini akan menghapus semua jawaban & riwayat pelanggarannya, siswa bisa login ulang dan mengerjakan dari awal |
| **Akun** | Ganti password login guru/admin |

### Alur kerja yang disarankan (urutan)
1. Sinkron Siswa (sekali di awal, atau tiap ada siswa baru)
2. Mata Pelajaran → Bank Soal → Paket Ujian (siapkan materi ujian)
3. Sesi Ujian → buat jadwal, catat tokennya
4. Saat hari-H: klik "Buka Ujian"
5. Siswa mengerjakan lewat `/ujian.html`
6. Setelah selesai: klik "Tutup Ujian" → cek Hasil & Koreksi

---

## 7. Panduan Pemakaian — Siswa

Buka `https://ujian-online.<nama-anda>.workers.dev/ujian.html`

1. Masukkan **NISN** dan **token** (6 karakter) dari guru
2. Klik **"Mulai Mengerjakan"** (atau **"Lanjutkan Ujian"** kalau sebelumnya sempat terputus) — browser otomatis masuk mode layar penuh
3. Kerjakan soal — jawaban tersimpan otomatis setiap kali dipilih/diketik, tidak perlu tombol "simpan"
4. Nomor soal di bagian atas menunjukkan mana yang sudah/belum dijawab
5. Timer berjalan mundur di pojok kanan atas — kalau habis, ujian **otomatis dikumpulkan**
6. Kalau sudah yakin, klik **"Selesai & Kumpulkan Ujian"**

**Peringatan otomatis** akan muncul kalau siswa pindah tab/keluar mode layar penuh. Setelah 3 kali, ujian otomatis dikumpulkan paksa.

---

## 8. Troubleshooting Umum

| Gejala | Penyebab | Solusi |
|---|---|---|
| `wrangler` tidak dikenali | Node.js/wrangler belum terpasang | Pakai `npx wrangler ...` sebagai ganti `wrangler ...` |
| `Assertion failed... UV_HANDLE_CLOSING` / `fetch failed` terus-menerus | Bug Node.js v24 di Windows | Downgrade ke Node.js v22 LTS |
| `not recognized as internal command` saat `$env:...` | Salah ketik (kurang `$`, atau dijalankan di CMD bukan PowerShell) | Pakai `$env:NAMA="nilai"` di PowerShell, atau `set NAMA=nilai` di CMD |
| `cannot be loaded because running scripts is disabled` | Execution Policy PowerShell | `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` |
| `Invalid access token` | Token API kadaluarsa/salah | Buat token baru di dashboard Cloudflare |
| `Failed to automatically retrieve account IDs` | Wrangler tidak bisa menebak akun | Set manual: `$env:CLOUDFLARE_ACCOUNT_ID="id_akun_anda"` |
| Error muncul pas buka dash.cloudflare.com tapi wrangler jalan normal | Gangguan resmi Cloudflare (jarang, cek [cloudflarestatus.com](https://www.cloudflarestatus.com/)) | Tunggu, tidak perlu diapa-apakan dari sisi Anda |

---

## 9. Keamanan & Keterbatasan yang Perlu Diketahui

- **Login guru**: password default `admin123` — sebaiknya diganti (belum ada menu ganti password otomatis, minta bantuan langsung kalau perlu).
- **Deteksi kecurangan** (keluar tab/fullscreen) efektif mencegah kecurangan kasual di satu perangkat, tapi **tidak bisa** mendeteksi siswa memakai HP terpisah untuk mencontek — untuk itu tetap perlu pengawasan langsung guru piket.
- **Esai wajib dikoreksi manual** — nilai akhir siswa yang mengerjakan esai akan bertambah otomatis setelah guru memberi nilai di menu Hasil & Koreksi.
- Sistem ini **terpisah** dari aplikasi absensi (database Google Sheets) — data siswa perlu disinkron manual sekali lewat menu "Sinkron Siswa", bukan otomatis realtime.
