/**
 * laporanBulanan.js — logika murni (tanpa jaringan) untuk Laporan Bulanan
 * UPT CCM Halim. Template acuan: Laporan_Bulanan_UPT_CCM_Halim_November_2026.docx
 *
 * Sumber data per bagian (keputusan pengguna 21 Des 2026):
 *   - Progres pekerjaan      : Jadwal Kunjungan MR bulan laporan (tag 1M/3M/6M/1Y)
 *   - Down Grade C3          : dikosongkan (ranah UPT lain)
 *   - Gangguan               : Log Book Gangguan (Open lama terakumulasi + bulan laporan)
 *   - Perintah kerja (CP)    : PDF di folder Drive CP (No urut & pekerjaan),
 *                              jumlah personil dari shift malam Shift BIPO dan
 *                              lokasi dari Jadwal Kunjungan MR tanggal CP itu
 *   - Pekerjaan luar rencana : baris Jadwal Kunjungan MR tanpa tag 1M/3M/6M/1Y
 *   - Kondisi personel       : sheet "Shift BIPO" di spreadsheet jadwal yang sama
 *   - Tegalluar & NMC        : baris tabel progres dibiarkan kosong
 */
import { computePeriodProgress, parsePeriodTags, isFinished, PERIODS } from './jadwalProgress.js';
import { parseTanggalJadwal, sameDay } from './rencanaKerja.js';
import { STATUS, STATUS_LABEL, parseTanggal } from './gangguanLog.js';
import { personilPadaShift, petaShiftBipoRows, labelTotalShiftBipo } from './shiftBipo.js';

export const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export const LABEL_PERIODE = { '1M': 'Bulanan', '3M': '3 Bulanan', '6M': '6 Bulanan', '1Y': 'Tahunan' };

export const KONDISI_UMUM_BAWAAN = 'Kondisi peralatan communication secara umum normal, tidak ada kerusakan.';

export const KENDALA_BAWAAN = [
  'Akses pintu darurat K78 dipenuhi rumput gajah yang tebal. Posisi tanah curam sehingga tim CCM Halim sulit untuk memotongnya.',
  'CCTV outlet tunnel 4 terhalang oleh rumput. Sudah dilakukan preventif dengan memotong rumput, tetapi karena rumput yang tebal dan ruang gerak terbatas menjadikan kendala bagi tim CCM Halim',
  'Perlu mesin pemotong rumput bertenaga motor',
];

export const RENCANA_BULAN_DEPAN_BAWAAN = [
  'Rencana perawatan rutin',
  'Memperkuat pelatihan teknis seluruh personel',
  'Memperkuat pelatihan tanggap darurat seluruh personel',
  'Memperkuat koordinasi dengan Biro lainnya untuk penanganan gangguan diluar Telekomunikasi',
];

export function namaFileLaporan(bulanIdx, tahun) {
  return `Laporan_Bulanan_UPT_CCM_Halim_${BULAN_ID[bulanIdx]}_${tahun}.docx`;
}

/** Tanggal terakhir bulan laporan (untuk tanda tangan). */
export function tanggalAkhirBulan(bulanIdx, tahun) {
  return new Date(tahun, bulanIdx + 1, 0);
}

/** Date -> "30 November 2026". */
export function formatTanggalPanjang(d) {
  return `${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`;
}

