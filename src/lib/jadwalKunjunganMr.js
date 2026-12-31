/**
 * jadwalKunjunganMr.js — logika murni generate Jadwal Kunjungan MR.
 * Admin hanya menyusun B tanggal, C jam, D lokasi; E..P otomatis:
 *  E Kegiatan  : 1M selalu; +3M bila lokasi di wilayah triwulan bulan itu
 *                DAN ECS2 bulan itu ada item Triwulan di blok lokasinya;
 *                +6M/+1Y bila ECS2 bulan itu ada Half year/Year di bloknya.
 *  F Detail    : M1.  G PIC: dari jadwal shift bulan tujuan, merata.
 *  H Temuan    : gangguan belum selesai (Open) di lokasi itu dari Log
 *                Gangguan yang sama dengan Dashboard/Laporan Bulanan.
 * Wilayah triwulan (user 31 Des 2026): Jan/Apr/Jul/Okt Km0-31,
 * Feb/Mei/Agu/Nov Km32-63, Mar/Jun/Sep/Des Km66-83.
 */
import { kategoriLokasi } from './ecs3.js';
import { STATUS } from './gangguanLog.js';

export const BULAN_MR = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export function namaFileJadwalMr(bulan, tahun) {
  return `Jadwal Kunjungan MR ${BULAN_MR[bulan]} ${tahun}.xlsx`;
}

/** Daftar lokasi tetap dari contoh Jadwal Kunjungan MR (urut Km). */
export const LOKASI_TETAP = [
  'K0+215 20KV Halim Substation',
  'K0+316 Halim Signal Building',
  'K1 + 267 AT station 1',
  'K2 + 075 (entering Tunnel 1)',
  'K3 + 075 (inside Tunnel 1)',
  'K4 + 845 (exiting Tunnel 1)',
  'K6 + 352 Base Station',
  'K10 + 200 Base Station',
  'K12 + 075 Halim traction substation',
  'K14 + 276 Relay Station 1',
  'K17 + 724 Base Station',
  'K21 + 020 Base Station',
  'K22 + 025 AT station 2',
  'K24 + 635 Base Station',
  'K27 + 985 Relay Station 2',
  'K31 + 367 Base Station',
  'K32 + 475 Substation 1',
  'K34 + 575 Base Station',
  'K38 + 116 Base Station',
  'K41 + 475 Karawang station building communication room (201), Conference, CCR Karawang',
  'K41 + 607 Karawang station signal tower communication room (202) & OCE Karawang',
  'K41 + 676 Karawang 20KV distribution station (203)',
  'K41 + 683 Karawang maintenance complex building room (204)',
  'K42 + 365 AT station 3',
  'K45 + 241 Base Station',
  'K48 + 680 Base Station',
  'K52 + 083 Base Station',
  'K56 + 096 Relay Station 3',
  'K56 + 665 Karawang traction substation',
  'K59 + 662 base station',
  'K63 + 174 base station',
  'K66 + 000 Base Station',
  'K67 + 965 AT station 4',
  'K70 + 000 Relay Station 4',
  'K73 + 983 Base Station',
  'K74 + 439 (entering Tunnel 2)',
  'K75 + 500 (exiting Tunnel 2)',
  'K76 + 000 (entering Tunnel 3)',
  'K76 + 722 (exiting Tunnel 3)',
  'K77 + 350 (entering Tunnel 4)',
  'K78 + 662 (exiting Tunnel 4)',
  'K79 + 865 Substation 2',
  'K80 + 835 Base Station',
  'K82 + 372 (entering Tunnel 4-1)',
  'K82 + 540 (exiting Tunnel 4-1)',
  'K83 + 834 relay station 5',
];

/**
 * Daftar lokasi CCTV persis sheet Jadwal Perawatan CCTV contoh September
 * 2026: [nama, kelompok perawatan]. Kelompok menentukan bulan 3M-nya
 * (grup 0 Jan/Apr/Jul/Okt, 1 Feb/Mei/Agu/Nov, 2 Mar/Jun/Sep/Des),
 * sama dengan pembagian wilayah triwulan.
 */
