-- =========================================================
-- SKEMA DATABASE MODUL UJIAN KOMPUTER (Cloudflare D1 / SQLite)
-- =========================================================
-- Cara pakai: lihat file DB_SETUP.md untuk cara membuat database
-- dan menjalankan skema ini.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------
-- SISWA (cache dari data absensi, supaya tidak input dobel)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS siswa (
  nisn  TEXT PRIMARY KEY,
  nama  TEXT NOT NULL,
  kelas TEXT NOT NULL
);

-- ---------------------------------------------------------
-- MAPEL
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS mapel (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_mapel TEXT NOT NULL UNIQUE
);

-- ---------------------------------------------------------
-- SOAL
-- tipe: pg_tunggal | pg_kompleks | menjodohkan | isian_singkat | esai
--
-- pilihan_json bentuknya beda-beda tergantung tipe:
--   pg_tunggal / pg_kompleks:
--     [{"key":"A","teks":"..."},{"key":"B","teks":"..."},...]
--   menjodohkan:
--     {"kiri":[{"key":"1","teks":"..."}],"kanan":[{"key":"A","teks":"..."}]}
--   isian_singkat / esai:
--     null (tidak perlu pilihan)
--
-- kunci_jawaban bentuknya juga beda-beda tergantung tipe:
--   pg_tunggal:      "B"
--   pg_kompleks:     ["A","C"]
--   menjodohkan:     {"1":"C","2":"A","3":"B"}
--   isian_singkat:   ["jakarta","dki jakarta"]   -- daftar jawaban yang diterima
--   esai:            null (dinilai manual guru, tidak ada kunci otomatis)
--
-- mode_penilaian_pgk hanya dipakai kalau tipe = pg_kompleks:
--   'proporsional'  -> nilai = (jumlah pilihan benar tercentang) / (total pilihan benar)
--   'semua_benar'   -> nilai penuh hanya jika tercentang PERSIS sama dengan kunci
--   Diatur oleh guru per soal (sesuai kesepakatan kita).
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS soal (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  mapel_id            INTEGER NOT NULL REFERENCES mapel(id) ON DELETE RESTRICT,
  teks_soal           TEXT NOT NULL,
  tipe                TEXT NOT NULL CHECK (tipe IN ('pg_tunggal','pg_kompleks','menjodohkan','isian_singkat','esai')),
  pilihan_json        TEXT,
  kunci_jawaban       TEXT,
  bobot_nilai         REAL NOT NULL DEFAULT 1,
  mode_penilaian_pgk  TEXT DEFAULT 'proporsional' CHECK (mode_penilaian_pgk IN ('proporsional','semua_benar')),
  dibuat_pada         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_soal_mapel ON soal(mapel_id);

-- ---------------------------------------------------------
-- PAKET_SOAL  (kumpulan soal untuk satu ujian)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS paket_soal (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_paket  TEXT NOT NULL,
  mapel_id    INTEGER NOT NULL REFERENCES mapel(id) ON DELETE RESTRICT
);

-- ---------------------------------------------------------
-- PAKET_SOAL_ITEM  (soal-soal mana saja yang ada di satu paket)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS paket_soal_item (
  paket_id INTEGER NOT NULL REFERENCES paket_soal(id) ON DELETE CASCADE,
  soal_id  INTEGER NOT NULL REFERENCES soal(id) ON DELETE CASCADE,
  urutan   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (paket_id, soal_id)
);
CREATE INDEX IF NOT EXISTS idx_paketitem_paket ON paket_soal_item(paket_id);

-- ---------------------------------------------------------
-- SESI_UJIAN  (jadwal: kapan, kelas mana, berapa lama, token akses)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS sesi_ujian (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nama_sesi     TEXT NOT NULL,
  paket_id      INTEGER NOT NULL REFERENCES paket_soal(id) ON DELETE RESTRICT,
  kelas         TEXT NOT NULL,
  tanggal       TEXT NOT NULL,       -- format yyyy-MM-dd
  jam_mulai     TEXT NOT NULL,       -- format HH:mm
  durasi_menit  INTEGER NOT NULL,
  token         TEXT NOT NULL UNIQUE,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','berjalan','selesai'))
);

-- ---------------------------------------------------------
-- PESERTA_UJIAN  ("kartu ujian" tiap siswa per sesi)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS peserta_ujian (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  sesi_id        INTEGER NOT NULL REFERENCES sesi_ujian(id) ON DELETE CASCADE,
  nisn           TEXT NOT NULL REFERENCES siswa(nisn) ON DELETE RESTRICT,
  waktu_mulai    TEXT,
  waktu_selesai  TEXT,
  status         TEXT NOT NULL DEFAULT 'belum_mulai' CHECK (status IN ('belum_mulai','sedang_mengerjakan','selesai')),
  nilai_akhir    REAL,
  UNIQUE (sesi_id, nisn)
);
CREATE INDEX IF NOT EXISTS idx_peserta_sesi ON peserta_ujian(sesi_id);

-- ---------------------------------------------------------
-- PESERTA_SOAL_ACAK
-- Urutan soal & urutan pilihan jawaban HASIL ACAK, dikunci begitu
-- siswa klik "Mulai Ujian" -- supaya konsisten walau browser di-refresh.
--
-- mapping_pilihan_json contoh: {"A":"C","B":"A","C":"D","D":"B"}
-- artinya: pilihan asli "A" ditampilkan di posisi "C", dst.
-- (kosong/null untuk tipe soal yang tidak punya pilihan acak, mis. esai)
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS peserta_soal_acak (
  peserta_id            INTEGER NOT NULL REFERENCES peserta_ujian(id) ON DELETE CASCADE,
  soal_id               INTEGER NOT NULL REFERENCES soal(id) ON DELETE CASCADE,
  urutan_tampil         INTEGER NOT NULL,
  mapping_pilihan_json  TEXT,
  PRIMARY KEY (peserta_id, soal_id)
);

-- ---------------------------------------------------------
-- JAWABAN_SISWA
-- Satu baris per (peserta, soal) -- di-UPSERT setiap kali siswa
-- memilih/mengubah jawaban, supaya auto-save selalu jalan.
--
-- status_koreksi:
--   'otomatis'         -> pg_tunggal/pg_kompleks/menjodohkan/isian_singkat, langsung ternilai
--   'menunggu_koreksi' -> esai, menunggu guru menilai manual
--   'sudah_dikoreksi'  -> esai yang sudah dinilai guru
-- ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS jawaban_siswa (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  peserta_id       INTEGER NOT NULL REFERENCES peserta_ujian(id) ON DELETE CASCADE,
  soal_id          INTEGER NOT NULL REFERENCES soal(id) ON DELETE CASCADE,
  jawaban_dipilih  TEXT,   -- JSON, bentuknya menyesuaikan tipe soal
  benar            INTEGER,   -- 0/1, NULL kalau belum dikoreksi (esai)
  nilai_didapat    REAL,
  status_koreksi   TEXT NOT NULL DEFAULT 'otomatis' CHECK (status_koreksi IN ('otomatis','menunggu_koreksi','sudah_dikoreksi')),
  waktu_jawab      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (peserta_id, soal_id)
);
CREATE INDEX IF NOT EXISTS idx_jawaban_peserta ON jawaban_siswa(peserta_id);
