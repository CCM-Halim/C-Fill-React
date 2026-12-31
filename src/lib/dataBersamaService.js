/**
 * dataBersamaService.js — adapter Drive + IndexedDB untuk dataBersama.js.
 *
 * Folder bersama "C-Fill Data Bersama Reports" dicari global berdasarkan
 * nama (termasuk yang dibagikan ke akun ini). Bila belum ada dan `buat`,
 * dibuat di folder induk template ECS3 bila bisa diakses, kalau tidak di
 * root Drive akun ini — lalu otomatis dibagikan Editor ke semua akun
 * Reports (REPORTS_EMAILS) supaya akun lain menemukannya lewat pencarian
 * nama yang sama. Inilah yang membuat data benar-benar bersama, tidak
 * tergantung folder induk template ikut dibagikan atau tidak.
 */
import { getCurrentUser } from './googleAuth';
import { REPORTS_EMAILS } from '../config/access';
import {
  getFileMeta, listFilesInFolder, getOrCreateSubfolder, findFileByExactName,
  uploadFileToFolder, replaceFileContent, trashFile, downloadFileArrayBuffer,
  readFileContentAsText, cariFolderByExactNameGlobal, buatFolder,
  daftarPermissions, beriAksesEditor,
} from './driveApi';
import {
  buatLayananDataBersama, NAMA_FOLDER_BERSAMA, SUBFOLDER_BERSAMA,
} from './dataBersama';
import {
  daftarEcs2Lokal, simpanEcs2Lokal, ambilEcs2Lokal, hapusEcs2Lokal,
} from './ecs2Store';
import {
  daftarAcuanShiftLokal, simpanAcuanShiftLokal, ambilAcuanShiftLokal,
  hapusAcuanShiftLokal,
} from './jadwalShiftStore';

export const ECS3_TEMPLATE_FILE_ID = import.meta.env.VITE_ECS3_TEMPLATE_FILE_ID || '';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
const KUNCI_LOG_PENDING = 'cfill-log-aktivitas-pending';

let cacheFolder; // { rootId, sub, akses } | null ; undefined = belum dicoba
let cacheIndukTemplate; // folderId | null | undefined

async function folderIndukTemplate() {
  if (cacheIndukTemplate !== undefined) return cacheIndukTemplate;
  if (!ECS3_TEMPLATE_FILE_ID) { cacheIndukTemplate = null; return null; }
  try {
    const meta = await getFileMeta(ECS3_TEMPLATE_FILE_ID);
    cacheIndukTemplate = meta?.parents?.[0] || null;
  } catch {
    cacheIndukTemplate = null;
  }
  return cacheIndukTemplate;
}

/**
 * Pastikan semua akun Reports punya akses Editor ke folder bersama.
 * Return status per email: 'editor' | 'reader' | 'belum' | 'tidak-diketahui'.
 * Berbagi otomatis hanya dicoba untuk yang belum punya akses; kegagalan
 * (mis. akun ini bukan pemilik) dilaporkan apa adanya untuk share manual.
 */
async function pastikanAksesReports(rootId) {
  const saya = String(getCurrentUser()?.email || '').toLowerCase();
  let permissions = null;
  try { permissions = await daftarPermissions(rootId); } catch { permissions = null; }
  const akses = [];
  for (const email of REPORTS_EMAILS) {
    if (email === saya) { akses.push({ email, akses: 'editor', catatan: 'akun ini' }); continue; }
    const ada = permissions?.find((p) => String(p.emailAddress || '').toLowerCase() === email);
    if (ada) {
      akses.push({ email, akses: ada.role === 'writer' || ada.role === 'owner' ? 'editor' : 'reader' });
      continue;
    }
    if (permissions === null) {
      akses.push({ email, akses: 'tidak-diketahui', catatan: 'daftar izin tidak bisa dibaca akun ini' });
      continue;
    }
    try {
      await beriAksesEditor(rootId, email);
      akses.push({ email, akses: 'editor', catatan: 'baru dibagikan otomatis' });
    } catch (e) {
      akses.push({
        email, akses: 'belum',
        catatan: `bagikan manual folder "${NAMA_FOLDER_BERSAMA}" ke email ini sebagai Editor (${e.message || e})`,
      });
    }
  }
  return akses;
}

async function folderBersamaDrive({ buat = false } = {}) {
  if (cacheFolder) return cacheFolder;
  let root = null;
  const ketemu = await cariFolderByExactNameGlobal(NAMA_FOLDER_BERSAMA).catch(() => []);
  if (ketemu.length) root = ketemu[0]; // tertua = yang asli
  if (!root && buat) {
    const induk = await folderIndukTemplate();
    try {
      root = induk
        ? { id: await getOrCreateSubfolder(induk, NAMA_FOLDER_BERSAMA) }
        : await buatFolder(NAMA_FOLDER_BERSAMA);
    } catch {
      root = await buatFolder(NAMA_FOLDER_BERSAMA).catch(() => null);
    }
  }
  if (!root) return null;
  const sub = {};
  for (const [jenis, nama] of Object.entries(SUBFOLDER_BERSAMA)) {
    if (buat) {
      sub[jenis] = await getOrCreateSubfolder(root.id, nama).catch(() => null);
    } else {
      const isi = await listFilesInFolder(root.id).catch(() => []);
      sub[jenis] = isi.find((f) => f.name === nama && f.mimeType === MIME_FOLDER)?.id || null;
    }
  }
  if (!sub.ecs2 && !sub.shift && !sub.log) return null;
  const akses = await pastikanAksesReports(root.id).catch(() => []);
  cacheFolder = { rootId: root.id, sub, akses, duplikat: ketemu.length > 1 ? ketemu.length : 0 };
  return cacheFolder;
}

