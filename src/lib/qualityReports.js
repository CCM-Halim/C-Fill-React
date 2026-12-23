/**
 * qualityReports.js — logika murni (tanpa jaringan / library Excel) untuk fitur
 * Quality Reports (ECD 1 tahunan). Tiap sheet bernomor ("1. ...", "128. ...") berisi
 * tabel perangkat per lokasi: kolom D-H = hasil pemeriksaan (Good / Not Good),
 * I = tanggal pemeriksaan, K = Qualified / Not Qualified.
 *
 * ATURAN (divalidasi dengan data 2026, Juli-September):
 *   1. Tanggal pemeriksaan (kolom I) diturunkan dari sheet "Jadwal Kunjungan MR":
 *      kunjungan yang bertag 3M (1Y selalu disertai 6M dan 3M, 6M selalu disertai 3M,
 *      jadi cukup cek tag 3M).
 *   2. Kunjungan shift malam (mulai 22:00 atau lebih) dicatat tanggal berikutnya (+1 hari).
 *   3. Hasil D-H dan K diputuskan manual lewat form. Bawaan K: ada "Not Good" -> Not Qualified.
 *   4. Hanya baris yang tanggal lamanya jatuh di kuartal laporan tahun sebelumnya yang
 *      diproses. Baris lain (mis. Oktober) dan baris kosong tidak disentuh.
 */
import { parseTanggalJadwal, menitDariJam } from './rencanaKerja.js';
import { parsePeriodTags, isFinished } from './jadwalProgress.js';

/** Kuartal laporan: Juli-September (bulan 0-based). */
export const KUARTAL_DEFAULT = { bulanAwal: 6, bulanAkhir: 8 };
export const BATAS_SHIFT_MALAM_MENIT = 22 * 60;

export const NILAI_PERIKSA = ['Good', 'Not Good'];
export const NILAI_KUALIFIKASI = ['Qualified', 'Not Qualified'];

/** "K34 + 575", "DK56+100", "K007+741" -> meter (34575) atau null. */
export function kmMeter(teks) {
  const m = String(teks || '').match(/K\s*(\d{1,3})\s*\+\s*(\d{3})/i);
  return m ? Number(m[1]) * 1000 + Number(m[2]) : null;
}

