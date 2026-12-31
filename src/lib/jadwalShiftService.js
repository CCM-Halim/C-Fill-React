/**
 * jadwalShiftService.js — acuan file shift bulan sebelumnya + generate
 * jadwal shift bulan berikutnya (khusus Reports).
 *
 * Acuan disimpan per periode: Drive subfolder "Shift" di folder yang sama
 * dengan template ECS3 master (pola yang sama dengan acuan ECS2), file
 * bernama "Shift <Bulan> <Tahun>.xlsx". Bila folder itu tidak bisa
 * ditentukan/diakses, fallback IndexedDB browser ini. Hasil generate juga
 * disimpan sebagai acuan periode tujuan (supaya bulan berikutnya tinggal
 * generate lagi) dan dikembalikan untuk diunduh.
 */
import {
  getFileMeta, listFilesInFolder, getOrCreateSubfolder, findFileByExactName,
  uploadFileToFolder, replaceFileContent, trashFile, downloadFileArrayBuffer,
} from './driveApi';
import { ECS3_TEMPLATE_FILE_ID } from './ecs3Service';
import {
  BULAN_SHIFT, generatePolaShift, pilihPic, hitungKlasemenBulan, namaFileShift,
} from './jadwalShift';
import { bacaAcuanShift, tulisShift } from './jadwalShiftExcel';
import {
  daftarAcuanShiftLokal, simpanAcuanShiftLokal, ambilAcuanShiftLokal, hapusAcuanShiftLokal,
} from './jadwalShiftStore';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
const SUBFOLDER_SHIFT = 'Shift';

let folderShiftCache;

async function folderShiftDrive({ buat = false } = {}) {
  if (!ECS3_TEMPLATE_FILE_ID) return null;
  if (folderShiftCache) return folderShiftCache;
  try {
    const meta = await getFileMeta(ECS3_TEMPLATE_FILE_ID);
    const induk = meta?.parents?.[0];
    if (!induk) return null;
    if (buat) {
      folderShiftCache = await getOrCreateSubfolder(induk, SUBFOLDER_SHIFT);
      return folderShiftCache;
    }
    const isi = await listFilesInFolder(induk);
    const sub = isi.find((f) => f.name === SUBFOLDER_SHIFT && f.mimeType === MIME_FOLDER);
    folderShiftCache = sub?.id || null;
    return folderShiftCache;
  } catch {
    return null;
  }
}

function periodeDariNama(nama) {
  const m = String(nama || '').match(/Shift\s+([A-Za-z]+)\s+(\d{4})\.xlsx$/i);
  if (!m) return null;
  const bulan = BULAN_SHIFT.findIndex((b) => b.toLowerCase() === m[1].toLowerCase());
  return bulan >= 0 ? { bulan, tahun: Number(m[2]) } : null;
}

async function daftarDrive() {
  const folderId = await folderShiftDrive();
  if (!folderId) return null;
  const isi = await listFilesInFolder(folderId);
  return isi
    .map((f) => ({ ...periodeDariNama(f.name), nama: f.name, diperbarui: f.modifiedTime || null, id: f.id }))
    .filter((f) => f.bulan !== undefined && f.tahun)
    .sort((a, b) => (a.tahun - b.tahun) || (a.bulan - b.bulan));
}

/** Daftar acuan tersimpan: { sumber, daftar: [{bulan,tahun,nama,diperbarui}], catatan } */
export async function daftarAcuanShift() {
  try {
    const drive = await daftarDrive();
    if (drive) return { sumber: 'drive', daftar: drive, catatan: null };
  } catch { /* jatuh ke lokal */ }
  const lokal = await daftarAcuanShiftLokal().catch(() => []);
  return {
    sumber: 'lokal',
    daftar: lokal.map((d) => ({
      bulan: Number(d.kunci.slice(5, 7)) - 1, tahun: Number(d.kunci.slice(0, 4)),
      nama: d.nama, diperbarui: d.diperbarui,
    })),
    catatan: ECS3_TEMPLATE_FILE_ID
      ? 'Folder Drive untuk acuan shift belum bisa diakses akun ini, acuan disimpan lokal di browser ini saja.'
      : 'Template ECS3 tidak diambil dari Drive, acuan shift disimpan lokal di browser ini saja dan tidak ikut ke perangkat/akun lain.',
  };
}

async function simpanBuffer(bulan, tahun, buffer) {
  const nama = namaFileShift(bulan, tahun);
  const folderId = await folderShiftDrive({ buat: true }).catch(() => null);
  if (folderId) {
    const berkas = new File([buffer], nama, { type: MIME_XLSX });
    const ada = await findFileByExactName(folderId, nama);
    if (ada) await replaceFileContent(ada.id, berkas);
    else await uploadFileToFolder(folderId, berkas, `Acuan jadwal shift ${BULAN_SHIFT[bulan]} ${tahun} (dari C-Fill)`);
    return 'drive';
  }
  await simpanAcuanShiftLokal(bulan, tahun, nama, buffer);
  return 'lokal';
}

/** Upload file shift bulan sebelumnya sebagai acuan periode file itu. */
export async function simpanAcuanShift(file) {
  const buffer = await file.arrayBuffer();
  const acuan = await bacaAcuanShift(buffer);
  if (!acuan.periode) {
    throw new Error('Periode file acuan tidak terbaca dari sheet PIC Laporan Shift. Pastikan file-nya file shift bulanan yang utuh.');
  }
  const { bulan, tahun } = acuan.periode;
  const sumber = await simpanBuffer(bulan, tahun, buffer);
  return {
    sumber, bulan, tahun, nama: namaFileShift(bulan, tahun),
    reguler: acuan.personilReguler.map((p) => p.nama), khusus: acuan.personilKhusus,
  };
}

export async function hapusAcuanShift(bulan, tahun) {
  const drive = await daftarDrive().catch(() => null);
  const target = drive?.find((f) => f.bulan === bulan && f.tahun === tahun);
  if (target) { await trashFile(target.id); return { sumber: 'drive' }; }
  await hapusAcuanShiftLokal(bulan, tahun);
  return { sumber: 'lokal' };
}

/** Buffer acuan shift periode itu (Drive dulu, lalu lokal), atau null. */
export async function ambilAcuanShift(bulan, tahun) {
  return ambilBuffer(bulan, tahun);
}

async function ambilBuffer(bulan, tahun) {
  const drive = await daftarDrive().catch(() => null);
  const target = drive?.find((f) => f.bulan === bulan && f.tahun === tahun);
  if (target) return downloadFileArrayBuffer(target.id);
  return ambilAcuanShiftLokal(bulan, tahun).catch(() => null);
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
  const sumberSimpan = await simpanBuffer(bulan, tahun, hasil).catch(() => null);
  return {
    berkas: { buffer: hasil, nama: namaFileShift(bulan, tahun) },
    ringkasan, totalPic, klasemenBulan, sumberSimpan,
    khusus: acuan.personilKhusus,
  };
}