export const LOKASI_CCTV = [
  ['Halim Station-4', 'Januari, April, Juli, Oktober'],
  ['Crossway Bridge K4 - 2', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K7', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K10', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K13', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K16', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K19', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K22', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K25', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K28', 'Januari, April, Juli, Oktober'],
  ['Emergency Stairs K32', 'Februari, Mei, Agustus, November'],
  ['Emergency Stairs K34', 'Februari, Mei, Agustus, November'],
  ['Emergency Stairs K37', 'Februari, Mei, Agustus, November'],
  ['Karawang Station-4', 'Februari, Mei, Agustus, November'],
  ['Crossway Bridge K53 - 2', 'Februari, Mei, Agustus, November'],
  ['Inlet & Outlet Tunnel', 'Maret, Juni, September, Desember'],
];

/** Grup bulan perawatan CCTV lokasi itu (0/1/2) atau null bila bukan CCTV. */
export function grupCctv(lokasi) {
  const t = String(lokasi || '').trim().toLowerCase();
  const cocok = LOKASI_CCTV.find(([nama]) => nama.toLowerCase() === t);
  if (!cocok) return null;
  if (cocok[1].startsWith('Januari')) return 0;
  if (cocok[1].startsWith('Februari')) return 1;
  return 2;
}

/** Km dari teks lokasi ("K63 + 174", "K63", "KM 63+174") atau null. */
export function kmDariLokasi(teks) {
  const m = String(teks || '').match(/\bK\s?M?\s?(\d{1,3})\b/i);
  return m ? Number(m[1]) : null;
}

/** Rentang Km wilayah triwulan bulan itu (bulan 0-11). */
export function wilayahTriwulan(bulan) {
  const grup = bulan % 3;
  if (grup === 0) return { min: 0, max: 31, label: 'Km0-Km31' };
  if (grup === 1) return { min: 32, max: 63, label: 'Km32-Km63' };
  return { min: 66, max: 83, label: 'Km66-Km83' };
}

export function diWilayahTriwulan(lokasi, bulan) {
  const km = kmDariLokasi(lokasi);
  if (km === null) return false;
  const w = wilayahTriwulan(bulan);
  return km >= w.min && km <= w.max;
}

/**
 * Daftar lokasi untuk pilihan admin: lokasi tetap yang terpetakan ke blok
 * ECS2; bila ECS2 punya blok yang tidak terwakili lokasi tetap, lokasi blok
 * itu dari ECS2 ditambahkan. Return [{ nama, km, blok, sumber }].
 */
export function daftarLokasiMr(ecs2Items = []) {
  const hasil = [];
  const blokTerwakili = new Set();
  for (const nama of LOKASI_TETAP) {
    const kat = kategoriLokasi(nama);
    if (!kat) continue;
    blokTerwakili.add(kat.blok);
    hasil.push({ nama, km: kmDariLokasi(nama), blok: kat.blok, sumber: 'tetap' });
  }
  const namaAda = new Set(hasil.map((h) => h.nama.toLowerCase()));
  for (const [nama, kelompok] of LOKASI_CCTV) {
    if (namaAda.has(nama.toLowerCase())) continue;
    namaAda.add(nama.toLowerCase());
    blokTerwakili.add('intube');
    hasil.push({ nama, km: kmDariLokasi(nama), blok: 'intube', sumber: 'cctv', kelompok });
  }
  const dariEcs2 = new Map();
  for (const item of ecs2Items) {
    if (!item.blok || blokTerwakili.has(item.blok)) continue;
    const nama = String(item.location || '').split('\n')[0].trim();
    if (nama && !dariEcs2.has(nama)) {
      dariEcs2.set(nama, { nama, km: kmDariLokasi(item.location), blok: item.blok, sumber: 'ecs2' });
    }
  }
  return [...hasil, ...dariEcs2.values()];
}

