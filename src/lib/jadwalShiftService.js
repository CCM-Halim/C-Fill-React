/**
 * jadwalShiftService.js — acuan file shift bulan sebelumnya + generate
 * jadwal shift bulan berikutnya (khusus Reports).
 *
 * Acuan disimpan per periode di folder Drive bersama Reports
 * (dataBersamaService.js), file bernama "Shift <Bulan> <Tahun>.xlsx";
 * IndexedDB hanya cadangan lokal berlabel jelas. Hasil generate juga
 * disimpan sebagai acuan periode tujuan (supaya bulan berikutnya tinggal
 * generate lagi) dan dikembalikan untuk diunduh.
 */
import { dataBersama } from './dataBersamaService';
import {
  BULAN_SHIFT, generatePolaShift, pilihPic, hitungKlasemenBulan, namaFileShift,
} from './jadwalShift';
import { bacaAcuanShift, tulisShift } from './jadwalShiftExcel';

function periodeDariNama(nama) {
  const m = String(nama || '').match(/Shift\s+([A-Za-z]+)\s+(\d{4})\.xlsx$/i);
  if (!m) return null;
  const bulan = BULAN_SHIFT.findIndex((b) => b.toLowerCase() === m[1].toLowerCase());
  return bulan >= 0 ? { bulan, tahun: Number(m[2]) } : null;
}

/** Kunci periode 'YYYY-MM' dari nama file shift, atau null. */
export function kunciShiftDariNama(nama) {
  const p = periodeDariNama(nama);
  return p ? `${p.tahun}-${String(p.bulan + 1).padStart(2, '0')}` : null;
}

const kunciPeriode = (bulan, tahun) => `${tahun}-${String(bulan + 1).padStart(2, '0')}`;

/**
 * Daftar acuan tersimpan gabungan Drive bersama + folder lama + lokal:
 * { sumber, daftar: [{bulan,tahun,nama,diperbarui,sumber,belumBersama}],
 *   belumBersama, akses, catatan }
 */
export async function daftarAcuanShift() {
  const r = await dataBersama.daftarAcuan('shift', kunciShiftDariNama);
  const daftar = r.daftar.map((d) => {
    const [tahun, bulan] = d.kunci.split('-').map(Number);
    return { ...d, bulan: bulan - 1, tahun };
  });
  return { ...r, daftar, belumBersama: daftar.filter((d) => d.belumBersama) };
}

async function simpanBuffer(bulan, tahun, buffer, aksi) {
  const r = await dataBersama.simpanAcuan(
    'shift', kunciPeriode(bulan, tahun), namaFileShift(bulan, tahun), buffer,
    { fitur: 'Jadwal Shift', aksi, detail: namaFileShift(bulan, tahun) },
  );
  return r;
}

/** Upload file shift bulan sebelumnya sebagai acuan periode file itu. */
export async function simpanAcuanShift(file) {
  const buffer = await file.arrayBuffer();
  const acuan = await bacaAcuanShift(buffer);
  if (!acuan.periode) {
    throw new Error('Periode file acuan tidak terbaca dari sheet PIC Laporan Shift. Pastikan file-nya file shift bulanan yang utuh.');
  }
  const { bulan, tahun } = acuan.periode;
  const r = await simpanBuffer(bulan, tahun, buffer, `Upload acuan Shift ${BULAN_SHIFT[bulan]} ${tahun}`);
  return {
    sumber: r.sumber === 'bersama' ? 'drive' : 'lokal', peringatan: r.peringatan,
    bulan, tahun, nama: namaFileShift(bulan, tahun),
    reguler: acuan.personilReguler.map((p) => p.nama), khusus: acuan.personilKhusus,
  };
}

export async function hapusAcuanShift(bulan, tahun) {
  const r = await dataBersama.hapusAcuan(
    'shift', kunciPeriode(bulan, tahun), namaFileShift(bulan, tahun),
    { fitur: 'Jadwal Shift', aksi: `Hapus acuan Shift ${BULAN_SHIFT[bulan]} ${tahun}`, detail: namaFileShift(bulan, tahun) },
  );
  return { sumber: r.sumber === 'bersama' ? 'drive' : r.sumber };
}

/** Buffer acuan shift periode itu (Drive dulu, lalu lokal), atau null. */
export async function ambilAcuanShift(bulan, tahun) {
  return ambilBuffer(bulan, tahun);
}

async function ambilBuffer(bulan, tahun) {
  const r = await dataBersama.ambilAcuan('shift', kunciPeriode(bulan, tahun), namaFileShift(bulan, tahun));
  return r.buffer;
}

/** Periode acuan yang dipakai untuk generate bulan tujuan: bulan sebelumnya. */
export function periodeSebelumnya(bulan, tahun) {
  return bulan === 0 ? { bulan: 11, tahun: tahun - 1 } : { bulan: bulan - 1, tahun };
}

/** Baca ringkasan acuan bulan sebelumnya (untuk isian request di halaman). */
export async function infoAcuanUntuk(bulan, tahun) {
  const prev = periodeSebelumnya(bulan, tahun);
  const buffer = await ambilBuffer(prev.bulan, prev.tahun);
  if (!buffer) return { ada: false, prev };
  const acuan = await bacaAcuanShift(buffer);
  return {
    ada: true, prev,
    reguler: acuan.personilReguler.map((p) => p.nama),
    khusus: acuan.personilKhusus,
  };
}

/**
 * Generate jadwal shift bulan tujuan dari acuan bulan sebelumnya.
 * liburSet: Set 'YYYY-MM-DD' libur nasional+cuti bersama bulan itu
 * (sudah dikoreksi user di halaman). request/penyesuaian dari halaman.
 */
export async function buatJadwalShift({ bulan, tahun, liburSet, request = [], penyesuaian = [] }) {
  const prev = periodeSebelumnya(bulan, tahun);
  const buffer = await ambilBuffer(prev.bulan, prev.tahun);
  if (!buffer) {
    throw new Error(
      `Acuan Shift ${BULAN_SHIFT[prev.bulan]} ${prev.tahun} belum ada. Upload dulu file shift bulan sebelumnya, `
      + `baru Shift ${BULAN_SHIFT[bulan]} ${tahun} bisa digenerate (pola akhir bulan lalu dan klasemennya jadi acuan).`
    );
  }
  const acuan = await bacaAcuanShift(buffer);
  const personil = acuan.personilReguler;
  const { pola, ringkasan } = generatePolaShift({ personil, bulan, tahun, liburSet, request });
  const { pic, total: totalPic } = pilihPic({ personil, pola, bulan, tahun });
  const klasemenBulan = hitungKlasemenBulan({ personil, pola, bulan, tahun, liburSet, penyesuaian });
  const hasil = await tulisShift(buffer, { bulan, tahun, pola, pic, klasemenBulan });
  const simpanHasil = await simpanBuffer(bulan, tahun, hasil,
    `Generate Jadwal Shift ${BULAN_SHIFT[bulan]} ${tahun}`).catch(() => null);
  const sumberSimpan = simpanHasil ? (simpanHasil.sumber === 'bersama' ? 'drive' : 'lokal') : null;
  return {
    berkas: { buffer: hasil, nama: namaFileShift(bulan, tahun) },
    ringkasan, totalPic, klasemenBulan, sumberSimpan, peringatanSimpan: simpanHasil?.peringatan || null,
    khusus: acuan.personilKhusus,
  };
}