function tambahHari(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Tanggal yang dicatat di laporan untuk sebuah kunjungan (+1 hari kalau mulai >= 22:00). */
export function tanggalLaporan(tanggal, jamTeks) {
  return menitDariJam(jamTeks) >= BATAS_SHIFT_MALAM_MENIT && menitDariJam(jamTeks) !== 9999
    ? tambahHari(tanggal, 1)
    : tanggal;
}

export function kunciTanggal(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Bawaan kolom K dari D-H: ada satu saja "Not Good" -> Not Qualified. */
export function kualifikasiBawaan(hasil) {
  return (hasil || []).some((v) => String(v || '').trim().toLowerCase() === 'not good')
    ? 'Not Qualified'
    : 'Qualified';
}

/**
 * Kunjungan dari baris mentah jadwal (range B3:O120 seperti Dashboard):
 * idx 0 B tanggal, 1 C jam, 2 D lokasi, 3 E kegiatan (tag), 8 J status.
 * Hanya baris bertag 3M yang diambil (itu kunjungan yang menjadi dasar laporan).
 * Return [{ tanggal, tanggalLaporan, jam, lokasi, tag, selesai, meter, cctv }]
 */
export function bacaKunjungan(rows) {
  const hasil = [];
  for (const r of rows || []) {
    const lokasi = String((r && r[2]) ?? '').trim();
    const tag = parsePeriodTags(String((r && r[3]) ?? ''));
    if (!lokasi || !tag.includes('3M')) continue;
    const tanggal = parseTanggalJadwal(String((r && r[0]) ?? ''));
    if (!tanggal) continue;
    const jam = String((r && r[1]) ?? '').trim();
    const cctv = /cctv/i.test(lokasi);
    hasil.push({
      tanggal,
      tanggalLaporan: tanggalLaporan(tanggal, jam),
      jam,
      lokasi,
      tag,
      selesai: isFinished(String((r && r[8]) ?? '')),
      cctv,
      meter: cctv ? null : kmMeter(lokasi),
      // Baris CCTV: "Lihat sheet Jadwal Perawatan CCTV (Emergency Stairs K7)" -> K7 = 7000 m
      meterCctv: cctv ? [...lokasi.matchAll(/K\s*(\d{1,3})(?!\s*\+)/gi)].map((m) => Number(m[1]) * 1000) : [],
    });
  }
  return hasil;
}

/**
 * Aturan nama lokasi tanpa nomor KM -> nomor KM kunjungan MR di area itu.
 * Urutan penting (yang spesifik dulu).
 */
const ATURAN_NAMA = [
  [/gardu traksi halim|halim traction|halim.*traction/i, 12075],
  [/20\s?kv.*halim|halim.*20\s?kv|distribusi halim|halim.*distribus/i, 215],
  [/halim/i, 316],
  [/20.*(kv|千伏).*karawang|karawang.*20\s?kv|substation karawang/i, 41676],
  [/conference.*karawang|stasiun karawang|ruang operasi stasiun karawang|ccr karawang|passenger transport.*karawang|karawang.*station building/i, 41475],
  [/karawang/i, 41607],
];

const RE_CCTV_LAPORAN = /kereta cepat|penyelamatan jembatan|pintu (masuk|keluar)|tenggorokan|\[(zoom|outdoor)/i;

/** Bila satu lokasi punya lebih dari satu kunjungan 3M di kuartal, dipakai yang TERAKHIR. */
function paling(awal, daftar) {
  return daftar.length ? daftar.reduce((a, b) => (b.tanggalLaporan > a.tanggalLaporan ? b : a)) : awal;
}

/**
 * Tanggal pemeriksaan baru untuk satu baris laporan.
 *   lokasi = isi kolom C baris itu; kunjungan = hasil bacaKunjungan (semua bulan kuartal);
 *   namaSheet = nama sheet baris itu (sheet CCTV / Video Pole diperlakukan sebagai kamera).
 * Return { tanggal: Date|null, sumber, kunjungan|null, perkiraan: boolean }
 *   perkiraan=true artinya lokasi tidak punya kunjungan sendiri (titik kabel, nama area):
 *   dipasangkan ke kunjungan terdekat, sebaiknya dicek di form.
 */
export function cariTanggal(lokasi, kunjungan, namaSheet = '') {
  const teks = String(lokasi || '').replace(/\s+/g, ' ').trim();
  const meter = kmMeter(teks);
  const mr = kunjungan.filter((k) => !k.cctv);
  const mrKm = mr.filter((k) => k.meter !== null);
  const cctv = kunjungan.filter((k) => k.cctv);
  const hasil = (k, sumber, perkiraan = false) => ({ tanggal: k ? k.tanggalLaporan : null, sumber, kunjungan: k || null, perkiraan });

  // 1. Kamera CCTV ("Kereta Cepat Jakarta-Bandung K007+741 ..."). Tanggalnya mengikuti
  //    kunjungan di lokasi yang sama; kalau kamera itu bukan di lokasi kunjungan (tangga darurat,
  //    jembatan), dipakai baris "Jadwal Perawatan CCTV" di jadwal MR.
  if (RE_CCTV_LAPORAN.test(teks) || /cctv|video pole/i.test(namaSheet)) {
    if (meter !== null) {
      const persis = mrKm.filter((k) => k.meter === meter);
      if (persis.length) return hasil(paling(null, persis), 'CCTV di lokasi kunjungan');
    }
    const terowongan = teks.match(/terowongan\s*(?:no\.?\s*)?(\d+(?:-\d+)?)/i) || teks.match(/(\d+-\d+)\s+pintu/i);
    if (terowongan) {
      const re = new RegExp(`tunnel\\s*${terowongan[1]}\\b`, 'i');
      const c = cctv.filter((k) => re.test(k.lokasi));
      if (c.length) return hasil(paling(null, c), 'CCTV terowongan');
      const m = mr.filter((k) => re.test(k.lokasi));
      if (m.length) {
        // kunjungan terowongan itu yang KM-nya paling dekat dengan kamera (masuk / tengah / keluar)
        const dekat = meter !== null && m.some((k) => k.meter !== null)
          ? m.filter((k) => k.meter !== null).reduce((a, b) => (Math.abs(b.meter - meter) < Math.abs(a.meter - meter) ? b : a))
          : paling(null, m);
        return hasil(dekat, 'CCTV terowongan (kunjungan MR)', true);
      }
    }
    if (/halim/i.test(teks) && (meter === null || meter < 1000)) {
      const c = cctv.filter((k) => /halim station/i.test(k.lokasi));
      if (c.length) return hasil(paling(null, c), 'CCTV stasiun Halim');
    }
    if (/karawang/i.test(teks) && meter !== null && meter >= 40000 && meter <= 42500) {
      const c = cctv.filter((k) => /karawang station/i.test(k.lokasi));
      if (c.length) return hasil(paling(null, c), 'CCTV stasiun Karawang');
    }
    if (meter !== null) {
      let terbaik = null;
      let jarak = Infinity;
      for (const k of cctv) {
        for (const m of k.meterCctv) {
          const j = Math.abs(m - meter);
          if (j < jarak || (j === jarak && k.tanggalLaporan > terbaik.tanggalLaporan)) { jarak = j; terbaik = k; }
        }
      }
      if (terbaik && jarak <= 1500) return hasil(terbaik, 'CCTV KM terdekat', jarak > 0);
    }
    return { tanggal: null, sumber: 'CCTV tidak ditemukan', kunjungan: null, perkiraan: false };
  }

  // 2. Lokasi dengan nomor KM.
  if (meter !== null) {
    const persis = mrKm.filter((k) => k.meter === meter);
    if (persis.length) return hasil(paling(null, persis), 'KM sama');
    if (mrKm.length) {
      let terbaik = null;
      let jarak = Infinity;
      for (const k of mrKm) {
        const j = Math.abs(k.meter - meter);
        if (j < jarak || (j === jarak && k.tanggalLaporan > terbaik.tanggalLaporan)) { jarak = j; terbaik = k; }
      }
      return hasil(terbaik, 'KM terdekat', true);
    }
  }

  // 3. Terowongan No. N (perangkat repeater).
  const tw = teks.match(/terowongan\s*(?:no\.?\s*)?(\d+(?:-\d+)?)/i);
  if (tw) {
    const c = mr.filter((k) => new RegExp(`tunnel\\s*${tw[1]}\\b`, 'i').test(k.lokasi));
    if (c.length) return hasil(paling(null, c), 'terowongan', true);
  }

  // 4. Nama area tanpa KM (Halim / Karawang).
  for (const [re, km] of ATURAN_NAMA) {
    if (re.test(teks)) {
      const c = mrKm.filter((k) => k.meter === km);
      if (c.length) return hasil(paling(null, c), 'nama area', true);
    }
  }
  return { tanggal: null, sumber: 'tidak ditemukan', kunjungan: null, perkiraan: false };
}

/**
 * Baris laporan yang perlu diperbarui untuk tahun baru: tanggal lamanya (kolom I)
 * jatuh di kuartal laporan tahun sebelumnya. Baris tanpa tanggal, atau bertanggal di luar
 * kuartal (mis. Oktober), tidak disentuh.
 *   baris = [{ sheet, row, lokasi, tanggal: Date|null, ... }]
 */
export function barisTarget(baris, tahunBaru, kuartal = KUARTAL_DEFAULT) {
  const awal = new Date(tahunBaru - 1, kuartal.bulanAwal, 1);
  const akhir = new Date(tahunBaru - 1, kuartal.bulanAkhir + 1, 0, 23, 59, 59);
  return baris.filter((b) => b.tanggal && b.tanggal >= awal && b.tanggal <= akhir);
}

// ---------------------------------------------------------------------------
// Struktur workbook (dipakai qualityExcel.js dan form)
// ---------------------------------------------------------------------------
export const KUARTAL = { awal: 7, akhir: 9 }; // Juli-September (bulan 1-based)
export const KOLOM_HASIL = ['D', 'E', 'F', 'G', 'H'];
export const NILAI_HASIL = NILAI_PERIKSA;
export const NILAI_K = NILAI_KUALIFIKASI;

/** "ECD 1 (2026)" -> "ECD 1 (2027)" dst. */
export const namaSheetEcd = (tahun) => `ECD 1 (${tahun})`;

/** Nama file hasil, mis. "HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-2027.xlsx". */
export const namaFileQuality = (tahun) =>
  `HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-${tahun}.xlsx`;

/**
 * Kenali workbook Quality Reports dari nama file Drive. Nama di Drive nyata
 * sering tidak persis pola hasil aplikasi: spasi menggantikan garis bawah,
 * tahun dipisah spasi/garis bawah/kurung, ada akhiran " (1)" atau " - Copy",
 * ekstensi hilang karena terkonversi jadi Google Sheets, atau tahunnya hanya
 * ada di nama folder tahunnya. Semua bentuk itu diterima; yang wajib ada
 * adalah kata "quality" plus penanda summary/analysis/report/ECD, dan tahun
 * 20xx (dari nama file, atau dari folder tahun bila nama file tak bertahun).
 * Return { tahun, skor } (skor = kemiripan dengan nama baku, untuk memilih
 * di antara kandidat setahun) atau null bila bukan workbook Quality Reports.
 */
export function kenaliWorkbookQuality(entry) {
  if (!entry || entry.trashed) return null;
  if (entry.mimeType === 'application/vnd.google-apps.folder') return null;
  const nama = String(entry.name || '').trim();
  if (!nama) return null;
  // Hanya format yang bisa dibaca exceljs: .xlsx/.xlsm, atau tanpa ekstensi
  // (Google Sheets hasil konversi; diunduh lewat export xlsx).
  if (/\.[a-z0-9]{2,5}$/i.test(nama) && !/\.xlsx?m?$/i.test(nama)) return null;
  if (/\.xls$/i.test(nama)) return null; // format lama, exceljs tidak bisa membaca

  const inti = nama.replace(/\.xlsx?m?$/i, '').toLowerCase();
  const kata = inti.split(/[^a-z0-9]+/).filter(Boolean);
  const ada = (w) => kata.includes(w);

  let skor = 0;
  if (ada('quality') && ada('analysis') && ada('summary')) skor = 100;
  else if (ada('quality') && ada('summary')) skor = 90;
  else if (ada('quality') && ada('analysis')) skor = 80;
  else if (ada('quality') && (ada('ecd') || ada('ecd1'))) skor = 70;
  else if (ada('quality') && (ada('report') || ada('reports'))) skor = 60;
  else if (/^20\d\d$/.test(inti.trim())) skor = 10; // "2025.xlsx" di folder Quality Reports
  else return null;
  if (/\(\d{1,2}\)\s*$/.test(inti) || /\bcopy\b/.test(inti)) skor -= 5; // salinan kalah dari aslinya

  // Tahun: utamakan tahun sesudah kata "summary" (pola baku), selain itu
  // tahun terakhir di nama, terakhir tahun folder tempat file berada.
  const tahunDiNama = [...inti.matchAll(/(?<![0-9])(20\d\d)(?![0-9])/g)].map((m) => ({ tahun: Number(m[1]), pos: m.index }));
  let tahun = null;
  if (tahunDiNama.length) {
    const posSummary = inti.lastIndexOf('summary');
    const sesudah = tahunDiNama.filter((t) => t.pos > posSummary);
    tahun = (sesudah[0] || tahunDiNama[tahunDiNama.length - 1]).tahun;
  } else if (entry.tahunFolder) {
    tahun = Number(entry.tahunFolder);
    skor -= 10;
  }
  if (!tahun) return null;
  return { tahun, skor };
}

/**
 * Pilih workbook sumber dari daftar entry Drive (folder induk + subfolder,
 * entry boleh membawa tahunFolder). Urutan pilihan:
 *   1. tahun sebelum tahun laporan, yang terbaru (kasus normal);
 *   2. tahun yang sama dengan tahun laporan (mis. mengisi ulang tahun
 *      berjalan) — dipakai dengan peringatan;
 *   3. hanya ada tahun sesudahnya — yang paling dekat, dengan peringatan.
 * Jadi selama ada workbook Quality Reports bertahun berapa pun, proses tidak
 * berhenti total; peringatan menjelaskan tahun sumber yang dipakai.
 * Return { id, nama, tahun, peringatan } atau null.
 */
export function pilihSumberQuality(entries, tahunBaru) {
  const kandidat = [];
  const lihat = new Set();
  for (const e of entries || []) {
    if (!e || !e.id || lihat.has(e.id)) continue;
    lihat.add(e.id);
    const k = kenaliWorkbookQuality(e);
    if (k) kandidat.push({ id: e.id, nama: e.name, tahun: k.tahun, skor: k.skor, diubah: e.modifiedTime || '' });
  }
  if (!kandidat.length) return null;

  const tingkat = (k) => (k.tahun < tahunBaru ? 0 : k.tahun === tahunBaru ? 1 : 2);
  kandidat.sort((a, b) => {
    if (tingkat(a) !== tingkat(b)) return tingkat(a) - tingkat(b);
    // Tahun lampau: terbaru dulu. Tahun mendatang: terdekat dulu.
    if (a.tahun !== b.tahun) return tingkat(a) === 2 ? a.tahun - b.tahun : b.tahun - a.tahun;
    if (a.skor !== b.skor) return b.skor - a.skor;
    return String(b.diubah).localeCompare(String(a.diubah));
  });
  const p = kandidat[0];
  let peringatan = null;
  if (p.tahun === tahunBaru) {
    peringatan = `Workbook tahun sebelum ${tahunBaru} tidak ditemukan, jadi yang dipakai workbook tahun ${p.tahun} ("${p.nama}"). ` +
      'Periksa baris yang terisi: tanggal lama di kuartal Juli-September tahun ini akan diperbarui dari jadwal.';
  } else if (p.tahun > tahunBaru) {
    peringatan = `Workbook tahun sebelum ${tahunBaru} tidak ditemukan, jadi yang dipakai workbook tahun ${p.tahun} ("${p.nama}") yang lebih baru dari tahun laporan. ` +
      'Periksa isinya baik-baik sebelum menyimpan hasil.';
  }
  return { id: p.id, nama: p.nama, tahun: p.tahun, peringatan };
}

/** Tahun sumber = tahun yang paling sering muncul pada tanggal kuartal Juli-September. */
export function tahunSumber(barisSemua) {
  const hitung = new Map();
  for (const b of barisSemua) {
    if (!b.tanggal) continue;
    const m = b.tanggal.getUTCMonth() + 1;
    if (m >= KUARTAL.awal && m <= KUARTAL.akhir) {
      const th = b.tanggal.getUTCFullYear();
      hitung.set(th, (hitung.get(th) || 0) + 1);
    }
  }
  let terbaik = null;
  for (const [th, n] of hitung) if (!terbaik || n > terbaik.n) terbaik = { th, n };
  return terbaik ? terbaik.th : null;
}

/** Baris yang diperbarui: tanggalnya di kuartal tahun sumber. Baris lain tidak disentuh. */
export function pilihBarisTarget(barisSemua, tahun) {
  return barisSemua.filter((b) => {
    if (!b.tanggal) return false;
    const m = b.tanggal.getUTCMonth() + 1;
    return b.tanggal.getUTCFullYear() === tahun && m >= KUARTAL.awal && m <= KUARTAL.akhir;
  });
}

/**
 * Isian awal untuk form. D-H bawaan "Good" (hanya kolom yang memang berisi Good/Not Good di
 * template), K mengikuti aturan, tanggal = saran dari jadwal (bisa diubah di form).
 * Return { [`${sheet}|${row}`]: { tanggal, sumber, perkiraan, dh: {D:'Good',...}, k, tahunLalu } }
 */
export function isianAwal(target, kunjungan, tahunBaru) {
  const aktif = kunjungan.filter((k) => k.selesai);
  const out = {};
  for (const b of target) {
    const dh = {};
    for (const kol of KOLOM_HASIL) if (NILAI_HASIL.includes(b.dh[kol])) dh[kol] = 'Good';
    const t = cariTanggal(b.lokasi, aktif, b.sheet);
    out[`${b.sheet}|${b.row}`] = {
      tanggal: t.tanggal ? kunciTanggal(t.tanggal) : null,
      sumber: t.sumber,
      perkiraan: !!t.perkiraan,
      dh,
      k: kualifikasiBawaan(Object.values(dh)),
      tahunLalu: { dh: b.dh, k: b.k },
    };
  }
  return out;
}