/** Frekuensi ECS2 terjadwal bulan itu per blok: { blok: Set('3M','6M','1Y') } */
export function frekuensiEcs2Bulan(ecs2Items, bulan) {
  const peta = {};
  for (const item of ecs2Items || []) {
    if (!item.blok || !['3M', '6M', '1Y'].includes(item.freqKey)) continue;
    if ((item.months?.[bulan] || 0) <= 0) continue;
    if (!peta[item.blok]) peta[item.blok] = new Set();
    peta[item.blok].add(item.freqKey);
  }
  return peta;
}

/** Kegiatan kolom E untuk satu lokasi. */
export function kegiatanLokasi(lokasi, bulan, freqPerBlok) {
  const tags = ['1M'];
  const grup = grupCctv(lokasi);
  const blok = grup !== null ? 'intube' : (kategoriLokasi(lokasi)?.blok || null);
  const freq = blok ? freqPerBlok?.[blok] : null;
  const catatan = [];
  if (grup !== null) {
    // Lokasi CCTV: 3M mengikuti kelompok perawatan sheet CCTV-nya;
    // 6M/1Y tetap dari item ECS2 blok in-tube bulan itu bila ada.
    if (bulan % 3 === grup) tags.push('3M');
    else catatan.push('di luar kelompok perawatan CCTV bulan ini, 3M tidak diisi');
    if (freq?.has('6M')) tags.push('6M');
    if (freq?.has('1Y')) tags.push('1Y');
    return { kegiatan: tags.join(', '), tags, blok, catatan };
  }
  if (freq?.has('3M')) {
    if (diWilayahTriwulan(lokasi, bulan)) tags.push('3M');
    else catatan.push(`di luar wilayah triwulan ${wilayahTriwulan(bulan).label}, 3M tidak diisi`);
  }
  if (freq?.has('6M')) tags.push('6M');
  if (freq?.has('1Y')) tags.push('1Y');
  if (!blok) catatan.push('blok lokasi tidak dikenal ECS2, kegiatan hanya 1M');
  return { kegiatan: tags.join(', '), tags, blok, catatan };
}

/** Shift dari jam mulai: 05.00-12.59 P, 13.00-20.59 S, selebihnya M. */
export function shiftDariJam(jam) {
  const m = String(jam || '').match(/^(\d{1,2})[:.](\d{2})/);
  const h = m ? Number(m[1]) : 9;
  if (h >= 5 && h < 13) return 'P';
  if (h >= 13 && h < 21) return 'S';
  return 'M';
}

const KODE_SHIFT = { P: ['P', 'PM'], S: ['S'], M: ['M', 'PM'] };

/**
 * PIC merata: personil = [{nama, pola:[kode per tanggal]}] dari acuan
 * jadwal shift bulan tujuan. baris = [{hari, jam, lokasi}] urut tampil.
 * Return { pic: [nama|null per baris], total: {nama: n}, tanpaPic: [idx] }
 */
export function pilihPicMr(baris, personil) {
  const total = {};
  for (const p of personil || []) total[p.nama] = 0;
  const terpakaiHariShift = new Set();
  const pic = [];
  const tanpaPic = [];
  (baris || []).forEach((b, idx) => {
    const shift = shiftDariJam(b.jam);
    const kandidat = (personil || []).filter((p) =>
      KODE_SHIFT[shift].includes(String(p.pola?.[b.hari - 1] || '').toUpperCase()));
    if (!kandidat.length) { pic.push(null); tanpaPic.push(idx); return; }
    const bebas = kandidat.filter((p) => !terpakaiHariShift.has(`${b.hari}|${shift}|${p.nama}`));
    const pool = bebas.length ? bebas : kandidat;
    pool.sort((a, c) => (total[a.nama] - total[c.nama])
      || (personil.indexOf(a) - personil.indexOf(c)));
    const terpilih = pool[0];
    total[terpilih.nama] += 1;
    terpakaiHariShift.add(`${b.hari}|${shift}|${terpilih.nama}`);
    pic.push(terpilih.nama);
  });
  return { pic, total, tanpaPic };
}

