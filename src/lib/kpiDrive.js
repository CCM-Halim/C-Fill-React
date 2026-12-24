// kpiDrive.js — logika murni penarikan data KPI dari Drive (tanpa jaringan).
//
// Aturan pengguna (2026-12-24):
// 1. Perawatan Mandiri teknisi: personil shift yang mengerjakan perawatan MR
//    pada tanggal itu mendapat poin sejumlah lokasi MR-ECS3 berbeda yang
//    dikerjakan tanggal itu. Contoh: 19 Sep Fadhil/Adib/Alfa mengerjakan
//    K63 dan K59 -> masing-masing 2 poin. Personil diambil dari kolom
//    Personil Pekerja bila ada, selain itu personil shift malam (M/PM)
//    tanggal itu di Shift BIPO (pekerjaan MR window malam).
// 2. Hari kerja + PIC serah terima dari spreadsheet shift khusus
//    (sheet Shift BIPO + PIC Shift), termasuk foreman/deputy.
// 3. Emergency Drill/Corrective/Tambahan/Administrasi tetap manual.
// 4. Data langsung dari Drive per periode Semester 1/2/Tahunan; tidak ada
//    sheet bulan Jul–Des yang dibuat di template. Nilai per periode ditulis
//    ke 6 kolom statistik C:H sebagai "slot": Semester 1 = Jan..Jun,
//    Semester 2 = Jul..Des, Tahunan = pasangan dua bulan
//    (Jan–Feb, Mar–Apr, ..., Nov–Des) dan label kolomnya diganti.
// 5. 46 = total site perawatan MR UPT Halim per bulan; nilai F/DF per bulan
//    = jumlah site berbeda yang selesai dikerjakan bulan itu (maks 46),
//    bisa diubah manual di form, bawaan 46 bila data kosong.
import { parseTanggalJadwal } from './rencanaKerja.js';
import { parsePeriodTags, isFinished } from './jadwalProgress.js';
import { normNama } from './shiftBipo.js';

export const BULAN_SINGKAT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const SITE_PER_BULAN = 46;

/** 6 slot kolom statistik untuk periode. -> [{label, bulan:[idx0..]}] */
export function slotPeriode(periode) {
  if (periode === 'semester-2') {
    return [6, 7, 8, 9, 10, 11].map((b) => ({ label: BULAN_PANJANG[b], bulan: [b] }));
  }
  if (periode === 'tahunan') {
    return [0, 2, 4, 6, 8, 10].map((b) => ({
      label: `${BULAN_SINGKAT[b]}–${BULAN_SINGKAT[b + 1]}`, bulan: [b, b + 1],
    }));
  }
  return [0, 1, 2, 3, 4, 5].map((b) => ({ label: BULAN_PANJANG[b], bulan: [b] }));
}

export function bulanPeriode(periode) {
  return slotPeriode(periode).flatMap((s) => s.bulan);
}

const selTeks = (v) => String(v ?? '').trim();

/** Pisah daftar nama "Alfa, Adib & Fadhil" -> ['Alfa','Adib','Fadhil']. */
export function pisahNama(teks) {
  return selTeks(teks)
    .split(/[,;/&+]|\bdan\b/i)
    .map((s) => s.trim())
    .filter((s) => s && !/^(pic|personil|tim|shift)$/i.test(s));
}

/**
 * Poin perawatan satu bulan.
 * items: hasil parseJadwalItems (+ opsional personilPekerja per item).
 * personilMalam: Map hari(1-31) -> [nama] shift malam tanggal itu.
 * Hanya baris bertag periode (1M/3M/6M/1Y) berstatus Finish yang dihitung.
 * Return { poin: {nama: poin}, situs: jumlah lokasi berbeda selesai,
 *          belumFinish, tanpaPersonil: [tanggal] }
 */
export function poinPerawatanBulan(items, { bulanIdx, tahun, personilMalam = new Map() }) {
  const perTanggal = new Map(); // hari -> {lokasi:Set, personil:Set}
  const situs = new Set();
  let belumFinish = 0;
  for (const it of items || []) {
    if (!parsePeriodTags(it.kegiatan).length) continue;
    const tgl = parseTanggalJadwal(it.tanggal);
    if (!tgl || tgl.getMonth() !== bulanIdx || tgl.getFullYear() !== tahun) continue;
    if (!isFinished(it.status)) { belumFinish += 1; continue; }
    const hari = tgl.getDate();
    if (!perTanggal.has(hari)) perTanggal.set(hari, { lokasi: new Set(), personil: new Set() });
    const h = perTanggal.get(hari);
    h.lokasi.add(normNama(it.lokasi));
    situs.add(normNama(it.lokasi));
    pisahNama(it.personilPekerja).forEach((n) => h.personil.add(n));
  }
  const poin = {};
  const tanpaPersonil = [];
  for (const [hari, h] of [...perTanggal.entries()].sort((a, b) => a[0] - b[0])) {
    const personil = h.personil.size ? [...h.personil] : (personilMalam.get(hari) || []);
    if (!personil.length) { tanpaPersonil.push(hari); continue; }
    for (const nama of personil) poin[nama] = (poin[nama] || 0) + h.lokasi.size;
  }
  return { poin, situs: situs.size, belumFinish, tanpaPersonil };
}

