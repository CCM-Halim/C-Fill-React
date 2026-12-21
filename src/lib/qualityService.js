/**
 * qualityService.js — sambungan jaringan untuk fitur Quality Reports (khusus admin).
 *
 *   sumber   : workbook tahun lalu di folder Drive Quality Reports (nama berpola
 *              "HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-2026.xlsx"),
 *              di folder induk atau di folder tahunnya.
 *   jadwal   : Jadwal Kunjungan MR Juli, Agustus, September tahun laporan (file yang sama
 *              dengan Dashboard), dibaca lewat Sheets API.
 *   hasil    : disimpan ke <folder Quality Reports>/<tahun>/ (folder tahun dibuat otomatis).
 */
import { listFilesInFolder, getOrCreateSubfolder, findFileByExactName, uploadFileToFolder, replaceFileContent } from './driveApi';
import { cariSpreadsheetJadwalBulan } from './cfillService';
import { resolveTabName, readRawRange } from './sheetsApi';
import { ambilTemplateEcs3 as unduhBerkasDrive } from './ecs3Service';
import { pilihFolderTahunEcs3 } from './ecs3';
import { bacaKunjungan, namaFileQuality, KUARTAL } from './qualityReports';

export const QUALITY_FOLDER_ID = import.meta.env.VITE_QUALITY_FOLDER_ID || '1D9cQbyMiM7tJgqb0LesmabIKgwWp56zM';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
const TAB_JADWAL = ['Jadwal Kunjungan MR', 'Jadwal Kunjungan MR New', 'jadwal kunjungan MR New'];
const POLA_SUMBER = /Quality_Analysis_Summary-(\d{4})\.xlsx$/i;

/**
 * Cari workbook sumber: file bertahun TERBARU yang masih lebih lama dari tahun laporan.
 * Return { id, nama, tahun } atau null.
 */
export async function cariSumberQuality(tahunBaru) {
  const kandidat = [];
  const periksa = (entries) => {
    for (const f of entries) {
      const m = POLA_SUMBER.exec(String(f.name || ''));
      if (m && Number(m[1]) < tahunBaru) kandidat.push({ id: f.id, nama: f.name, tahun: Number(m[1]) });
    }
  };
  const isi = await listFilesInFolder(QUALITY_FOLDER_ID);
  periksa(isi);
  const folderTahun = isi.filter((f) => f.mimeType === MIME_FOLDER && /(^|[^0-9])\d{4}([^0-9]|$)/.test(String(f.name || '')));
  for (const f of folderTahun) {
    try { periksa(await listFilesInFolder(f.id)); } catch { /* folder tak terbaca: lewati */ }
  }
  kandidat.sort((a, b) => b.tahun - a.tahun);
  return kandidat[0] || null;
}

export const unduhSumberQuality = (fileId) => unduhBerkasDrive(fileId);

/** Kunjungan 3M (Finish) Juli-September tahun laporan, gabungan tiga bulan. */
export async function bacaKunjunganKuartal(tahun) {
  const hasil = [];
  const peringatan = [];
  for (let bulan = KUARTAL.awal - 1; bulan <= KUARTAL.akhir - 1; bulan++) {
    try {
      const id = await cariSpreadsheetJadwalBulan(bulan, tahun);
      const tab = await resolveTabName(id, TAB_JADWAL);
      const rows = await readRawRange(id, tab, 'B3:O120');
      hasil.push(...bacaKunjungan(rows));
    } catch (e) {
      peringatan.push(`Jadwal bulan ${bulan + 1}/${tahun} tidak bisa dibaca: ${e.message || e}`);
    }
  }
  // Hari terakhir bulan bisa muncul di dua file jadwal: gabungkan yang sama.
  const lihat = new Set();
  const unik = hasil.filter((k) => {
    const kunci = `${k.tanggal.getTime()}|${k.lokasi}`;
    if (lihat.has(kunci)) return false;
    lihat.add(kunci);
    return true;
  });
  return { kunjungan: unik, peringatan };
}

/**
 * Simpan workbook hasil ke <folder>/<tahun>/. Folder tahun dibuat otomatis; file bernama
 * sama diganti isinya (versi lama tersimpan di riwayat versi Drive).
 */
export async function simpanQualityKeDrive(tahun, buffer) {
  let folder = pilihFolderTahunEcs3(await listFilesInFolder(QUALITY_FOLDER_ID), tahun);
  let folderBaru = false;
  if (!folder) {
    folder = { id: await getOrCreateSubfolder(QUALITY_FOLDER_ID, String(tahun)), name: String(tahun) };
    folderBaru = true;
  }
  const nama = namaFileQuality(tahun);
  const file = new File([buffer], nama, { type: MIME_XLSX });
  const ada = await findFileByExactName(folder.id, nama);
  let link;
  let diganti = false;
  if (ada) {
    await replaceFileContent(ada.id, file);
    diganti = true;
    link = `https://drive.google.com/file/d/${ada.id}/view`;
  } else {
    const baru = await uploadFileToFolder(folder.id, file, 'Quality Reports otomatis dari C-Fill');
    link = baru.webViewLink || `https://drive.google.com/file/d/${baru.id}/view`;
  }
  return { nama, folderTahun: folder.name, folderLink: `https://drive.google.com/drive/folders/${folder.id}`, folderBaru, diganti, link };
}