/** Gangguan belum selesai (Open) yang lokasinya cocok dengan lokasi D. */
export function gangguanLokasi(gangguan, lokasi) {
  const km = kmDariLokasi(lokasi);
  const namaNorm = String(lokasi || '').toLowerCase();
  return (gangguan || []).filter((g) => {
    if (g.status !== STATUS.OPEN) return false;
    const kmG = kmDariLokasi(g.lokasi);
    if (km !== null && kmG !== null) return kmG === km;
    const locG = String(g.lokasi || '').toLowerCase().trim();
    return locG.length >= 4 && (namaNorm.includes(locG) || locG.includes(namaNorm.slice(0, 12)));
  });
}

/** Teks kolom H dari gangguan belum selesai di lokasi itu. */
export function temuanDariGangguan(gangguan, lokasi) {
  const daftar = gangguanLokasi(gangguan, lokasi);
  const teks = daftar.map((g) => {
    const isi = [g.alat, g.fenomena].filter(Boolean).join(' - ')
      || g.analisis || 'gangguan belum selesai';
    return `${g.lokasi}: ${isi}`;
  }).join('\n');
  return { teks, jumlah: daftar.length };
}

/**
 * Susun baris hasil lengkap. masukan: [{hari, jam, lokasi, temuanManual}]
 * konteks: { bulan, ecs2Items, personilShift, gangguan }
 * Return { baris: [{hari,jam,lokasi,kegiatan,detail,pic,temuan,catatan}],
 *          ringkasan: {...}, peringatan: [pesan] }
 */
export function susunJadwalMr(masukan, { bulan, ecs2Items = [], personilShift = [], gangguan = [] } = {}) {
  const freqPerBlok = frekuensiEcs2Bulan(ecs2Items, bulan);
  const urut = [...(masukan || [])]
    .filter((b) => b && b.hari && String(b.lokasi || '').trim())
    .sort((a, b) => (a.hari - b.hari) || String(a.jam).localeCompare(String(b.jam)));
  const { pic, total, tanpaPic } = pilihPicMr(urut, personilShift);
  const peringatan = [];
  let totalGangguan = 0;
  const baris = urut.map((b, i) => {
    const k = kegiatanLokasi(b.lokasi, bulan, freqPerBlok);
    const t = temuanDariGangguan(gangguan, b.lokasi);
    totalGangguan += t.jumlah;
    const temuan = [t.teks, String(b.temuanManual || '').trim()].filter(Boolean).join('\n');
    for (const c of k.catatan) peringatan.push(`Tanggal ${b.hari} ${b.lokasi}: ${c}.`);
    if (!pic[i]) {
      peringatan.push(`Tanggal ${b.hari} jam ${b.jam} ${b.lokasi}: tidak ada personil shift ${shiftDariJam(b.jam)} di jadwal shift bulan itu, PIC kosong.`);
    }
    return {
      hari: b.hari, jam: b.jam || '09:00', lokasi: b.lokasi,
      kegiatan: k.kegiatan, tags: k.tags, detail: 'M1',
      pic: pic[i] || '', temuan, jumlahGangguan: t.jumlah,
    };
  });
  const hitungTag = (tag) => baris.filter((b) => b.tags.includes(tag)).length;
  return {
    baris,
    peringatan,
    ringkasan: {
      totalBaris: baris.length,
      wilayah: wilayahTriwulan(bulan).label,
      tag: { '1M': hitungTag('1M'), '3M': hitungTag('3M'), '6M': hitungTag('6M'), '1Y': hitungTag('1Y') },
      tanpaPic: tanpaPic.length,
      totalPic: total,
      gangguanTerisi: totalGangguan,
    },
  };
}
