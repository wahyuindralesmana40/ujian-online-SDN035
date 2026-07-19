/**
 * BACKEND WORKER - MODUL UJIAN
 * ------------------------------------------------
 * Semua request dikirim ke /api lewat POST, dengan body JSON:
 *   { "action": "namaAksi", ...data }
 *
 * Database: binding "DB_UJIAN" (diatur di wrangler.toml)
 *
 * Dua kelompok aksi:
 *  - ADMIN_ACTIONS: butuh header Authorization: Bearer <token> (didapat dari loginAdmin)
 *  - Aksi publik: loginAdmin, loginSiswa, mulaiUjian, getSoalUjian, simpanJawaban, submitUjian
 *    (empat terakhir dilindungi dengan kode_akses per peserta, bukan token guru)
 */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ADMIN_ACTIONS = new Set([
  "addMapel", "getMapelList", "deleteMapel",
  "addSoal", "getSoalList", "getSoalListFull", "addSoalBulk", "getSoalDetail", "updateSoal", "deleteSoal",
  "addPaket", "getPaketList", "getPaketDetail", "deletePaket", "addSoalToPaket", "removeSoalFromPaket", "duplikatPaket",
  "addSesi", "getSesiList", "getSesiDetail", "deleteSesi", "updateSesiStatus", "duplikatSesi",
  "syncSiswaBulk", "getSiswaSyncList",
  "getHasilUjian", "getJawabanPeserta", "koreksiEsai", "resetPeserta",
  "getPaketCetak",
  "changePassword",
]);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname !== "/api") {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== "POST") {
      return json({ ok: false, error: "Method tidak didukung" }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return json({ ok: false, error: "Body request tidak valid" }, 400);
    }

    const { action } = body;
    const db = env.DB_UJIAN;

    try {
      let authUsername = null;
      if (ADMIN_ACTIONS.has(action)) {
        authUsername = await requireAuth(request, db); // lempar error kalau tidak valid
      }

      switch (action) {
        // ---------------- AUTH GURU ----------------
        case "loginAdmin": return json(await loginAdmin(db, body));
        case "changePassword": return json(await changePassword(db, authUsername, body));

        // ---------------- MAPEL ----------------
        case "addMapel": return json(await addMapel(db, body));
        case "getMapelList": return json(await getMapelList(db));
        case "deleteMapel": return json(await deleteMapel(db, body));

        // ---------------- SOAL ----------------
        case "addSoal": return json(await addSoal(db, body));
        case "getSoalList": return json(await getSoalList(db, body));
        case "getSoalListFull": return json(await getSoalListFull(db, body));
        case "addSoalBulk": return json(await addSoalBulk(db, body));
        case "getSoalDetail": return json(await getSoalDetail(db, body));
        case "updateSoal": return json(await updateSoal(db, body));
        case "deleteSoal": return json(await deleteSoal(db, body));

        // ---------------- PAKET SOAL ----------------
        case "addPaket": return json(await addPaket(db, body));
        case "getPaketList": return json(await getPaketList(db, body));
        case "getPaketDetail": return json(await getPaketDetail(db, body));
        case "deletePaket": return json(await deletePaket(db, body));
        case "addSoalToPaket": return json(await addSoalToPaket(db, body));
        case "removeSoalFromPaket": return json(await removeSoalFromPaket(db, body));
        case "duplikatPaket": return json(await duplikatPaket(db, body));
        case "getPaketCetak": return json(await getPaketCetak(db, body));

        // ---------------- SESI UJIAN (guru) ----------------
        case "addSesi": return json(await addSesi(db, body));
        case "getSesiList": return json(await getSesiList(db, body));
        case "getSesiDetail": return json(await getSesiDetail(db, body));
        case "deleteSesi": return json(await deleteSesi(db, body));
        case "updateSesiStatus": return json(await updateSesiStatus(db, body));
        case "duplikatSesi": return json(await duplikatSesi(db, body));

        // ---------------- SISWA (sinkron data, guru) ----------------
        case "syncSiswaBulk": return json(await syncSiswaBulk(db, body));
        case "getSiswaSyncList": return json(await getSiswaSyncList(db, body));

        // ---------------- HASIL & KOREKSI (guru) ----------------
        case "getHasilUjian": return json(await getHasilUjian(db, body));
        case "getJawabanPeserta": return json(await getJawabanPeserta(db, body));
        case "koreksiEsai": return json(await koreksiEsai(db, body));
        case "resetPeserta": return json(await resetPeserta(db, body));

        // ---------------- SISI SISWA (publik, pakai kode_akses) ----------------
        case "loginSiswa": return json(await loginSiswa(db, body));
        case "mulaiUjian": return json(await mulaiUjian(db, body));
        case "getSoalUjian": return json(await getSoalUjian(db, body));
        case "simpanJawaban": return json(await simpanJawaban(db, body));
        case "submitUjian": return json(await submitUjian(db, body));
        case "catatPelanggaran": return json(await catatPelanggaran(db, body));

        default:
          return json({ ok: false, error: "Action tidak dikenal" }, 400);
      }
    } catch (err) {
      return json({ ok: false, error: err.message }, err.message.includes("login") ? 401 : 500);
    }
  },
};

