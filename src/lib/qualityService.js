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
import { catatLogReports } from './dataBersamaService';
import { pilihFolderTahunEcs3 } from './ecs3';
import { bacaKunjungan, namaFileQuality, pilihSumberQuality, KUARTAL } from './qualityReports';

export const QUALITY_FOLDER_ID = import.meta.env.VITE_QUALITY_FOLDER_ID || '1D9cQbyMiM7tJgqb0LesmabIKgwWp56zM';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
const TAB_JADWAL = ['Jadwal Kunjungan MR', 'Jadwal Kunjungan MR New', 'jadwal kunjungan MR New'];

/**
 * Cari workbook sumber di folder Quality Reports dan SEMUA subfoldernya
 * (sampai 3 tingkat, bukan hanya folder bernama tahun — workbook bisa ada di
 * folder "ECD-1", "Arsip", dsb). Nama file dikenali longgar dan tahun sumber
 * dipilih oleh pilihSumberQuality: tahun sebelum tahun laporan yang terbaru,
 * atau cadangan tahun yang sama/terdekat dengan peringatan.
 * Return { id, nama, tahun, peringatan } atau null.
 */
export async function cariSumberQuality(tahunBaru) {
  const entries = [];
  const antre = [{ id: QUALITY_FOLDER_ID, dalam: 0, tahunFolder: null }];
  const sudah = new Set();
  while (antre.length && sudah.size <= 60) {
    const { id, dalam, tahunFolder } = antre.shift();
    if (sudah.has(id)) continue;
    sudah.add(id);
    let isi;
    try {
      isi = await listFilesInFolder(id);
    } catch (e) {
      if (dalam === 0) throw e; // folder induk tak terbaca: itu error sungguhan
      continue; // subfolder tak terbaca: lewati
    }
    for (const f of isi) {
      if (f.mimeType === MIME_FOLDER) {
        if (dalam < 3) {
          const m = /(?<![0-9])(20\d\d)(?![0-9])/.exec(String(f.name || ''));
          antre.push({ id: f.id, dalam: dalam + 1, tahunFolder: m ? Number(m[1]) : tahunFolder });
        }
      } else {
        entries.push({ ...f, tahunFolder });
      }
    }
  }
  return pilihSumberQuality(entries, tahunBaru);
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
  await catatLogReports('Quality Reports', diganti ? `Simpan Quality Reports ${tahun} ke Drive (diganti)` : `Simpan Quality Reports ${tahun} ke Drive`, nama);
  return { nama, folderTahun: folder.name, folderLink: `https://drive.google.com/drive/folders/${folder.id}`, folderBaru, diganti, link };
}
