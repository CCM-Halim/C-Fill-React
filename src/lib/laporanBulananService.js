/**
 * laporanBulananService.js — sambungan jaringan fitur Laporan Bulanan (admin).
 *
 *   jadwal + Shift BIPO : spreadsheet Jadwal Kunjungan MR bulan laporan
 *   gangguan            : Log Book Gangguan (getAllLogGangguan, sama Dashboard)
 *   CP konstruksi       : folder Drive CP (file di folder itu + 1 tingkat subfolder)
 *   hasil               : .docx disimpan ke folder Drive laporan + bisa diunduh
 */
import { listFilesInFolder, findFileByExactName, uploadFileToFolder, replaceFileContent, downloadFileArrayBuffer } from './driveApi';
import { ekstrakItemTeksPdf } from './pdfTeks';
import { catatLogReports } from './dataBersamaService';
import { cariSpreadsheetJadwalBulan, getAllLogGangguan } from './cfillService';
import { resolveTabName, readRawRange } from './sheetsApi';
import { TAB_SHIFT_BIPO } from './tabNames';
import { parseJadwalItems } from './jadwalProgress';
import {
  ringkasProgress, pekerjaanLuarRencana, hitungKehadiran,
  pilihCpBulan, pilihGangguanLaporan, parseBarisCpDariItemPdf, susunDetailCp,
} from './laporanBulanan';

export const CP_FOLDER_ID =
  import.meta.env.VITE_CP_KONSTRUKSI_FOLDER_ID || '1EOoTUdtLEMvVRnjm46MsjvR0mVtQNChH';
export const LAPORAN_FOLDER_ID =
  import.meta.env.VITE_LAPORAN_BULANAN_FOLDER_ID || '1ZgKPzcCrgTMHN4u71_NutN373IjqMvYk';

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
export const TAB_JADWAL = ['Jadwal Kunjungan MR', 'Jadwal Kunjungan MR New', 'jadwal kunjungan MR New'];

/** File CP di folder CP + satu tingkat subfolder (mis. subfolder per bulan). */
export async function daftarFileCp() {
  const isi = await listFilesInFolder(CP_FOLDER_ID);
  const files = isi.filter((f) => f.mimeType !== MIME_FOLDER);
  for (const sub of isi.filter((f) => f.mimeType === MIME_FOLDER)) {
    try {
      const dalam = await listFilesInFolder(sub.id);
      files.push(...dalam.filter((f) => f.mimeType !== MIME_FOLDER));
    } catch { /* subfolder tak terbaca: lewati, file utama tetap diproses */ }
  }
  return files;
}

/**
 * Muat semua data laporan satu bulan. Kegagalan satu sumber (gangguan/CP)
 * tidak menggagalkan semuanya: dicatat sebagai peringatan dan bagian itu
 * dikosongkan, supaya admin tahu persis apa yang belum terisi.
 * Jadwal + Shift BIPO adalah sumber inti: kalau gagal, error dilempar.
 */
