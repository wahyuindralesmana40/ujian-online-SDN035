-- =========================================================
-- MIGRASI TAMBAHAN - Login Guru & Kode Akses Peserta
-- Jalankan SETELAH schema.sql (skema utama sudah ada).
-- =========================================================

CREATE TABLE IF NOT EXISTS admin_user (
  username TEXT PRIMARY KEY,
  password TEXT NOT NULL,
  role     TEXT NOT NULL DEFAULT 'guru' CHECK (role IN ('admin','guru'))
);

CREATE TABLE IF NOT EXISTS admin_session (
  token       TEXT PRIMARY KEY,
  username    TEXT NOT NULL,
  dibuat_pada TEXT NOT NULL DEFAULT (datetime('now')),
  kadaluarsa  TEXT NOT NULL
);

-- Kode akses rahasia per siswa per sesi ujian (dibuat otomatis saat siswa login),
-- dipakai untuk memastikan setiap aksi (mulai/jawab/submit) benar-benar dari siswa itu sendiri.
ALTER TABLE peserta_ujian ADD COLUMN kode_akses TEXT;

-- Akun awal untuk login pertama kali. GANTI PASSWORD INI setelah bisa login.
INSERT INTO admin_user (username, password, role) VALUES ('admin', 'admin123', 'admin');