/** {day,month,year} | Date -> "08/02/2026"; null -> "-". */
export function formatTanggalSingkat(t) {
  if (!t) return '-';
  const d = t instanceof Date
    ? { day: t.getDate(), month: t.getMonth() + 1, year: t.getFullYear() }
    : t;
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.day)}/${p(d.month)}/${d.year}`;
}

/**
 * Tabel progres Halim dari item jadwal (hasil parseJadwalItems).
 * Format sel template "Rencana/Realisasi" (mis. 46/46): rencana = total baris
 * bertag periode itu, realisasi = yang Status Kegiatan-nya Finish. Satu baris
 * multi-tag (mis. "1M, 3M, 6M") dihitung di tiap periode, sama seperti
 * computePeriodProgress / Dashboard. Persen keseluruhan = total realisasi /
 * total rencana semua periode.
 */
export function ringkasProgress(items) {
  const breakdown = computePeriodProgress([...(items || [])]);
  const perPeriode = {};
  let totalRencana = 0;
  let totalRealisasi = 0;
  for (const p of PERIODS) {
    const rencana = breakdown[p].total;
    const realisasi = breakdown[p].finished;
    perPeriode[p] = { rencana, realisasi, teks: `${rencana}/${realisasi}` };
    totalRencana += rencana;
    totalRealisasi += realisasi;
  }
  const persen = totalRencana > 0 ? Math.round((totalRealisasi / totalRencana) * 100) : 0;
  return { perPeriode, totalRencana, totalRealisasi, persen };
}

export function kalimatProgress(bulanIdx, tahun, persen) {
  return `Status pekerjaan di Biro Communication bulan ${BULAN_ID[bulanIdx]} ${tahun} ` +
    `Telah diselesaikan dengan tingkat penyelesaian ${persen}%.`;
}

/**
 * Pekerjaan di luar rencana: baris jadwal bulan laporan yang Kegiatan-nya
 * tidak memuat tag 1M/3M/6M/1Y (kosong atau teks lain). Baris yang tanggalnya
 * tidak terbaca / di luar bulan laporan tidak dimasukkan, tapi dilaporkan
 * sebagai peringatan supaya tidak hilang diam-diam.
 */
export function pekerjaanLuarRencana(items, { bulanIdx, tahun }) {
  const daftar = [];
  const peringatan = [];
  for (const it of items || []) {
    if (parsePeriodTags(it.kegiatan).length > 0) continue;
    const detail = String(it.detail || '').trim();
    const kegiatan = String(it.kegiatan || '').trim();
    if (!detail && !kegiatan) continue; // baris lokasi saja, bukan pekerjaan
    const tanggal = parseTanggalJadwal(it.tanggal);
    if (!tanggal) {
      peringatan.push(`Pekerjaan luar rencana di ${it.lokasi} tanggalnya tidak terbaca ("${it.tanggal || ''}"), tidak dimasukkan.`);
      continue;
    }
    if (tanggal.getMonth() !== bulanIdx || tanggal.getFullYear() !== tahun) continue;
    daftar.push({
      tanggal,
      detail: detail || kegiatan,
      lokasi: it.lokasi,
      kegiatan,
      status: it.status,
      selesai: isFinished(it.status),
      catatan: String(it.keterangan || '').trim() ||
        (isFinished(it.status) ? 'pekerjaan dilakukan dengan baik' : ''),
    });
  }
  daftar.sort((a, b) => a.tanggal - b.tanggal || String(a.lokasi).localeCompare(String(b.lokasi)));
  return { daftar, peringatan };
}

/**
 * Kehadiran personel dari sheet Shift BIPO (rows mulai kolom A, sama seperti
 * personilBertugas). Kode: P/S/M/PM (dan gabungan huruf P/S/M lain) = hadir,
 * C = cuti, SK / "Sakit" = sakit, L = libur (tidak dihitung). Kode lain yang
 * tidak dikenal dikumpulkan sebagai peringatan. Yang dihitung jumlah TANGGAL
 * berbeda per orang di bulan laporan (PM tetap 1 hari hadir).
 */
export function hitungKehadiran(rows, { bulanIdx, tahun }) {
  const bulan = bulanIdx + 1;
  const { hdr, kolomNama } = petaShiftBipoRows(rows);
  let kolomTanggal = []; // [{kol, hari}]
  if (hdr >= 0) {
    (rows[hdr] || []).forEach((c, kol) => {
      const teks = String(c || '').trim();
      const m = teks.match(/^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\D|$)/);
      const iso = teks.match(/^20\d{2}-(\d{1,2})-(\d{1,2})/);
      if (m && Number(m[2]) === bulan) kolomTanggal.push({ kol, hari: Number(m[1]) });
      else if (iso && Number(iso[1]) === bulan) kolomTanggal.push({ kol, hari: Number(iso[2]) });
    });
    if (!kolomTanggal.length) {
      return { daftar: [], peringatan: [], error: `Baris tanggal bulan ${BULAN_ID[bulanIdx]} tidak ditemukan di sheet Shift BIPO.` };
    }
  }
  if (hdr < 0) {
    return { daftar: [], peringatan: [], error: `Baris tanggal bulan ${BULAN_ID[bulanIdx]} tidak ditemukan di sheet Shift BIPO.` };
  }

  const daftar = [];
  const kodeAsing = new Set();
  for (let r = hdr + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const nama = String(row[kolomNama] || '').trim();
    if (!nama || labelTotalShiftBipo(nama)) break;
    const hadir = new Set();
    const cuti = new Set();
    const sakit = new Set();
    for (const { kol, hari } of kolomTanggal) {
      const mentah = String(row[kol] || '').trim().toUpperCase();
      if (!mentah) continue;
      const kode = mentah.replace(/[^A-Z]/g, '');
      if (/^[PSM]+$/.test(kode)) hadir.add(hari);
      else if (kode === 'C' || kode === 'CUTI') cuti.add(hari);
      else if (kode === 'SK' || kode === 'SAKIT') sakit.add(hari);
      else if (kode === 'L' || kode === 'LIBUR') { /* libur: tidak dihitung */ }
      else kodeAsing.add(mentah);
    }
    daftar.push({ nama, upt: 'Halim', hadir: hadir.size, cuti: cuti.size, sakit: sakit.size });
  }
  const peringatan = kodeAsing.size
    ? [`Kode Shift BIPO tidak dikenal (tidak dihitung hadir/cuti/sakit): ${[...kodeAsing].join(', ')}. ` +
       'Kode sakit yang dikenali: SK atau Sakit.']
    : [];
  return { daftar, peringatan, error: null };
}

const BULAN_DARI_NAMA = Object.fromEntries(BULAN_ID.map((b, i) => [b.toLowerCase(), i]));

/**
 * Tanggal dari nama file CP: "3-11-2026", "2026-11-03", "3 November 2026",
 * plus format nama file CP yang sebenarnya dipakai (contoh 22 Des 2026):
 * "12_20_KCIC...CP_NO.354-26" (bulan_tanggal di awal) dan
 * "12\u670815\u65e5KCIC...(CP NO.349-26)" (bulan/tanggal Mandarin).
 * Dua format terakhir tidak memuat tahun: tahunnya dari akhiran nomor CP
 * ("-26") atau, kalau tidak ada, tahun modifiedTime Drive. Tanpa ini tanggal
 * jatuh ke modifiedTime, jadi file CP bisa hilang dari laporan bulannya
 * hanya karena diupload/diubah di bulan lain.
 */
function tanggalDariNama(nama, tahunCadangan = null) {
  const s = String(nama || '');
  let m = s.match(/(20\d{2})[-_.](\d{1,2})[-_.](\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/(\d{1,2})[-_.](\d{1,2})[-_.](20\d{2})/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  m = s.toLowerCase().match(/(\d{1,2})\s+([a-z]+)\s+(20\d{2})/);
  if (m && BULAN_DARI_NAMA[m[2]] !== undefined) {
    return new Date(Number(m[3]), BULAN_DARI_NAMA[m[2]], Number(m[1]));
  }
  if (!tahunCadangan) return null;
  let bulan = null;
  let hari = null;
  m = s.match(/(\d{1,2})\u6708(\d{1,2})\u65e5/);
  if (m) { bulan = Number(m[1]); hari = Number(m[2]); }
  if (!m) {
    m = s.match(/^\s*(\d{1,2})[_-](\d{1,2})(?=[_\-\s]|$)/);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      // "12_20": yang >12 pasti tanggal. Keduanya <=12: ikut pola contoh
      // aslinya, bulan dulu (format Mandarin/KCIC).
      if (a > 12 && b <= 12) { hari = a; bulan = b; } else { bulan = a; hari = b; }
    }
  }
  if (!bulan || bulan < 1 || bulan > 12 || !hari || hari < 1 || hari > 31) return null;
  const d = new Date(tahunCadangan, bulan - 1, hari);
  // Tolak tanggal mustahil yang "menggelinding" ke bulan berikutnya (31 Feb).
  return d.getMonth() === bulan - 1 && d.getDate() === hari ? d : null;
}

/**
 * Parse satu file CP konstruksi dari namanya. Format nama file sebenarnya
 * belum terkonfirmasi, jadi parsing-nya fleksibel:
 *   nomor CP : "CP NO. 279-26", "CP-279-26", "CP 279/2026", "CP279"
 *   tanggal  : pola tanggal di nama file, kalau tidak ada pakai modifiedTime
 *   detail   : sisa nama file setelah nomor CP & tanggal dibuang
 */
export function parseNamaFileCp(file) {
  const namaFile = String(file?.name || '');
  const tanpaExt = namaFile.replace(/\.[a-z0-9]{2,5}$/i, '');
  // Pemisah boleh spasi, garis bawah, atau titik: "CP NO. 349-26" maupun
  // "CP_NO.354-26" (format contoh asli) sama-sama terbaca.
  const polaCp = /CP[\s_-]*(?:NO\.?|NOMOR)?[\s._-]*[:#-]?[\s._-]*(\d{1,4})(?:\s*[-/]\s*(\d{2,4}))?/i;
  const mCp = tanpaExt.match(polaCp);
  const noCp = mCp
    ? `CP NO. ${mCp[1]}${mCp[2] ? `-${mCp[2].length === 4 ? mCp[2].slice(2) : mCp[2]}` : ''}`
    : '';
  const tahunDariCp = mCp?.[2]
    ? (mCp[2].length === 4 ? Number(mCp[2]) : 2000 + Number(mCp[2]))
    : null;
  const tahunDariModified = file?.modifiedTime
    ? new Date(file.modifiedTime).getFullYear()
    : null;
  const tanggalNama = tanggalDariNama(tanpaExt, tahunDariCp || tahunDariModified);
  let tanggal = tanggalNama;
  let sumberTanggal = tanggalNama ? 'nama file' : null;
  if (!tanggal && file?.modifiedTime) {
    const d = new Date(file.modifiedTime);
    if (!Number.isNaN(d.getTime())) {
      tanggal = d;
      sumberTanggal = 'modifiedTime';
    }
  }
  let detail = tanpaExt
    .replace(polaCp, ' ')
    .replace(/\d{1,2}\u6708\d{1,2}\u65e5/g, ' ')
    .replace(/^\s*\d{1,2}[_-]\d{1,2}(?=[_\-\s]|$)/, ' ')
    .replace(/(20\d{2})[-_.]\d{1,2}[-_.]\d{1,2}/g, ' ')
    .replace(/\d{1,2}[-_.]\d{1,2}[-_.](20\d{2})/g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!detail) detail = tanpaExt;
  return { id: file?.id || null, namaFile, mimeType: file?.mimeType || '', noCp, tanggal, sumberTanggal, detail };
}

/**
 * Pilih file CP bulan laporan dari isi folder Drive CP. File tanpa tanggal
 * yang bisa ditentukan tidak dimasukkan, tapi dilaporkan sebagai peringatan.
 */
export function pilihCpBulan(files, { bulanIdx, tahun }) {
  const daftar = [];
  const peringatan = [];
  for (const f of files || []) {
    if (f.mimeType === 'application/vnd.google-apps.folder') continue;
    const p = parseNamaFileCp(f);
    if (!p.tanggal) {
      peringatan.push(`File CP "${p.namaFile}" tanggalnya tidak bisa ditentukan, tidak dimasukkan.`);
      continue;
    }
    if (p.tanggal.getMonth() !== bulanIdx || p.tanggal.getFullYear() !== tahun) continue;
    if (!p.noCp) peringatan.push(`File CP "${p.namaFile}" nomor CP-nya tidak terbaca dari nama file.`);
    daftar.push(p);
  }
  daftar.sort((a, b) => a.tanggal - b.tanggal || String(a.noCp).localeCompare(String(b.noCp)));
  return { daftar, peringatan };
}

export function kalimatCp(bulanIdx, tahun, jumlah) {
  return `Sebanyak ${jumlah} rencana konstruksi dan pemeliharaan di window time diajukan bulan ini, dan semuanya selesai.`;
}

/**
 * Baris tabel gangguan laporan: gangguan lama (sebelum bulan laporan) yang
 * masih Open terakumulasi, ditambah semua gangguan bulan laporan (Open
 * maupun Close), urut tanggal laporan — pola template November 2026.
 * Gangguan tanpa tanggal tidak bisa ditempatkan: dihitung & diperingatkan.
 */
export function pilihGangguanLaporan(items, { bulanIdx, tahun }) {
  const bulan = bulanIdx + 1;
  const daftar = [];
  let tanpaTanggal = 0;
  for (const it of items || []) {
    if (!it.tanggal) { tanpaTanggal += 1; continue; }
    const kunci = it.tanggal.year * 100 + it.tanggal.month;
    const kunciLaporan = tahun * 100 + bulan;
    const masuk = kunci === kunciLaporan || (kunci < kunciLaporan && it.status === STATUS.OPEN);
    if (!masuk) continue;
    const rincian = [it.fenomena, it.analisis, it.alat]
      .map((s) => String(s || '').trim())
      .find((s) => s && !String(it.lokasi || '').toLowerCase().includes(s.toLowerCase()));
    daftar.push({
      tanggal: it.tanggal,
      tanggalTl: it.status === STATUS.CLOSED ? parseTanggal(it.pulihRaw) : null,
      detail: rincian ? `${it.lokasi} ${rincian}`.replace(/\s+/g, ' ').trim() : String(it.lokasi || '').trim(),
      status: STATUS_LABEL[it.status] || '-',
      tab: it.tab,
      baris: it.baris,
    });
  }
  daftar.sort((a, b) =>
    (a.tanggal.year - b.tanggal.year) ||
    (a.tanggal.month - b.tanggal.month) ||
    (a.tanggal.day - b.tanggal.day) ||
    String(a.tab).localeCompare(String(b.tab)) ||
    (a.baris - b.baris));
  const peringatan = tanpaTanggal
    ? [`${tanpaTanggal} gangguan di Log Book tidak punya tanggal, tidak dimasukkan ke laporan.`]
    : [];
  return { daftar, peringatan };
}

/**
 * Detail CP dari ISI PDF Construction Plan (bukan nama file).
 *
 * Tabel CP dwibahasa: tiap nomor urut punya sub-baris Mandarin lalu
 * sub-baris Indonesia. Baris yang dipakai adalah baris Indonesia tempat
 * nama penanggung jawab (bawaan "Dandy Puji") muncul di kolom
 * "Unit Kerja dan Penanggung Jawab". Template detail dari pengguna:
 *   "X orang dikerahkan untuk melaksanakan pekerjaan ke-3 kereta cepat
 *    Jakarta-Bandung (Rencana Konstruksi No.Y): Z di Q"
 *   X = Jumlah Personel di PDF, Y = nomor urut (kolom No) baris itu,
 *   Z = pekerjaannya (kalau ada tag 1M/3M/6M/1Y: "Perawatan 1M, 3M, 6M"),
 *   Q = Lokasi Konstruksi (+ rentang km dari Item Konstruksi bila ada).
 * Detail akhir TIDAK memakai X/Q dari PDF: koreksi pengguna 22 Des 2026,
 * X = total shift malam Shift BIPO tanggal CP dan Q = lokasi Jadwal
 * Kunjungan MR tanggal itu — lihat susunDetailCp(). Nilai PDF di sini hanya
 * cadangan bila dua sumber itu tidak ada. Y dan Z tetap dari PDF.
 *
 * Input: item teks pdfjs [{str, x, y, page, lebar}] — x/y dalam poin PDF,
 * y dari ATAS halaman, lebar = lebar halaman. Kolom dikenali dari posisi x
 * relatif terhadap lebar halaman (tabel A3 lanskap, tata letak tetap).
 * Return { daftar: [{noUrut, tanggal, jumlahPersonel, lokasi, item, detail}],
 *          peringatan: [] } — daftar kosong bila nama tidak ditemukan.
 */
const KOLOM_CP = [
  ['no', 0, 0.035], ['tanggal', 0.035, 0.07], ['lokasi', 0.07, 0.13],
  ['jenis', 0.13, 0.17], ['lintas', 0.17, 0.21], ['waktu', 0.21, 0.25],
  ['item', 0.25, 0.51], ['unit', 0.70, 0.78], ['pendukung', 0.78, 0.85],
  ['personel', 0.85, 0.94], ['keterangan', 0.94, 1.01],
];
const ADA_CJK = /[㐀-鿿]/;

function kolomCp(it) {
  const rel = it.lebar > 0 ? it.x / it.lebar : 0;
  const k = KOLOM_CP.find(([, a, b]) => rel >= a && rel < b);
  return k ? k[0] : '';
}

function gabungKolom(items, kolom) {
  return items
    .filter((it) => kolomCp(it) === kolom && !ADA_CJK.test(it.str))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((it) => it.str.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1/$2')
    .trim();
}

/** Z dari Item Konstruksi: tag periode -> "Perawatan 1M, 3M, 6M". */
function pekerjaanDariItem(item) {
  const tags = [...new Set((item.match(/\b(1M|3M|6M|1Y)\b/g) || []))]
    .sort((a, b) => PERIODS.indexOf(a) - PERIODS.indexOf(b));
  if (tags.length) return `Perawatan ${tags.join(', ')}`;
  let z = item;
  const m = item.match(/melaksanakan pekerjaan\s+(.+)/i);
  if (m) z = m[1];
  z = z.split(/\s+di area\s+/i)[0].replace(/[.\s]+$/, '').trim();
  return z || item.replace(/[.\s]+$/, '').trim();
}

export function parseBarisCpDariItemPdf(items, { namaPenanggung = 'Dandy Puji' } = {}) {
  const bersih = (items || [])
    .map((it) => ({ ...it, str: String(it.str || '') }))
    .filter((it) => it.str.trim());
  const nama = namaPenanggung.toLowerCase();
  // Kandidat: nama di kolom Unit. Sub-baris Indonesia dikenali dari
  // "Personel:" (Indonesia) di dekatnya; sub-baris Mandarin memakai 人员数量.
  const kandidat = bersih.filter(
    (it) => kolomCp(it) === 'unit' && it.str.toLowerCase().includes(nama));
  const daftar = [];
  const peringatan = [];
  const noTerpakai = new Set();
  // Jangkar baris: angka di kolom No, terletak di antara sub-baris Mandarin
  // (di atasnya) dan sub-baris Indonesia (di bawahnya). Nama Indonesia ada
  // di bawah angka No-nya; nama Mandarin ada di atas angka No-nya sendiri
  // (dan jauh di bawah angka No baris sebelumnya), jadi jangkar yang dipakai
  // adalah angka No terdekat DI ATAS nama, maks 110pt — di CP 349/350 nama
  // Indonesia 70pt di bawah angka No dan "Personel:" 78pt di bawahnya,
  // sehingga jendela tetap +75pt lama memotongnya (baris tidak terbaca).
  const jangkar = bersih
    .filter((it) => kolomCp(it) === 'no' && /^\d{1,3}$/.test(it.str.trim()))
    .sort((a, b) => a.page - b.page || a.y - b.y);
  for (const k of kandidat) {
    // Sub-baris Mandarin: kolom Unit di atas nama memuat huruf CJK
    // ("KCIC 通信部" lalu nama); sub-baris Indonesia "KCIC Biro
    // Telecommunication" tanpa CJK. Tanpa cek ini nama Mandarin bisa
    // menempel ke angka No baris sebelumnya (terjadi di CP 354: terbaca
    // sebagai baris No.8 padahal baris Dandy yang benar No.9).
    const mandarin = bersih.some((it) => it.page === k.page &&
      kolomCp(it) === 'unit' && ADA_CJK.test(it.str) &&
      it.y >= k.y - 55 && it.y <= k.y);
    if (mandarin) continue;
    const j = jangkar
      .filter((a) => a.page === k.page && k.y >= a.y - 5 && k.y <= a.y + 110)
      .sort((a, b) => b.y - a.y)[0];
    if (!j) continue;
    // Batas bawah sub-baris Indonesia: awal sub-baris Mandarin berikutnya
    // (item berhuruf CJK pertama >30pt di bawah angka No), atau angka No
    // berikutnya, mana yang lebih dulu; dibatasi +140pt dari angka No.
    const jangkarBerikut = jangkar.find((a) => a.page === j.page && a.y > j.y + 5);
    const mandarinBerikut = bersih
      .filter((it) => it.page === j.page && it.y > j.y + 30 && ADA_CJK.test(it.str))
      .sort((a, b) => a.y - b.y)[0];
    const batasBawah = Math.min(
      j.y + 140,
      jangkarBerikut ? jangkarBerikut.y - 5 : Infinity,
      mandarinBerikut ? mandarinBerikut.y - 2 : Infinity);
    const jendela = bersih.filter(
      (it) => it.page === k.page && it.y >= j.y - 25 && it.y <= batasBawah);
    const personelTeks = gabungKolom(jendela, 'personel');
    const mPersonel = personelTeks.match(/Personel:\s*(\d+)/i);
    if (!mPersonel) continue; // sub-baris Mandarin / bukan baris Indonesia
    const noTeks = gabungKolom(jendela, 'no');
    const mNo = noTeks.match(/\d+/);
    const noUrut = mNo ? Number(mNo[0]) : null;
    if (noUrut !== null && noTerpakai.has(`${k.page}:${noUrut}`)) continue;
    if (noUrut !== null) noTerpakai.add(`${k.page}:${noUrut}`);
    const tanggalTeks = gabungKolom(jendela, 'tanggal');
    const mTgl = tanggalTeks.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    const tanggal = mTgl
      ? new Date(Number(mTgl[3]), Number(mTgl[2]) - 1, Number(mTgl[1])) : null;
    const lokasi = gabungKolom(jendela, 'lokasi');
    const item = gabungKolom(jendela, 'item');
    const jumlahPersonel = Number(mPersonel[1]);
    const z = pekerjaanDariItem(item);
    const rentangKm = [...new Set(item.match(/km\s*\d+\+\d+(?:\s*s\.d\.\s*(?:km\s*)?\d+\+\d+)?/gi) || [])]
      .map((s) => s.replace(/\s+/g, ' ').trim());
    const q = lokasi + (rentangKm.length ? ` (${rentangKm.join(', ')})` : '');
    const detail =
      `${jumlahPersonel} orang dikerahkan untuk melaksanakan pekerjaan ke-3 ` +
      `kereta cepat Jakarta-Bandung (Rencana Konstruksi No.${noUrut ?? '?'}): ` +
      `${z} di ${q}`;
    daftar.push({
      noUrut, tanggal, jumlahPersonel, lokasi, lokasiPdf: q,
      item, pekerjaan: z, detail,
    });
  }
  if (kandidat.length && !daftar.length) {
    peringatan.push(`Nama "${namaPenanggung}" ditemukan di PDF CP, tapi baris Indonesianya tidak terbaca lengkap.`);
  }
  return { daftar, peringatan };
}

/**
 * Total personil shift malam yang berangkat pada tanggal CP, dari sheet
 * Shift BIPO: kode M dan PM (kodeKeShift di shiftBipo.js). Return
 * { jumlah, nama, error } — jumlah null bila sheet/tanggal tidak ditemukan
 * atau tidak ada satu pun yang shift malam (dianggap data belum terisi).
 */
export function hitungShiftMalam(rows, tanggal) {
  if (!tanggal) return { jumlah: null, nama: [], error: 'Tanggal CP tidak terbaca dari PDF.' };
  if (!rows?.length) return { jumlah: null, nama: [], error: 'Sheet Shift BIPO tidak terbaca.' };
  const hasil = personilPadaShift(rows, tanggal, 'malam');
  if (hasil.error) return { jumlah: null, nama: [], error: hasil.error };
  if (!hasil.nama.length) {
    return {
      jumlah: null, nama: [],
      error: `Tidak ada personil shift malam (M/PM) di Shift BIPO tanggal ${formatTanggalSingkat(tanggal)}.`,
    };
  }
  return { jumlah: hasil.nama.length, nama: hasil.nama, error: null };
}

/** ["K6"] -> "K6"; ["K6","K10"] -> "K6 dan K10"; 3+ -> "A, B, dan C". */
export function gabungLokasi(lokasi) {
  const daftar = (lokasi || []).filter(Boolean);
  if (daftar.length <= 1) return daftar[0] || '';
  return `${daftar.slice(0, -1).join(', ')} dan ${daftar[daftar.length - 1]}`;
}

/**
 * Lokasi pekerjaan + tag periode dari baris Jadwal Kunjungan MR pada satu
 * tanggal. Lokasi unik (kolom lokasi MR-ECS3, mis. "K75+500") urut kemunculan
 * pertama; tags = gabungan tag Kegiatan semua baris tanggal itu, urut
 * 1M/3M/6M/1Y. Return { lokasi: [], teks, tags: [], jumlahBaris }.
 */
export function lokasiJadwalPadaTanggal(items, tanggal) {
  const kosong = { lokasi: [], teks: '', tags: [], jumlahBaris: 0 };
  if (!tanggal) return kosong;
  const lokasi = [];
  const terlihat = new Set();
  const tags = new Set();
  let jumlahBaris = 0;
  for (const it of items || []) {
    const d = parseTanggalJadwal(it.tanggal);
    if (!d || !sameDay(d, tanggal)) continue;
    jumlahBaris += 1;
    const lok = String(it.lokasi || '').trim().replace(/\s+/g, ' ');
    if (lok && !terlihat.has(lok.toLowerCase())) {
      terlihat.add(lok.toLowerCase());
      lokasi.push(lok);
    }
    for (const t of parsePeriodTags(it.kegiatan)) tags.add(t);
  }
  return {
    lokasi,
    teks: gabungLokasi(lokasi),
    tags: PERIODS.filter((p) => tags.has(p)),
    jumlahBaris,
  };
}

/**
 * Susun detail CP akhir dari satu baris PDF (hasil parseBarisCpDariItemPdf)
 * dengan koreksi pengguna 22 Des 2026:
 *   X = total shift malam Shift BIPO pada tanggal CP (bukan Jumlah Personel
 *       di PDF); tidak ketemu -> pakai angka PDF + peringatan.
 *   Y = nomor urut baris Dandy Puji di PDF.
 *   Z = "Perawatan <tag>" bila baris jadwal tanggal itu punya tag
 *       1M/3M/6M/1Y; kalau tidak, pekerjaan dari Item Konstruksi PDF.
 *   Q = lokasi Jadwal Kunjungan MR tanggal itu (mis. "K6 dan K10"), bukan
 *       Lokasi Konstruksi/km di PDF; tidak ada baris jadwal -> pakai PDF +
 *       peringatan.
 * Return { detail, peringatan, jumlahPersonel, lokasi, pekerjaan }.
 */
export function susunDetailCp(baris, { shiftRows = null, jadwalItems = null } = {}) {
  const peringatan = [];
  const tanggal = baris?.tanggal || null;
  const tglTeks = tanggal ? formatTanggalSingkat(tanggal) : '(tanggal tidak terbaca)';

  // Window time CP mulai 00:00 pada tanggal CP, sedangkan shift malamnya
  // berangkat malam sebelumnya — jadi bila tidak ada baris Jadwal Kunjungan
  // MR pada tanggal CP, lokasi/tag DAN hitungan shift malam diambil dari
  // tanggal sebelumnya (keberangkatan), dengan peringatan yang menyebut
  // tanggal yang dipakai. Bila baris tanggal CP ada, perilaku lama tetap.
  let jadwal = lokasiJadwalPadaTanggal(jadwalItems, tanggal);
  let tanggalSumber = tanggal;
  if (tanggal && jadwal.jumlahBaris === 0) {
    const kemarin = new Date(tanggal.getFullYear(), tanggal.getMonth(), tanggal.getDate() - 1);
    const jadwalKemarin = lokasiJadwalPadaTanggal(jadwalItems, kemarin);
    if (jadwalKemarin.jumlahBaris > 0) {
      jadwal = jadwalKemarin;
      tanggalSumber = kemarin;
      peringatan.push(
        `CP ${tglTeks}: tidak ada baris Jadwal Kunjungan MR pada tanggal itu, ` +
        `lokasi dan jumlah personil shift malam diambil dari tanggal keberangkatan ` +
        `${formatTanggalSingkat(kemarin)}.`);
    }
  }

  const malam = hitungShiftMalam(shiftRows, tanggalSumber);
  let jumlahPersonel = malam.jumlah;
  if (jumlahPersonel === null) {
    jumlahPersonel = baris?.jumlahPersonel ?? null;
    peringatan.push(
      `Jumlah personil CP ${tglTeks} diambil dari PDF (${jumlahPersonel ?? '?'} orang): ${malam.error}`);
  }

  let lokasi = jadwal.teks;
  if (!lokasi) {
    lokasi = baris?.lokasiPdf || baris?.lokasi || '';
    peringatan.push(
      `Lokasi CP ${tglTeks} diambil dari PDF ("${lokasi}"): ` +
      'tidak ada baris Jadwal Kunjungan MR pada tanggal itu maupun tanggal sebelumnya.');
  }

  const pekerjaan = jadwal.tags.length
    ? `Perawatan ${jadwal.tags.join(', ')}`
    : (baris?.pekerjaan || pekerjaanDariItem(baris?.item || ''));

  const detail =
    `${jumlahPersonel ?? '?'} orang dikerahkan untuk melaksanakan pekerjaan ke-3 ` +
    `kereta cepat Jakarta-Bandung (Rencana Konstruksi No.${baris?.noUrut ?? '?'}): ` +
    `${pekerjaan} di ${lokasi}`;
  return { detail, peringatan, jumlahPersonel, lokasi, pekerjaan, tanggalSumber };
}