// --- Sheet Shift BIPO -------------------------------------------------------
// Header: baris berisi >=10 sel tanggal "dd/mm". Nama di kolom B (atau A).
// Kode hari kerja: P/S/M/PM (PM = 1 hari) dan Fle (foreman/deputy fleksibel).

function petaKolomTanggal(rows, bulanIdx) {
  const bulan = bulanIdx + 1;
  for (let r = 0; r < (rows || []).length; r++) {
    const row = rows[r] || [];
    const cocok = [];
    let adaTanggal = 0;
    row.forEach((c, kol) => {
      const m = selTeks(c).match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?:\D|$)/);
      if (!m) return;
      adaTanggal += 1;
      if (Number(m[2]) === bulan) cocok.push({ kol, hari: Number(m[1]) });
    });
    if (adaTanggal >= 10 && cocok.length) return { hdr: r, kolom: cocok };
  }
  return null;
}

const LABEL_BUKAN_NAMA = /^(nama|shift|total|ringkasan|libur|pagi|siang|malam|hari|tanggal|nip|contact)/i;

function barisPersonil(rows, hdr) {
  const hasil = [];
  for (let r = hdr + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const nama = selTeks(row[1]) || selTeks(row[0]);
    if (!nama || LABEL_BUKAN_NAMA.test(nama)) continue;
    if (/^\d+$/.test(nama)) continue;
    hasil.push({ nama, row });
  }
  return hasil;
}

export function kodeHariKerja(kode) {
  const k = selTeks(kode).toUpperCase().replace(/[^A-Z]/g, '');
  return /^[PSM]+$/.test(k) || k === 'FLE' || k === 'FLEKSIBEL';
}

export function kodeShiftMalam(kode) {
  const k = selTeks(kode).toUpperCase().replace(/[^A-Z]/g, '');
  return k === 'M' || k === 'PM';
}

/**
 * Baca Shift BIPO satu bulan.
 * Return { hariKerja:{nama:hari}, hariTerjadwal:{nama:hari},
 *          personilMalam:Map hari->[nama], error }
 * hariTerjadwal = tanggal berkode selain L/libur/kosong (dinas terjadwal
 * di Shift BIPO, termasuk cuti/sakit) — penyebut Pengawasan F/DF.
 */
export function bacaShiftBipoBulan(rows, { bulanIdx }) {
  const peta = petaKolomTanggal(rows, bulanIdx);
  if (!peta) {
    return {
      hariKerja: {}, hariTerjadwal: {}, personilMalam: new Map(),
      error: `Baris tanggal ${BULAN_PANJANG[bulanIdx]} tidak ditemukan di sheet Shift BIPO.`,
    };
  }
  const hariKerja = {};
  const hariTerjadwal = {};
  const personilMalam = new Map();
  for (const { nama, row } of barisPersonil(rows, peta.hdr)) {
    const hariHadir = new Set();
    const hariJadwal = new Set();
    for (const { kol, hari } of peta.kolom) {
      const kode = selTeks(row[kol]).toUpperCase();
      if (kode && kode !== 'L' && kode !== 'LIBUR' && kode !== '-') hariJadwal.add(hari);
      if (kodeHariKerja(row[kol])) hariHadir.add(hari);
      if (kodeShiftMalam(row[kol])) {
        if (!personilMalam.has(hari)) personilMalam.set(hari, []);
        personilMalam.get(hari).push(nama);
      }
    }
    if (hariHadir.size) hariKerja[nama] = (hariKerja[nama] || 0) + hariHadir.size;
    if (hariJadwal.size) hariTerjadwal[nama] = (hariTerjadwal[nama] || 0) + hariJadwal.size;
  }
  return { hariKerja, hariTerjadwal, personilMalam, error: null };
}

// --- Sheet PIC Shift --------------------------------------------------------
// Dua tata letak yang didukung:
// A) Matriks: header tanggal dd/mm, nama per baris, sel terisi = PIC hari itu.
// B) Daftar: tiap baris ada sel tanggal + sel nama PIC (boleh beberapa kolom
//    Shift Pagi/Siang/Malam, boleh daftar dipisah koma). Nama dihitung sekali
//    per baris/tanggal.