/* =========================================================
   AUTH GURU/ADMIN
========================================================= */
async function requireAuth(request, db) {
  const header = request.headers.get("Authorization") || "";
  const token = header.replace("Bearer ", "").trim();
  if (!token) throw new Error("Belum login");

  const sesi = await db.prepare("SELECT * FROM admin_session WHERE token = ?").bind(token).first();
  if (!sesi) throw new Error("Sesi login tidak valid, silakan login ulang");
  if (new Date(sesi.kadaluarsa + "Z") < new Date()) {
    await db.prepare("DELETE FROM admin_session WHERE token = ?").bind(token).run();
    throw new Error("Sesi login sudah kadaluarsa, silakan login ulang");
  }
  return sesi.username;
}

async function loginAdmin(db, { username, password }) {
  const user = await db.prepare("SELECT * FROM admin_user WHERE username = ?").bind(username).first();
  if (!user || user.password !== password) return { ok: false, error: "Username atau password salah" };

  const token = crypto.randomUUID();
  const kadaluarsa = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
  await db.prepare("INSERT INTO admin_session (token, username, kadaluarsa) VALUES (?, ?, ?)").bind(token, username, kadaluarsa).run();
  return { ok: true, token, username: user.username, role: user.role };
}

async function changePassword(db, username, { password_lama, password_baru }) {
  const user = await db.prepare("SELECT * FROM admin_user WHERE username = ?").bind(username).first();
  if (!user || user.password !== password_lama) return { ok: false, error: "Password lama salah" };
  if (!password_baru || password_baru.length < 6) return { ok: false, error: "Password baru minimal 6 karakter" };
  await db.prepare("UPDATE admin_user SET password = ? WHERE username = ?").bind(password_baru, username).run();
  return { ok: true };
}

/* =========================================================
   MAPEL
========================================================= */
async function addMapel(db, { nama_mapel }) {
  if (!nama_mapel || !nama_mapel.trim()) return { ok: false, error: "Nama mapel wajib diisi" };
  try {
    const res = await db.prepare("INSERT INTO mapel (nama_mapel) VALUES (?) RETURNING id").bind(nama_mapel.trim()).first();
    return { ok: true, id: res.id };
  } catch (e) {
    if (String(e.message).includes("UNIQUE")) return { ok: false, error: "Mapel dengan nama itu sudah ada" };
    throw e;
  }
}
async function getMapelList(db) {
  const res = await db.prepare("SELECT id, nama_mapel FROM mapel ORDER BY nama_mapel").all();
  return { ok: true, mapel: res.results };
}
async function deleteMapel(db, { id }) {
  const jumlahSoal = await db.prepare("SELECT COUNT(*) as n FROM soal WHERE mapel_id = ?").bind(id).first();
  if (jumlahSoal.n > 0) return { ok: false, error: "Tidak bisa hapus mapel yang masih punya " + jumlahSoal.n + " soal." };
  await db.prepare("DELETE FROM mapel WHERE id = ?").bind(id).run();
  return { ok: true };
}

/* =========================================================
   SOAL
========================================================= */
async function addSoal(db, body) {
  const { mapel_id, teks_soal, tipe, pilihan_json, kunci_jawaban, bobot_nilai, mode_penilaian_pgk } = body;
  if (!mapel_id || !teks_soal || !tipe) return { ok: false, error: "Mapel, teks soal, dan tipe wajib diisi" };
  const tipeValid = ["pg_tunggal", "pg_kompleks", "menjodohkan", "isian_singkat", "esai"];
  if (!tipeValid.includes(tipe)) return { ok: false, error: "Tipe soal tidak valid" };

  const res = await db.prepare(
    `INSERT INTO soal (mapel_id, teks_soal, tipe, pilihan_json, kunci_jawaban, bobot_nilai, mode_penilaian_pgk)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`
  ).bind(
    mapel_id, teks_soal, tipe,
    pilihan_json ? JSON.stringify(pilihan_json) : null,
    kunci_jawaban !== undefined ? JSON.stringify(kunci_jawaban) : null,
    bobot_nilai || 1,
    tipe === "pg_kompleks" ? (mode_penilaian_pgk || "proporsional") : null
  ).first();
  return { ok: true, id: res.id };
}

async function getSoalList(db, { mapel_id }) {
  let stmt;
  if (mapel_id) {
    stmt = db.prepare("SELECT id, mapel_id, teks_soal, tipe, bobot_nilai, mode_penilaian_pgk FROM soal WHERE mapel_id = ? ORDER BY id DESC").bind(mapel_id);
  } else {
    stmt = db.prepare("SELECT id, mapel_id, teks_soal, tipe, bobot_nilai, mode_penilaian_pgk FROM soal ORDER BY id DESC");
  }
  const res = await stmt.all();
  return { ok: true, soal: res.results };
}

