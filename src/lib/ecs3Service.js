/**
 * ecs3Service.js — sambungan jaringan untuk fitur ECS-3 otomatis (khusus Reports).
 *
 *   jadwal   : file "Jadwal Kunjungan MR" bulan itu, sama persis dengan yang dipakai
 *              Dashboard (override link admin / folder bulanan), dibaca lewat Sheets API.
 *   template : file master ECS-3 (.xlsx atau Google Sheets) di Drive, ID-nya di
 *              VITE_ECS3_TEMPLATE_FILE_ID. Sengaja TIDAK ditaruh di repo/public karena
 *              berisi nama pejabat dan bisa diunduh siapa saja bila ikut ter-deploy.
 *              Template hanya menentukan format kolom I ke kanan, header, tanda
 *              tangan, dan baris Maintenance bulanan.
 *   ECS2     : rencana tahunan acuan item ECS3, satu file per tahun
 *              (ECS2-2027.xlsx, dst). Disimpan di Drive pada subfolder "ECS2"
 *              di folder yang sama dengan file template ECS3 master, supaya
 *              sekali upload dipakai semua bulan dan akun Reports lain.
 *              Bila folder itu tidak bisa ditentukan/diakses, fallback ke
 *              penyimpanan lokal browser (IndexedDB, lihat ecs2Store.js).
 */
import { getValidAccessToken } from './googleAuth';
import { fetchUlang } from './fetchUlang';
import { cariSpreadsheetJadwalBulan } from './cfillService';
import { resolveTabName, readRawRange } from './sheetsApi';
import {
  getFileMeta, listFilesInFolder, getOrCreateSubfolder, findFileByExactName,
  uploadFileToFolder, replaceFileContent, trashFile, downloadFileArrayBuffer,
} from './driveApi';
import { bacaPekerjaan, susunIsianEcs2, namaFileEcs3, KATEGORI_LABEL, BULAN_ECS3 } from './ecs3';
import { itemEcs2SemuaBulan, namaFileEcs2, tahunDariNamaEcs2 } from './ecs2';
import { bacaEcs2Buffer } from './ecs2Excel';
import { daftarEcs2Lokal, simpanEcs2Lokal, ambilEcs2Lokal, hapusEcs2Lokal } from './ecs2Store';
import { muatTemplateEcs3, siapkanBarisEcs2, tulisEcs3 } from './ecs3Excel';

export const ECS3_TEMPLATE_FILE_ID = import.meta.env.VITE_ECS3_TEMPLATE_FILE_ID || '';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_GSHEET = 'application/vnd.google-apps.spreadsheet';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
const TAB_JADWAL = ['Jadwal Kunjungan MR', 'Jadwal Kunjungan MR New', 'jadwal kunjungan MR New'];
const SUBFOLDER_ECS2 = 'ECS2';

/** Unduh file template dari Drive sebagai ArrayBuffer (Google Sheets diekspor ke .xlsx). */
export async function ambilTemplateEcs3(fileId = ECS3_TEMPLATE_FILE_ID) {
  if (!fileId) throw new Error('ID file template ECS-3 belum diatur (VITE_ECS3_TEMPLATE_FILE_ID).');
  const token = await getValidAccessToken();
  const headers = { Authorization: 'Bearer ' + token };
  const base = `https://www.googleapis.com/drive/v3/files/${fileId}`;

  const metaRes = await fetchUlang(`${base}?fields=mimeType,name&supportsAllDrives=true`, { headers });
  if (!metaRes.ok) throw new Error(`Template ECS-3 tidak bisa dibuka (${metaRes.status}). Pastikan akun ini punya akses ke file template di Drive.`);
  const meta = await metaRes.json();

  const url = meta.mimeType === MIME_GSHEET
    ? `${base}/export?mimeType=${encodeURIComponent(MIME_XLSX)}`
    : `${base}?alt=media&supportsAllDrives=true`;
  const res = await fetchUlang(url, { headers });
  if (!res.ok) throw new Error(`Gagal mengunduh template ECS-3 (${res.status}).`);
  return res.arrayBuffer();
}

/** Baris mentah jadwal bulan itu (B3:O120) — tanpa fallback ke bulan lain. */
export async function bacaJadwalEcs3(bulan, tahun) {
  const id = await cariSpreadsheetJadwalBulan(bulan, tahun);
  const tab = await resolveTabName(id, TAB_JADWAL);
  return readRawRange(id, tab, 'B3:O120');
}

// ---------------------------------------------------------------- ECS2 store

let folderEcs2Cache; // undefined = belum dicoba, null = tidak bisa, string = folder id

/**
 * Folder Drive untuk acuan ECS2: subfolder "ECS2" di folder yang sama
 * dengan template ECS3 master. Return folder id, atau null bila template
 * tidak di Drive / folder induknya tidak terlihat oleh akun ini.
 * `buat` = true membuat subfoldernya bila belum ada (saat upload).
 */