function tanggalDariSel(teks, bulanIdx, tahun) {
  const s = selTeks(teks);
  let m = s.match(/^(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?:\s*[/\-.]\s*(\d{2,4}))?/);
  if (m && Number(m[2]) === bulanIdx + 1 && (!m[3] || Number(m[3]) === tahun || Number(m[3]) === tahun % 100)) {
    return Number(m[1]);
  }
  const tgl = parseTanggalJadwal(s);
  if (tgl && tgl.getMonth() === bulanIdx && tgl.getFullYear() === tahun) return tgl.getDate();
  return null;
}

export function hitungPicBulan(rows, { bulanIdx, tahun }) {
  const pic = {};
  const tambah = (nama) => { pic[nama] = (pic[nama] || 0) + 1; };

  const peta = petaKolomTanggal(rows, bulanIdx);
  if (peta) { // mode matriks
    for (const { nama, row } of barisPersonil(rows, peta.hdr)) {
      const hariPic = new Set();
      for (const { kol, hari } of peta.kolom) {
        const isi = selTeks(row[kol]).toUpperCase();
        if (isi && !['L', 'C', '-', 'LIBUR', 'CUTI'].includes(isi)) hariPic.add(hari);
      }
      if (hariPic.size) pic[nama] = (pic[nama] || 0) + hariPic.size;
    }
    if (Object.keys(pic).length) return { pic, mode: 'matriks' };
  }

  for (const row of rows || []) { // mode daftar per tanggal
    let hari = null;
    const namaBaris = new Set();
    (row || []).forEach((c) => {
      const s = selTeks(c);
      if (!s) return;
      if (hari === null) {
        const h = tanggalDariSel(s, bulanIdx, tahun);
        if (h !== null) { hari = h; return; }
      }
      if (/^\d+$/.test(s) || LABEL_BUKAN_NAMA.test(s)) return;
      if (/^(pagi|siang|malam|shift.*|hari.*|tanggal.*)$/i.test(s)) return;
      pisahNama(s).forEach((n) => { if (!/^\d+$/.test(n)) namaBaris.add(n); });
    });
    if (hari !== null) namaBaris.forEach(tambah);
  }
  return { pic, mode: Object.keys(pic).length ? 'daftar' : null };
}

// --- Pencocokan nama sumber -> roster template ------------------------------
// roster: [{kunci, nama, panggilan}] kunci 'foreman'|'deputy'|indeks teknisi.

export function cocokkanNamaSumber(namaSumber, roster) {
  const n = normNama(namaSumber);
  if (!n) return null;
  const persis = roster.filter((r) =>
    normNama(r.nama) === n || normNama(r.panggilan) === n);
  if (persis.length === 1) return persis[0].kunci;
  // Nama panggilan muncul sebagai kata di nama sumber / sebaliknya, harus unik.
  const kata = roster.filter((r) => {
    const p = normNama(r.panggilan);
    return p && p.length >= 3 && (n.includes(p) || p.includes(n));
  });
  if (kata.length === 1) return kata[0].kunci;
  const awal = roster.filter((r) =>
    normNama(r.nama).startsWith(n) || n.startsWith(normNama(r.nama)));
  return awal.length === 1 ? awal[0].kunci : null;
}

/** Semua nama sumber dari hasil Drive + pemetaan bawaannya. */
export function daftarNamaSumber(hasil, roster) {
  const nama = new Set();
  for (const metrik of ['perawatan', 'instrumen', 'hariKerja', 'hariTerjadwal', 'pic']) {
    Object.keys(hasil?.[metrik] || {}).forEach((n) => nama.add(n));
  }
  return [...nama].sort().map((n) => ({
    nama: n, kunci: cocokkanNamaSumber(n, roster),
  }));
}

/**
 * Gabungkan hasil Drive per nama sumber menjadi nilai per roster memakai
 * pemetaan {namaSumber: kunci|'abaikan'}. Nilai per slot [6].
 */
export function gabungHasilDrive(hasil, pemetaan, roster) {
  const kosong = () => [0, 0, 0, 0, 0, 0];
  const per = {};
  roster.forEach((r) => {
    per[r.kunci] = { perawatan: kosong(), instrumen: kosong(), hariKerja: kosong(), hariTerjadwal: kosong(), pic: kosong() };
  });
  for (const metrik of ['perawatan', 'instrumen', 'hariKerja', 'hariTerjadwal', 'pic']) {
    for (const [nama, slot] of Object.entries(hasil?.[metrik] || {})) {
      const kunci = pemetaan?.[nama];
      if (kunci == null || kunci === 'abaikan' || !per[kunci]) continue;
      (slot || []).slice(0, 6).forEach((v, i) => { per[kunci][metrik][i] += Number(v) || 0; });
    }
  }
  return per;
}

export const totalSlot = (slot) => (slot || []).reduce((a, v) => a + (Number(v) || 0), 0);