async function getSoalListFull(db, { mapel_id }) {
  const res = await db.prepare("SELECT * FROM soal WHERE mapel_id = ? ORDER BY id DESC").bind(mapel_id).all();
  const soal = res.results.map((row) => ({
    ...row,
    pilihan_json: row.pilihan_json ? JSON.parse(row.pilihan_json) : null,
    kunci_jawaban: row.kunci_jawaban ? JSON.parse(row.kunci_jawaban) : null,
  }));
  return { ok: true, soal };
}

async function addSoalBulk(db, { list }) {
  if (!list || !list.length) return { ok: false, error: "Tidak ada data untuk diimport" };
  let added = 0;
  const gagal = [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    try {
      if (!row.mapel_id || !row.teks_soal || !row.tipe) { gagal.push({ baris: i + 1, alasan: "Data tidak lengkap" }); continue; }
      await db.prepare(
        `INSERT INTO soal (mapel_id, teks_soal, tipe, pilihan_json, kunci_jawaban, bobot_nilai, mode_penilaian_pgk)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        row.mapel_id, row.teks_soal, row.tipe,
        row.pilihan_json ? JSON.stringify(row.pilihan_json) : null,
        row.kunci_jawaban !== undefined && row.kunci_jawaban !== null ? JSON.stringify(row.kunci_jawaban) : null,
        row.bobot_nilai || 1,
        row.tipe === "pg_kompleks" ? (row.mode_penilaian_pgk || "proporsional") : null
      ).run();
      added++;
    } catch (e) {
      gagal.push({ baris: i + 1, alasan: e.message });
    }
  }
  return { ok: true, added, gagal };
}

async function getSoalDetail(db, { id }) {
  const row = await db.prepare("SELECT * FROM soal WHERE id = ?").bind(id).first();
  if (!row) return { ok: false, error: "Soal tidak ditemukan" };
  return { ok: true, soal: { ...row, pilihan_json: row.pilihan_json ? JSON.parse(row.pilihan_json) : null, kunci_jawaban: row.kunci_jawaban ? JSON.parse(row.kunci_jawaban) : null } };
}

async function updateSoal(db, body) {
  const { id, teks_soal, tipe, pilihan_json, kunci_jawaban, bobot_nilai, mode_penilaian_pgk } = body;
  if (!id) return { ok: false, error: "ID soal wajib diisi" };
  await db.prepare(
    `UPDATE soal SET teks_soal = ?, tipe = ?, pilihan_json = ?, kunci_jawaban = ?, bobot_nilai = ?, mode_penilaian_pgk = ? WHERE id = ?`
  ).bind(
    teks_soal, tipe,
    pilihan_json ? JSON.stringify(pilihan_json) : null,
    kunci_jawaban !== undefined ? JSON.stringify(kunci_jawaban) : null,
    bobot_nilai || 1,
    tipe === "pg_kompleks" ? (mode_penilaian_pgk || "proporsional") : null,
    id
  ).run();
  return { ok: true };
}

async function deleteSoal(db, { id }) {
  const dipakai = await db.prepare("SELECT COUNT(*) as n FROM paket_soal_item WHERE soal_id = ?").bind(id).first();
  if (dipakai.n > 0) return { ok: false, error: "Soal ini masih dipakai di " + dipakai.n + " paket ujian." };
  await db.prepare("DELETE FROM soal WHERE id = ?").bind(id).run();
  return { ok: true };
}

/* =========================================================
   PAKET SOAL
========================================================= */
async function addPaket(db, { nama_paket, mapel_id }) {
  if (!nama_paket || !mapel_id) return { ok: false, error: "Nama paket dan mapel wajib diisi" };
  const res = await db.prepare("INSERT INTO paket_soal (nama_paket, mapel_id) VALUES (?, ?) RETURNING id").bind(nama_paket, mapel_id).first();
  return { ok: true, id: res.id };
}

async function getPaketList(db, { mapel_id }) {
  let stmt;
  const base = `SELECT p.id, p.nama_paket, p.mapel_id, m.nama_mapel,
                (SELECT COUNT(*) FROM paket_soal_item WHERE paket_id = p.id) as jumlah_soal
                FROM paket_soal p JOIN mapel m ON m.id = p.mapel_id`;
  if (mapel_id) stmt = db.prepare(base + " WHERE p.mapel_id = ? ORDER BY p.id DESC").bind(mapel_id);
  else stmt = db.prepare(base + " ORDER BY p.id DESC");
  const res = await stmt.all();
  return { ok: true, paket: res.results };
}

async function getPaketDetail(db, { id }) {
  const paket = await db.prepare("SELECT * FROM paket_soal WHERE id = ?").bind(id).first();
  if (!paket) return { ok: false, error: "Paket tidak ditemukan" };
  const items = await db.prepare(
    `SELECT s.id, s.teks_soal, s.tipe, s.bobot_nilai, i.urutan FROM paket_soal_item i JOIN soal s ON s.id = i.soal_id WHERE i.paket_id = ? ORDER BY i.urutan ASC`
  ).bind(id).all();
  return { ok: true, paket, soal: items.results };
}

async function deletePaket(db, { id }) {
  const dipakai = await db.prepare("SELECT COUNT(*) as n FROM sesi_ujian WHERE paket_id = ?").bind(id).first();
  if (dipakai.n > 0) return { ok: false, error: "Paket ini sudah dipakai di " + dipakai.n + " sesi ujian." };
  await db.prepare("DELETE FROM paket_soal_item WHERE paket_id = ?").bind(id).run();
  await db.prepare("DELETE FROM paket_soal WHERE id = ?").bind(id).run();
  return { ok: true };
}

async function addSoalToPaket(db, { paket_id, soal_id }) {
  const existing = await db.prepare("SELECT COUNT(*) as n FROM paket_soal_item WHERE paket_id = ? AND soal_id = ?").bind(paket_id, soal_id).first();
  if (existing.n > 0) return { ok: false, error: "Soal ini sudah ada di paket" };
  const maxUrutan = await db.prepare("SELECT COALESCE(MAX(urutan), 0) as m FROM paket_soal_item WHERE paket_id = ?").bind(paket_id).first();
  await db.prepare("INSERT INTO paket_soal_item (paket_id, soal_id, urutan) VALUES (?, ?, ?)").bind(paket_id, soal_id, maxUrutan.m + 1).run();
  return { ok: true };
}

async function removeSoalFromPaket(db, { paket_id, soal_id }) {
  await db.prepare("DELETE FROM paket_soal_item WHERE paket_id = ? AND soal_id = ?").bind(paket_id, soal_id).run();
  return { ok: true };
}

async function duplikatPaket(db, { id, nama_paket_baru }) {
  const paket = await db.prepare("SELECT * FROM paket_soal WHERE id = ?").bind(id).first();
  if (!paket) return { ok: false, error: "Paket tidak ditemukan" };

  const res = await db.prepare("INSERT INTO paket_soal (nama_paket, mapel_id) VALUES (?, ?) RETURNING id")
    .bind(nama_paket_baru || (paket.nama_paket + " (salinan)"), paket.mapel_id).first();

  const items = await db.prepare("SELECT soal_id, urutan FROM paket_soal_item WHERE paket_id = ? ORDER BY urutan").bind(id).all();
  if (items.results.length) {
    const inserts = items.results.map((it) =>
      db.prepare("INSERT INTO paket_soal_item (paket_id, soal_id, urutan) VALUES (?, ?, ?)").bind(res.id, it.soal_id, it.urutan)
    );
    await db.batch(inserts);
  }
  return { ok: true, id: res.id };
}

async function getPaketCetak(db, { id }) {
  const paket = await db.prepare(
    "SELECT p.*, m.nama_mapel FROM paket_soal p JOIN mapel m ON m.id = p.mapel_id WHERE p.id = ?"
  ).bind(id).first();
  if (!paket) return { ok: false, error: "Paket tidak ditemukan" };

  const items = await db.prepare(
    `SELECT s.id, s.teks_soal, s.tipe, s.pilihan_json, s.kunci_jawaban, s.bobot_nilai
     FROM paket_soal_item i JOIN soal s ON s.id = i.soal_id WHERE i.paket_id = ? ORDER BY i.urutan ASC`
  ).bind(id).all();

  const soal = items.results.map((r) => ({
    ...r,
    pilihan_json: r.pilihan_json ? JSON.parse(r.pilihan_json) : null,
    kunci_jawaban: r.kunci_jawaban ? JSON.parse(r.kunci_jawaban) : null,
  }));

  return { ok: true, paket, soal };
}

/* =========================================================
   SESI UJIAN (guru)
========================================================= */
function generateTokenSesi() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // hindari huruf/angka yang mirip
  let t = "";
  for (let i = 0; i < 6; i++) t += chars[Math.floor(Math.random() * chars.length)];
  return t;
}

async function addSesi(db, body) {
  const { nama_sesi, paket_id, kelas, tanggal, jam_mulai, durasi_menit } = body;
  if (!nama_sesi || !paket_id || !kelas || !tanggal || !jam_mulai || !durasi_menit) {
    return { ok: false, error: "Semua kolom wajib diisi" };
  }
  const token = generateTokenSesi();
  const res = await db.prepare(
    `INSERT INTO sesi_ujian (nama_sesi, paket_id, kelas, tanggal, jam_mulai, durasi_menit, token, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft') RETURNING id`
  ).bind(nama_sesi, paket_id, kelas, tanggal, jam_mulai, durasi_menit, token).first();
  return { ok: true, id: res.id, token };
}

async function getSesiList(db, { kelas }) {
  const base = `SELECT se.*, p.nama_paket, (SELECT COUNT(*) FROM peserta_ujian WHERE sesi_id = se.id) as jumlah_peserta
                FROM sesi_ujian se JOIN paket_soal p ON p.id = se.paket_id`;
  let stmt = kelas ? db.prepare(base + " WHERE se.kelas = ? ORDER BY se.id DESC").bind(kelas) : db.prepare(base + " ORDER BY se.id DESC");
  const res = await stmt.all();
  return { ok: true, sesi: res.results };
}

async function getSesiDetail(db, { id }) {
  const sesi = await db.prepare("SELECT * FROM sesi_ujian WHERE id = ?").bind(id).first();
  if (!sesi) return { ok: false, error: "Sesi tidak ditemukan" };
  return { ok: true, sesi };
}

async function deleteSesi(db, { id }) {
  const jumlah = await db.prepare("SELECT COUNT(*) as n FROM peserta_ujian WHERE sesi_id = ?").bind(id).first();
  if (jumlah.n > 0) return { ok: false, error: "Sesi ini sudah punya peserta, tidak bisa dihapus." };
  await db.prepare("DELETE FROM sesi_ujian WHERE id = ?").bind(id).run();
  return { ok: true };
}

async function updateSesiStatus(db, { id, status }) {
  if (!["draft", "berjalan", "selesai"].includes(status)) return { ok: false, error: "Status tidak valid" };
  await db.prepare("UPDATE sesi_ujian SET status = ? WHERE id = ?").bind(status, id).run();
  return { ok: true };
}

async function duplikatSesi(db, { id, kelas, tanggal, jam_mulai }) {
  const sesi = await db.prepare("SELECT * FROM sesi_ujian WHERE id = ?").bind(id).first();
  if (!sesi) return { ok: false, error: "Sesi tidak ditemukan" };

  const token = generateTokenSesi();
  const res = await db.prepare(
    `INSERT INTO sesi_ujian (nama_sesi, paket_id, kelas, tanggal, jam_mulai, durasi_menit, token, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft') RETURNING id`
  ).bind(
    sesi.nama_sesi, sesi.paket_id,
    kelas || sesi.kelas, tanggal || sesi.tanggal, jam_mulai || sesi.jam_mulai,
    sesi.durasi_menit, token
  ).first();

  return { ok: true, id: res.id, token };
}

/* =========================================================
   SINKRON DATA SISWA (guru, untuk keperluan login siswa saat ujian)
========================================================= */
async function syncSiswaBulk(db, { list }) {
  if (!list || !list.length) return { ok: false, error: "Tidak ada data" };
  let added = 0, updated = 0;
  for (const row of list) {
    const nisn = String(row.nisn || "").trim();
    const nama = String(row.nama || "").trim();
    const kelas = String(row.kelas || "").trim();
    if (!nisn || !nama || !kelas) continue;
    const existing = await db.prepare("SELECT nisn FROM siswa WHERE nisn = ?").bind(nisn).first();
    if (existing) {
      await db.prepare("UPDATE siswa SET nama = ?, kelas = ? WHERE nisn = ?").bind(nama, kelas, nisn).run();
      updated++;
    } else {
      await db.prepare("INSERT INTO siswa (nisn, nama, kelas) VALUES (?, ?, ?)").bind(nisn, nama, kelas).run();
      added++;
    }
  }
  return { ok: true, added, updated };
}

async function getSiswaSyncList(db, { kelas }) {
  let stmt = kelas && kelas !== "ALL"
    ? db.prepare("SELECT nisn, nama, kelas FROM siswa WHERE kelas = ? ORDER BY nama").bind(kelas)
    : db.prepare("SELECT nisn, nama, kelas FROM siswa ORDER BY kelas, nama");
  const res = await stmt.all();
  return { ok: true, siswa: res.results };
}

/* =========================================================
   SISI SISWA - login, kerjakan ujian
========================================================= */
function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function verifyPeserta(db, peserta_id, kode_akses) {
  const p = await db.prepare("SELECT * FROM peserta_ujian WHERE id = ?").bind(peserta_id).first();
  if (!p || p.kode_akses !== kode_akses) throw new Error("Akses tidak valid, silakan login ulang");
  return p;
}

async function loginSiswa(db, { nisn, token }) {
  const sesi = await db.prepare("SELECT * FROM sesi_ujian WHERE token = ?").bind((token || "").toUpperCase().trim()).first();
  if (!sesi) return { ok: false, error: "Token ujian tidak ditemukan" };
  if (sesi.status === "draft") return { ok: false, error: "Ujian belum dibuka oleh guru" };
  if (sesi.status === "selesai") return { ok: false, error: "Sesi ujian ini sudah ditutup" };

  const siswa = await db.prepare("SELECT * FROM siswa WHERE nisn = ?").bind(nisn).first();
  if (!siswa) return { ok: false, error: "NISN tidak terdaftar" };
  if (siswa.kelas !== sesi.kelas) return { ok: false, error: "Sesi ujian ini bukan untuk kelas " + siswa.kelas };

  let peserta = await db.prepare("SELECT * FROM peserta_ujian WHERE sesi_id = ? AND nisn = ?").bind(sesi.id, nisn).first();
  if (!peserta) {
    const kode_akses = crypto.randomUUID();
    const res = await db.prepare(
      "INSERT INTO peserta_ujian (sesi_id, nisn, status, kode_akses) VALUES (?, ?, 'belum_mulai', ?) RETURNING id"
    ).bind(sesi.id, nisn, kode_akses).first();
    peserta = { id: res.id, status: "belum_mulai", kode_akses, waktu_mulai: null };
  }

  return {
    ok: true,
    peserta_id: peserta.id,
    kode_akses: peserta.kode_akses,
    status: peserta.status,
    nama: siswa.nama,
    kelas: siswa.kelas,
    nama_sesi: sesi.nama_sesi,
    durasi_menit: sesi.durasi_menit,
    waktu_mulai: peserta.waktu_mulai,
  };
}

async function mulaiUjian(db, body) {
  const peserta = await verifyPeserta(db, body.peserta_id, body.kode_akses);
  const sesi = await db.prepare("SELECT * FROM sesi_ujian WHERE id = ?").bind(peserta.sesi_id).first();
  if (sesi.status !== "berjalan") return { ok: false, error: "Sesi ujian belum/tidak sedang berjalan" };

  if (peserta.status === "belum_mulai") {
    const soalRows = await db.prepare(
      `SELECT s.id, s.tipe, s.pilihan_json FROM paket_soal_item i JOIN soal s ON s.id = i.soal_id WHERE i.paket_id = ? ORDER BY i.urutan`
    ).bind(sesi.paket_id).all();

    const urutanAcak = shuffleArray(soalRows.results.map((s) => s.id));
    const inserts = [];
    for (const soal of soalRows.results) {
      let mapping = null;
      if ((soal.tipe === "pg_tunggal" || soal.tipe === "pg_kompleks") && soal.pilihan_json) {
        const pilihan = JSON.parse(soal.pilihan_json);
        const keys = pilihan.map((p) => p.key);
        const shuffledKeys = shuffleArray([...keys]);
        mapping = {};
        keys.forEach((k, i) => { mapping[k] = shuffledKeys[i]; });
      }
      const urutan_tampil = urutanAcak.indexOf(soal.id) + 1;
      inserts.push(
        db.prepare("INSERT INTO peserta_soal_acak (peserta_id, soal_id, urutan_tampil, mapping_pilihan_json) VALUES (?, ?, ?, ?)")
          .bind(peserta.id, soal.id, urutan_tampil, mapping ? JSON.stringify(mapping) : null)
      );
    }
    if (inserts.length) await db.batch(inserts);
    await db.prepare("UPDATE peserta_ujian SET status = 'sedang_mengerjakan', waktu_mulai = datetime('now') WHERE id = ?").bind(peserta.id).run();
  }

  const updated = await db.prepare("SELECT * FROM peserta_ujian WHERE id = ?").bind(peserta.id).first();
  return { ok: true, status: updated.status, waktu_mulai: updated.waktu_mulai, durasi_menit: sesi.durasi_menit };
}

async function getSoalUjian(db, body) {
  const peserta = await verifyPeserta(db, body.peserta_id, body.kode_akses);
  if (peserta.status === "belum_mulai") return { ok: false, error: "Ujian belum dimulai" };

  const rows = await db.prepare(
    `SELECT s.id, s.teks_soal, s.tipe, s.bobot_nilai, s.pilihan_json, a.urutan_tampil, a.mapping_pilihan_json
     FROM peserta_soal_acak a JOIN soal s ON s.id = a.soal_id WHERE a.peserta_id = ? ORDER BY a.urutan_tampil ASC`
  ).bind(peserta.id).all();

  const jawabanRows = await db.prepare("SELECT soal_id, jawaban_dipilih FROM jawaban_siswa WHERE peserta_id = ?").bind(peserta.id).all();
  const jawabanMap = {};
  jawabanRows.results.forEach((j) => { jawabanMap[j.soal_id] = j.jawaban_dipilih ? JSON.parse(j.jawaban_dipilih) : null; });

  const soal = rows.results.map((r) => {
    let pilihanTampil = null;
    const mapping = r.mapping_pilihan_json ? JSON.parse(r.mapping_pilihan_json) : null;
    let jawabanTampil = jawabanMap[r.id];

    if (r.pilihan_json) {
      const pilihanAsli = JSON.parse(r.pilihan_json);
      if (mapping) {
        pilihanTampil = pilihanAsli.map((p) => ({ key: mapping[p.key], teks: p.teks })).sort((a, b) => a.key.localeCompare(b.key));
        if (r.tipe === "pg_tunggal" && jawabanTampil) jawabanTampil = mapping[jawabanTampil];
        if (r.tipe === "pg_kompleks" && jawabanTampil) jawabanTampil = jawabanTampil.map((k) => mapping[k]);
      } else {
        pilihanTampil = pilihanAsli;
      }
    }

    return {
      id: r.id, teks_soal: r.teks_soal, tipe: r.tipe, bobot_nilai: r.bobot_nilai,
      pilihan: pilihanTampil, jawaban_tersimpan: jawabanTampil || null,
    };
  });

  return { ok: true, soal };
}

async function simpanJawaban(db, body) {
  const peserta = await verifyPeserta(db, body.peserta_id, body.kode_akses);
  if (peserta.status !== "sedang_mengerjakan") return { ok: false, error: "Ujian tidak sedang berlangsung" };

  const soal = await db.prepare("SELECT * FROM soal WHERE id = ?").bind(body.soal_id).first();
  if (!soal) return { ok: false, error: "Soal tidak ditemukan" };

  const acak = await db.prepare("SELECT mapping_pilihan_json FROM peserta_soal_acak WHERE peserta_id = ? AND soal_id = ?").bind(peserta.id, body.soal_id).first();
  const mapping = acak && acak.mapping_pilihan_json ? JSON.parse(acak.mapping_pilihan_json) : null;
  const fromShuffled = (k) => (mapping ? Object.keys(mapping).find((key) => mapping[key] === k) || k : k);

  let jawabanAsli = body.jawaban_dipilih;
  let benar = null, nilai_didapat = null, status_koreksi = "otomatis";

  if (soal.tipe === "pg_tunggal") {
    jawabanAsli = fromShuffled(body.jawaban_dipilih);
    const kunci = soal.kunci_jawaban ? JSON.parse(soal.kunci_jawaban) : null;
    benar = jawabanAsli === kunci ? 1 : 0;
    nilai_didapat = benar ? soal.bobot_nilai : 0;
  } else if (soal.tipe === "pg_kompleks") {
    jawabanAsli = (body.jawaban_dipilih || []).map(fromShuffled);
    const kunci = soal.kunci_jawaban ? JSON.parse(soal.kunci_jawaban) : [];
    const kunciSet = new Set(kunci);
    const jawabSet = new Set(jawabanAsli);
    const jumlahBenar = [...jawabSet].filter((k) => kunciSet.has(k)).length;
    const jumlahSalah = [...jawabSet].filter((k) => !kunciSet.has(k)).length;
    const semuaTepat = jumlahBenar === kunci.length && jumlahSalah === 0;
    benar = semuaTepat ? 1 : 0;
    if (soal.mode_penilaian_pgk === "semua_benar") {
      nilai_didapat = semuaTepat ? soal.bobot_nilai : 0;
    } else {
      const skor = kunci.length ? Math.max(0, jumlahBenar - jumlahSalah) / kunci.length : 0;
      nilai_didapat = skor * soal.bobot_nilai;
    }
  } else if (soal.tipe === "isian_singkat") {
    const kunci = soal.kunci_jawaban ? JSON.parse(soal.kunci_jawaban) : [];
    const jawabNorm = String(body.jawaban_dipilih || "").trim().toLowerCase();
    benar = kunci.includes(jawabNorm) ? 1 : 0;
    nilai_didapat = benar ? soal.bobot_nilai : 0;
  } else if (soal.tipe === "menjodohkan") {
    const kunci = soal.kunci_jawaban ? JSON.parse(soal.kunci_jawaban) : {};
    const jawab = body.jawaban_dipilih || {};
    const totalPasangan = Object.keys(kunci).length;
    let jumlahBenar = 0;
    Object.keys(kunci).forEach((k) => { if (jawab[k] === kunci[k]) jumlahBenar++; });
    benar = jumlahBenar === totalPasangan ? 1 : 0;
    nilai_didapat = totalPasangan ? (jumlahBenar / totalPasangan) * soal.bobot_nilai : 0;
  } else if (soal.tipe === "esai") {
    benar = null; nilai_didapat = null; status_koreksi = "menunggu_koreksi";
  }

  await db.prepare(
    `INSERT INTO jawaban_siswa (peserta_id, soal_id, jawaban_dipilih, benar, nilai_didapat, status_koreksi, waktu_jawab)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (peserta_id, soal_id) DO UPDATE SET
       jawaban_dipilih = excluded.jawaban_dipilih, benar = excluded.benar,
       nilai_didapat = excluded.nilai_didapat, status_koreksi = excluded.status_koreksi, waktu_jawab = excluded.waktu_jawab`
  ).bind(peserta.id, body.soal_id, JSON.stringify(jawabanAsli), benar, nilai_didapat, status_koreksi).run();

  return { ok: true };
}

async function hitungNilaiSementara(db, peserta_id) {
  const rows = await db.prepare(
    `SELECT j.nilai_didapat, s.bobot_nilai FROM jawaban_siswa j JOIN soal s ON s.id = j.soal_id WHERE j.peserta_id = ?`
  ).bind(peserta_id).all();
  let totalBobot = 0, totalDidapat = 0;
  rows.results.forEach((r) => { totalBobot += r.bobot_nilai; if (r.nilai_didapat !== null) totalDidapat += r.nilai_didapat; });
  return totalBobot ? (totalDidapat / totalBobot) * 100 : 0;
}

async function submitUjian(db, body) {
  const peserta = await verifyPeserta(db, body.peserta_id, body.kode_akses);
  if (peserta.status === "selesai") return { ok: true };
  const nilaiAkhir = await hitungNilaiSementara(db, peserta.id);
  await db.prepare("UPDATE peserta_ujian SET status = 'selesai', waktu_selesai = datetime('now'), nilai_akhir = ? WHERE id = ?").bind(nilaiAkhir, peserta.id).run();
  return { ok: true };
}

const BATAS_PELANGGARAN = 3;

async function catatPelanggaran(db, body) {
  const peserta = await verifyPeserta(db, body.peserta_id, body.kode_akses);
  if (peserta.status !== "sedang_mengerjakan") return { ok: true, jumlah: 0, batas: BATAS_PELANGGARAN, otomatisSelesai: false };

  await db.prepare("INSERT INTO log_pelanggaran (peserta_id, jenis) VALUES (?, ?)").bind(peserta.id, body.jenis || "keluar_tab").run();
  const count = await db.prepare("SELECT COUNT(*) as n FROM log_pelanggaran WHERE peserta_id = ?").bind(peserta.id).first();

  let otomatisSelesai = false;
  if (count.n >= BATAS_PELANGGARAN) {
    const nilaiAkhir = await hitungNilaiSementara(db, peserta.id);
    await db.prepare("UPDATE peserta_ujian SET status = 'selesai', waktu_selesai = datetime('now'), nilai_akhir = ? WHERE id = ?").bind(nilaiAkhir, peserta.id).run();
    otomatisSelesai = true;
  }
  return { ok: true, jumlah: count.n, batas: BATAS_PELANGGARAN, otomatisSelesai };
}

/* =========================================================
   HASIL & KOREKSI ESAI (guru)
========================================================= */
async function getHasilUjian(db, { sesi_id }) {
  const peserta = await db.prepare(
    `SELECT p.id, p.nisn, s.nama, p.status, p.nilai_akhir, p.waktu_mulai, p.waktu_selesai,
      (SELECT COUNT(*) FROM jawaban_siswa j WHERE j.peserta_id = p.id AND j.status_koreksi = 'menunggu_koreksi') as esai_belum_dikoreksi,
      (SELECT COUNT(*) FROM log_pelanggaran l WHERE l.peserta_id = p.id) as jumlah_pelanggaran
     FROM peserta_ujian p JOIN siswa s ON s.nisn = p.nisn WHERE p.sesi_id = ? ORDER BY s.nama`
  ).bind(sesi_id).all();
  return { ok: true, peserta: peserta.results };
}

async function getJawabanPeserta(db, { peserta_id }) {
  const rows = await db.prepare(
    `SELECT j.soal_id, s.teks_soal, s.tipe, s.bobot_nilai, j.jawaban_dipilih, j.benar, j.nilai_didapat, j.status_koreksi
     FROM jawaban_siswa j JOIN soal s ON s.id = j.soal_id WHERE j.peserta_id = ? ORDER BY j.soal_id`
  ).bind(peserta_id).all();
  return { ok: true, jawaban: rows.results.map((r) => ({ ...r, jawaban_dipilih: r.jawaban_dipilih ? JSON.parse(r.jawaban_dipilih) : null })) };
}

async function koreksiEsai(db, { peserta_id, soal_id, nilai_didapat }) {
  await db.prepare("UPDATE jawaban_siswa SET nilai_didapat = ?, status_koreksi = 'sudah_dikoreksi' WHERE peserta_id = ? AND soal_id = ?").bind(nilai_didapat, peserta_id, soal_id).run();
  const nilaiAkhir = await hitungNilaiSementara(db, peserta_id);
  await db.prepare("UPDATE peserta_ujian SET nilai_akhir = ? WHERE id = ?").bind(nilaiAkhir, peserta_id).run();
  return { ok: true, nilai_akhir: nilaiAkhir };
}

async function resetPeserta(db, { peserta_id }) {
  const peserta = await db.prepare("SELECT * FROM peserta_ujian WHERE id = ?").bind(peserta_id).first();
  if (!peserta) return { ok: false, error: "Peserta tidak ditemukan" };

  await db.prepare("DELETE FROM jawaban_siswa WHERE peserta_id = ?").bind(peserta_id).run();
  await db.prepare("DELETE FROM peserta_soal_acak WHERE peserta_id = ?").bind(peserta_id).run();
  await db.prepare("DELETE FROM log_pelanggaran WHERE peserta_id = ?").bind(peserta_id).run();

  const kode_akses_baru = crypto.randomUUID();
  await db.prepare(
    "UPDATE peserta_ujian SET status = 'belum_mulai', waktu_mulai = NULL, waktu_selesai = NULL, nilai_akhir = NULL, kode_akses = ? WHERE id = ?"
  ).bind(kode_akses_baru, peserta_id).run();

  return { ok: true };
}