async function folderEcs2Drive({ buat = false } = {}) {
  if (!ECS3_TEMPLATE_FILE_ID) return null;
  if (folderEcs2Cache !== undefined && folderEcs2Cache !== null) return folderEcs2Cache;
  try {
    const meta = await getFileMeta(ECS3_TEMPLATE_FILE_ID);
    const induk = meta?.parents?.[0];
    if (!induk) { folderEcs2Cache = null; return null; }
    if (buat) {
      folderEcs2Cache = await getOrCreateSubfolder(induk, SUBFOLDER_ECS2);
      return folderEcs2Cache;
    }
    const isi = await listFilesInFolder(induk);
    const sub = isi.find((f) => f.name === SUBFOLDER_ECS2 && f.mimeType === MIME_FOLDER);
    folderEcs2Cache = sub?.id || null;
    return folderEcs2Cache;
  } catch {
    folderEcs2Cache = null;
    return null;
  }
}

async function daftarEcs2Drive() {
  const folderId = await folderEcs2Drive();
  if (!folderId) return null;
  const isi = await listFilesInFolder(folderId);
  return isi
    .map((f) => ({ tahun: tahunDariNamaEcs2(f.name), nama: f.name, diperbarui: f.modifiedTime || null, id: f.id }))
    .filter((f) => f.tahun)
    .sort((a, b) => a.tahun - b.tahun);
}

/**
 * Daftar acuan ECS2 yang sudah ada.
 * Return { sumber: 'drive'|'lokal', daftar: [{ tahun, nama, diperbarui }], catatan }
 */
export async function daftarEcs2() {
  try {
    const drive = await daftarEcs2Drive();
    if (drive) return { sumber: 'drive', daftar: drive, catatan: null };
  } catch { /* jatuh ke lokal di bawah */ }
  const lokal = await daftarEcs2Lokal().catch(() => []);
  return {
    sumber: 'lokal',
    daftar: lokal,
    catatan: ECS3_TEMPLATE_FILE_ID
      ? 'Folder Drive untuk ECS2 belum bisa diakses akun ini, acuan disimpan lokal di browser ini saja.'
      : 'Template ECS3 tidak diambil dari Drive, acuan ECS2 disimpan lokal di browser ini saja dan tidak ikut ke perangkat/akun lain.',
  };
}

/**
 * Simpan/ganti acuan ECS2 satu tahun dari file pilihan user.
 * File divalidasi dulu sebagai ECS2 yang dikenali. Return ringkasan parse.
 */
export async function simpanEcs2(tahun, file) {
  const buffer = await file.arrayBuffer();
  const { items, namaSheet } = await bacaEcs2Buffer(buffer);
  const terjadwal = items.filter((i) => i.months.some((q) => q > 0)).length;
  if (terjadwal === 0) {
    throw new Error(`File ECS2 ${tahun} terbaca (${items.length} item), tapi tidak ada item yang terjadwal di bulan mana pun. Periksa kolom kuantitas bulannya.`);
  }
  const nama = namaFileEcs2(tahun);
  const folderId = await folderEcs2Drive({ buat: true }).catch(() => null);
  if (folderId) {
    const berkas = new File([buffer], nama, { type: MIME_XLSX });
    const ada = await findFileByExactName(folderId, nama);
    if (ada) await replaceFileContent(ada.id, berkas);
    else await uploadFileToFolder(folderId, berkas, `Acuan ECS2 tahun ${tahun} untuk generate ECS3 (diupload dari C-Fill)`);
    return { sumber: 'drive', tahun, nama, totalItem: items.length, terjadwal, namaSheet };
  }
  await simpanEcs2Lokal(tahun, nama, buffer);
  return { sumber: 'lokal', tahun, nama, totalItem: items.length, terjadwal, namaSheet };
}

/** Hapus acuan ECS2 satu tahun (Drive: ke Trash, bisa dipulihkan ~30 hari). */
export async function hapusEcs2(tahun) {
  const drive = await daftarEcs2Drive().catch(() => null);
  const target = drive?.find((f) => f.tahun === tahun);
  if (target) { await trashFile(target.id); return { sumber: 'drive' }; }
  await hapusEcs2Lokal(tahun);
  return { sumber: 'lokal' };
}

/** Buffer acuan ECS2 tahun itu (Drive dulu, lalu lokal), atau null. */
export async function ambilEcs2(tahun) {
  const drive = await daftarEcs2Drive().catch(() => null);
  const target = drive?.find((f) => f.tahun === tahun);
  if (target) return downloadFileArrayBuffer(target.id);
  return ambilEcs2Lokal(tahun).catch(() => null);
}

// ---------------------------------------------------------------- generate

/**
 * Susun ECS-3 satu bulan berbasis ECS2 tahun itu.
 * `templateBuffer` / `ecs2Buffer` boleh diberikan (file pilihan perangkat);
 * kalau kosong, template diambil dari Drive dan ECS2 dari acuan tersimpan
 * tahun tersebut. Bila acuan ECS2 tahun itu belum ada, error jelas —
 * tidak diam-diam memakai item template lama.
 * Return { berkas: { prepared, completed }, ringkasan }
 */