/** Subfolder lama ECS2/Shift di folder induk template (sebelum data bersama). */
async function folderLamaDrive(jenis) {
  const nama = SUBFOLDER_BERSAMA[jenis];
  if (!nama || jenis === 'log') return null;
  const induk = await folderIndukTemplate();
  if (!induk) return null;
  const isi = await listFilesInFolder(induk).catch(() => []);
  return isi.find((f) => f.name === nama && f.mimeType === MIME_FOLDER)?.id || null;
}

const driveAdapter = {
  folderBersama: folderBersamaDrive,
  folderLama: folderLamaDrive,
  listFiles: listFilesInFolder,
  async upload(folderId, nama, buffer, mime) {
    const berkas = new File([buffer], nama, { type: mime });
    return uploadFileToFolder(folderId, berkas, 'Data bersama Reports C-Fill');
  },
  async replace(id, nama, buffer, mime) {
    return replaceFileContent(id, new File([buffer], nama, { type: mime }));
  },
  download: downloadFileArrayBuffer,
  downloadTeks: readFileContentAsText,
  trash: trashFile,
};

// Adapter lokal: ECS2 per tahun, Shift per periode, antrean log pending.
const lokalAdapter = {
  async list(jenis) {
    if (jenis === 'ecs2') {
      return (await daftarEcs2Lokal()).map((d) => ({
        kunci: String(d.tahun), nama: d.nama, diperbarui: d.diperbarui,
      }));
    }
    return (await daftarAcuanShiftLokal()).map((d) => ({
      kunci: d.kunci, nama: d.nama, diperbarui: d.diperbarui,
    }));
  },
  async get(jenis, kunci) {
    if (jenis === 'ecs2') return ambilEcs2Lokal(Number(kunci));
    const [tahun, bulan] = kunci.split('-').map(Number);
    return ambilAcuanShiftLokal(bulan - 1, tahun);
  },
  async put(jenis, kunci, nama, buffer) {
    if (jenis === 'ecs2') return simpanEcs2Lokal(Number(kunci), nama, buffer);
    const [tahun, bulan] = kunci.split('-').map(Number);
    return simpanAcuanShiftLokal(bulan - 1, tahun, nama, buffer);
  },
  async delete(jenis, kunci) {
    if (jenis === 'ecs2') return hapusEcs2Lokal(Number(kunci));
    const [tahun, bulan] = kunci.split('-').map(Number);
    return hapusAcuanShiftLokal(bulan - 1, tahun);
  },
  async logPending() {
    try { return JSON.parse(localStorage.getItem(KUNCI_LOG_PENDING) || '[]'); } catch { return []; }
  },
  async simpanLogPending(entri) {
    const ada = await this.logPending();
    try { localStorage.setItem(KUNCI_LOG_PENDING, JSON.stringify([...ada, entri].slice(-200))); } catch { /* abaikan */ }
  },
  async bersihkanLogPending() {
    try { localStorage.removeItem(KUNCI_LOG_PENDING); } catch { /* abaikan */ }
  },
};

export const dataBersama = buatLayananDataBersama({
  drive: driveAdapter,
  lokal: lokalAdapter,
  email: () => getCurrentUser()?.email || '',
});

/** Catat log aktivitas Reports; tidak pernah menggagalkan aksi utamanya. */
export async function catatLogReports(fitur, aksi, detail = '') {
  try {
    return await dataBersama.catatLog({ fitur, aksi, detail });
  } catch {
    return { tersimpan: 'gagal' };
  }
}

export async function daftarLogReports(filter) {
  return dataBersama.daftarLog(filter);
}

/** Status folder bersama + akses per akun Reports, untuk ditampilkan. */
export async function statusDataBersama() {
  const folder = await folderBersamaDrive({ buat: false }).catch(() => null);
  if (!folder) {
    return {
      tersedia: false,
      akses: REPORTS_EMAILS.map((email) => ({ email, akses: 'belum' })),
      pesan:
        `Folder Drive bersama "${NAMA_FOLDER_BERSAMA}" belum ditemukan untuk akun ini. ` +
        'Akun yang punya data (admin) perlu membuka halaman ECS-3/Jadwal Shift lalu klik ' +
        '"Pindahkan ke Drive Bersama" — foldernya dibuat dan dibagikan otomatis ke akun Reports lain. ' +
        'Bila tetap tidak muncul, bagikan folder itu manual ke email akun Reports sebagai Editor.',
    };
  }
  return {
    tersedia: true,
    rootId: folder.rootId,
    linkFolder: `https://drive.google.com/drive/folders/${folder.rootId}`,
    akses: folder.akses,
    pesan: folder.akses.some((a) => a.akses === 'belum')
      ? 'Ada akun Reports yang belum punya akses Editor — lihat catatan per email di bawah, bagikan manual bila perlu.'
      : 'Semua akun Reports punya akses Editor ke folder bersama.',
  };
}