export async function muatDataLaporan(bulanIdx, tahun, onStatus = () => {}) {
  const peringatan = [];

  onStatus('Mencari spreadsheet Jadwal Kunjungan MR...');
  const jadwalId = await cariSpreadsheetJadwalBulan(bulanIdx, tahun);
  const tabJadwal = await resolveTabName(jadwalId, TAB_JADWAL);
  onStatus('Membaca jadwal kunjungan...');
  const jadwalRows = await readRawRange(jadwalId, tabJadwal, 'B3:O120');
  const items = parseJadwalItems(jadwalRows);
  const progress = ringkasProgress(items);
  const luar = pekerjaanLuarRencana(items, { bulanIdx, tahun });
  peringatan.push(...luar.peringatan);

  onStatus('Membaca sheet Shift BIPO...');
  let personel = [];
  let shiftRows = null; // dipakai lagi untuk jumlah shift malam per tanggal CP
  try {
    const tabShift = await resolveTabName(jadwalId, TAB_SHIFT_BIPO);
    shiftRows = await readRawRange(jadwalId, tabShift, 'A1:AL40');
    const kehadiran = hitungKehadiran(shiftRows, { bulanIdx, tahun });
    if (kehadiran.error) peringatan.push(kehadiran.error);
    personel = kehadiran.daftar;
    peringatan.push(...kehadiran.peringatan);
  } catch (e) {
    peringatan.push(`Sheet Shift BIPO tidak bisa dibaca: ${e.message || e}`);
  }

  onStatus('Membaca Log Book Gangguan...');
  let gangguan = [];
  try {
    const log = await getAllLogGangguan();
    if (!log.available) {
      peringatan.push(`Log Book Gangguan tidak tersedia: ${log.reason}`);
    } else {
      const pilihan = pilihGangguanLaporan(log.items, { bulanIdx, tahun });
      gangguan = pilihan.daftar;
      peringatan.push(...pilihan.peringatan);
      if (log.gagalDibaca?.length) {
        peringatan.push(`Tab Log Gangguan gagal dibaca: ${log.gagalDibaca.join('; ')}`);
      }
    }
  } catch (e) {
    peringatan.push(`Log Book Gangguan tidak bisa dibaca: ${e.message || e}`);
  }

  onStatus('Membaca folder CP konstruksi...');
  let cp = [];
  try {
    const pilihan = pilihCpBulan(await daftarFileCp(), { bulanIdx, tahun });
    cp = pilihan.daftar;
    peringatan.push(...pilihan.peringatan);
    // Detail CP dari ISI PDF (baris Dandy Puji), diunduh BERURUTAN satu per
    // satu supaya tidak menabrak kuota API. Gagal/tidak ketemu: detail dari
    // nama file tetap dipakai + peringatan, laporan tidak ikut gagal.
    for (const c of cp) {
      const pdf = c.mimeType === 'application/pdf' || /\.pdf$/i.test(c.namaFile);
      if (!pdf || !c.id) continue;
      onStatus(`Membaca isi PDF CP ${c.noCp || c.namaFile}...`);
      try {
        const itemPdf = await ekstrakItemTeksPdf(await downloadFileArrayBuffer(c.id));
        const hasil = parseBarisCpDariItemPdf(itemPdf);
        peringatan.push(...hasil.peringatan.map((w) => `${c.namaFile}: ${w}`));
        if (hasil.daftar.length) {
          // X dari shift malam BIPO & Q dari lokasi jadwal tanggal CP;
          // Y/Z dari PDF (Z jadi "Perawatan <tag>" bila jadwal bertag).
          c.detail = hasil.daftar.map((d) => {
            const susun = susunDetailCp(d, { shiftRows, jadwalItems: items });
            peringatan.push(...susun.peringatan.map((w) => `${c.namaFile}: ${w}`));
            return susun.detail;
          }).join('; ');
          c.detailDariPdf = true;
          if (hasil.daftar[0].tanggal) c.tanggal = hasil.daftar[0].tanggal;
          if (hasil.daftar.length > 1) {
            peringatan.push(`PDF CP "${c.namaFile}" memuat ${hasil.daftar.length} baris Dandy Puji, semuanya dimasukkan ke detail.`);
          }
        } else {
          peringatan.push(`Baris Dandy Puji tidak ditemukan di PDF CP "${c.namaFile}", detail diambil dari nama file.`);
        }
      } catch (e) {
        peringatan.push(`PDF CP "${c.namaFile}" tidak bisa dibaca (${e.message || e}), detail diambil dari nama file.`);
      }
    }
    cp.sort((a, b) => a.tanggal - b.tanggal || String(a.noCp).localeCompare(String(b.noCp)));
  } catch (e) {
    peringatan.push(`Folder CP konstruksi tidak bisa dibaca: ${e.message || e}`);
  }

  return {
    bulanIdx,
    tahun,
    progress,
    gangguan,
    cp,
    luarRencana: luar.daftar,
    personel,
    jumlahItemJadwal: items.length,
    peringatan,
  };
}

/** Simpan .docx ke folder Drive laporan; nama sama diganti isinya. */
export async function simpanLaporanKeDrive(nama, blob, keterangan = 'Laporan Bulanan otomatis dari C-Fill') {
  const file = new File([blob], nama, { type: MIME_DOCX });
  const ada = await findFileByExactName(LAPORAN_FOLDER_ID, nama);
  let hasil;
  if (ada) {
    await replaceFileContent(ada.id, file);
    hasil = { diganti: true, link: `https://drive.google.com/file/d/${ada.id}/view` };
  } else {
    const baru = await uploadFileToFolder(LAPORAN_FOLDER_ID, file, keterangan);
    hasil = { diganti: false, link: baru.webViewLink || `https://drive.google.com/file/d/${baru.id}/view` };
  }
  await catatLogReports('Laporan Bulanan', hasil.diganti ? 'Simpan laporan ke Drive (diganti)' : 'Simpan laporan ke Drive', nama);
  return hasil;
}
