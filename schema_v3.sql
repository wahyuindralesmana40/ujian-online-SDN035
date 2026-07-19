-- =========================================================
-- MIGRASI TAMBAHAN - Log Pelanggaran (deteksi keluar tab/fullscreen)
-- Jalankan SETELAH schema.sql dan schema_v2.sql sudah ada.
-- =========================================================

CREATE TABLE IF NOT EXISTS log_pelanggaran (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  peserta_id INTEGER NOT NULL REFERENCES peserta_ujian(id) ON DELETE CASCADE,
  jenis      TEXT NOT NULL,   -- 'keluar_tab' | 'keluar_fullscreen'
  waktu      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pelanggaran_peserta ON log_pelanggaran(peserta_id);