export async function buatEcs3({ bulan, tahun, templateBuffer = null, ecs2Buffer = null }) {
  const peringatanJadwal = [];
  const [rows, buffer, bufferEcs2] = await Promise.all([
    // Jadwal bulan itu belum ada (folder bulanan belum dibuat) bukan error:
    // ECS3 tetap digenerate dengan semua item B-G dan H s.d. Total kosong.
    bacaJadwalEcs3(bulan, tahun).catch((e) => {
      if (/Belum ada folder bulanan/.test(String(e?.message || e))) {
        peringatanJadwal.push({
          jenis: 'jadwal-kosong',
          pesan: `Jadwal Kunjungan MR ${BULAN_ECS3[bulan]} ${tahun} belum ada, jadi ECS3 dibuat tanpa angka Scheduled/Completed (semua item tetap tampil, kolom H sampai Total kosong).`,
        });
        return [];
      }
      throw e;
    }),
    templateBuffer ? Promise.resolve(templateBuffer) : ambilTemplateEcs3(),
    ecs2Buffer ? Promise.resolve(ecs2Buffer) : ambilEcs2(tahun),
  ]);
  if (!bufferEcs2) {
    throw new Error(
      `Acuan ECS2 tahun ${tahun} belum ada. Upload dulu ECS2 ${tahun} di menu "Acuan ECS2 per Tahun" ` +
      `di halaman ini, baru ECS3 ${BULAN_ECS3[bulan]} ${tahun} bisa digenerate dari item ECS2 tahun itu.`
    );
  }

  const { items, peringatan: pEcs2 } = await bacaEcs2Buffer(bufferEcs2);
  // Semua item ECS2 tahun itu tampil; yang tidak terjadwal bulan ini
  // tampil B-G dengan H s.d. Total kosong (aturan user 31 Des 2026).
  const itemsBulan = itemEcs2SemuaBulan(items, bulan);
  const itemTerjadwal = itemsBulan.filter((i) => i.terjadwal).length;

  const { pekerjaan, peringatan: pBaca, tanpaTag } = bacaPekerjaan(rows, { bulan, tahun });
  if (pekerjaan.length === 0 && peringatanJadwal.length === 0) {
    peringatanJadwal.push({
      jenis: 'jadwal-kosong',
      pesan: `Tidak ada pekerjaan bertag periode (1M/3M/6M/1Y) di Jadwal Kunjungan MR ${BULAN_ECS3[bulan]} ${tahun}, jadi ECS3 dibuat tanpa angka Scheduled/Completed (semua item tetap tampil, kolom H sampai Total kosong).`,
    });
  }

  const tpl = await muatTemplateEcs3(buffer);
  const { itemRows, bulanan } = siapkanBarisEcs2(tpl, itemsBulan);
  const plan = susunIsianEcs2(pekerjaan, itemRows, bulanan, new Set(tpl.kolomHari.keys()));
  // Dua berkas dari satu penyusunan. Ditulis berurutan karena memakai workbook yang sama.
  const prepared = await tulisEcs3(tpl, plan, { sertakanCompleted: false });
  const completed = await tulisEcs3(tpl, plan, { sertakanCompleted: true });

  const kunjungan = Object.entries(plan.kunjungan)
    .map(([kat, v]) => ({ kat, label: KATEGORI_LABEL[kat] || kat, ...v }))
    .sort((a, b) => b.jadwal - a.jadwal);

  const peringatanRencana = plan.rencanaTidakSama.slice(0, 30).map(({ item, totalScheduled, qtyBulan }) => ({
    jenis: 'rencana',
    pesan: `Item "${item.description} — ${item.workContent.split('\n')[0].slice(0, 70)}" (${item.location.split('\n')[0]}, ${item.frequency}): rencana ECS2 bulan ini ${qtyBulan}, total Scheduled dari Jadwal Kunjungan MR ${totalScheduled}. Kolom H tetap memakai rencana ECS2, silakan dicek.`,
  }));
  if (plan.rencanaTidakSama.length > peringatanRencana.length) {
    peringatanRencana.push({
      jenis: 'rencana',
      pesan: `…dan ${plan.rencanaTidakSama.length - peringatanRencana.length} item lain yang total Scheduled-nya tidak sama dengan rencana ECS2 bulan ini.`,
    });
  }

  return {
    berkas: {
      prepared: { buffer: prepared, nama: namaFileEcs3(bulan, tahun, 'prepared') },
      completed: { buffer: completed, nama: namaFileEcs3(bulan, tahun, 'completed') },
    },
    ringkasan: {
      total: pekerjaan.length,
      selesai: pekerjaan.filter((p) => p.selesai).length,
      belum: pekerjaan.filter((p) => !p.selesai).length,
      tanpaTag,
      kunjungan,
      ecs2: { tahun, totalItem: items.length, itemBulan: itemTerjadwal, rencanaTidakSama: plan.rencanaTidakSama.length },
      peringatan: [...peringatanJadwal, ...pEcs2, ...pBaca, ...plan.peringatan, ...peringatanRencana],
    },
  };
}
