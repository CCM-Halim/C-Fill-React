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
