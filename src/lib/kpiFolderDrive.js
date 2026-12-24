// kpiFolderDrive.js — resolusi struktur folder Drive KPI (logika murni +
// penelusuran folder dengan fungsi list yang disuntikkan, agar bisa dites
// dengan fixture tanpa jaringan).
//
// Struktur dari pengguna (2026-12-24), folder akar
// 1Ib7632ArCwLuJKIDLeuqNAoFoP1VnxaE berisi:
//   1. "Perawatan instrumen" > folder bulan (jadwal perawatan instrumen).
//      Setelah Agustus data pindah ke spreadsheet Jadwal Kunjungan MR,
//      sheet perawatan instrumen (nama persis tidak diketahui pengguna).
//   2. "rencana kerja" > folder tahun > folder bulan.
//   3. "shift" > folder tahun > folder bulan (spreadsheet Shift BIPO +
//      PIC Shift).
// Nama folder dicocokkan longgar (case-insensitive, mengandung kata kunci),
// folder bulan boleh "9. September", "September 2026", dsb. (jadwalFolder.js).
import { parseBulanTahun, kandidatPersis, pilihFolderTahun, BULAN_ID } from './jadwalFolder.js';

export const KPI_ROOT_FOLDER_ID =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_KPI_FOLDER_ID)
  || '1Ib7632ArCwLuJKIDLeuqNAoFoP1VnxaE';

export const MIME_FOLDER = 'application/vnd.google-apps.folder';
export const MIME_SHEETS = 'application/vnd.google-apps.spreadsheet';

export const isFolderDrive = (f) => !f?.mimeType || f.mimeType === MIME_FOLDER;
export const isSpreadsheetDrive = (f) =>
  f?.mimeType === MIME_SHEETS || /spreadsheet|excel|\.xlsx?$/i.test(`${f?.mimeType || ''} ${f?.name || ''}`);

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Subfolder pertama yang namanya cocok pola; null bila tidak ada. */
export function pilihSubfolder(entries, pola) {
  const folders = (entries || []).filter(isFolderDrive);
  return folders.find((f) => pola.test(norm(f.name))) || null;
}

export const POLA_FOLDER = {
  shift: /(^|\b)shift(\b|$)/,
  rencanaKerja: /rencana\s*kerja/,
  perawatanInstrumen: /perawatan\s*instrumen|instrumen/,
};

/**
 * Pilih file spreadsheet terbaik di folder bulan.
 * Skor: spreadsheet Google > xlsx > file lain; nama mengandung kata kunci
 * sumber, nama/angka bulan, dan tahun menambah skor. Seri -> modifiedTime
 * terbaru. Return { file, kandidat: [nama...] } (file null bila kosong).
 */
export function pilihFileSpreadsheet(files, { bulanIdx, tahun, kataKunci = [] } = {}) {
  const semua = (files || []).filter((f) => !isFolderDrive(f));
  const skor = (f) => {
    const n = norm(f.name);
    let s = 0;
    if (f.mimeType === MIME_SHEETS) s += 40;
    else if (/excel|\.xlsx?$/i.test(`${f.mimeType || ''} ${f.name}`)) s += 25;
    else if (/csv/i.test(`${f.mimeType || ''} ${f.name}`)) s += 5;
    for (const k of kataKunci) if (n.includes(norm(k))) s += 12;
    if (bulanIdx != null) {
      const { bulan, tahun: th } = parseBulanTahun(f.name);
      if (bulan === bulanIdx) s += 10;
      if (th === tahun) s += 8;
      // Angka bulan berdiri sendiri, mis. "Shift 09 2026" / "2026-09".
      const angkaBulan = new RegExp(`(^|[^0-9])0?${bulanIdx + 1}([^0-9]|$)`);
      if (angkaBulan.test(n)) s += 4;
    }
    return s;
  };
  const urut = semua
    .map((f) => ({ f, s: skor(f) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s
      || String(b.f.modifiedTime || '').localeCompare(String(a.f.modifiedTime || '')));
  return {
    file: urut.length ? urut[0].f : null,
    kandidat: semua.map((f) => f.name),
  };
}

/**
 * Telusuri folder sumber menuju folder bulan target.
 * list(folderId) -> Promise<entries>. Mendukung:
 *   sumber > tahun > bulan | sumber > bulan | sumber > bulan (file langsung
 *   di folder sumber juga diterima: return folder = sumber itu sendiri).
 * Return { folderId, jalur: [nama folder...], isiBulan: entries folder bulan }
 * atau { gagal: alasan, jalur } — alasan menyebut isi folder yang ditemukan.
 */
export async function telusuriFolderBulan(list, sumber, { bulanIdx, tahun }) {
  const jalur = [sumber.name];
  let entries = await list(sumber.id);

  // Lapisan tahun (folder bernama persis tahun, atau mengandung tahun tanpa bulan).
  const folderTahun = pilihFolderTahun(entries, tahun)
    || entries.filter(isFolderDrive).find((f) => {
      const { bulan, tahun: th } = parseBulanTahun(f.name);
      return bulan === null && th === tahun;
    });
  if (folderTahun) {
    jalur.push(folderTahun.name);
    entries = await list(folderTahun.id);
  }

  const kandidat = kandidatPersis(entries.filter(isFolderDrive), bulanIdx, tahun);
  if (kandidat.length) {
    const folderBulan = kandidat[0].folder;
    jalur.push(folderBulan.name);
    return { folderId: folderBulan.id, jalur, isiBulan: await list(folderBulan.id) };
  }

  // File bulan langsung di folder ini (tanpa folder bulan).
  const adaFile = entries.some((f) => !isFolderDrive(f) && isSpreadsheetDrive(f));
  if (adaFile) return { folderId: sumber.id, jalur, isiBulan: entries, langsung: true };

  const isi = entries.map((f) => `"${f.name}"`).join(', ') || '(kosong)';
  return {
    gagal: `folder bulan ${BULAN_ID[bulanIdx]} ${tahun} tidak ditemukan di ${jalur.join(' > ')}. Isi folder terakhir: ${isi}.`,
    jalur,
  };
}

/**
 * Baris sheet perawatan instrumen -> items seformat parseJadwalItems.
 * Kolom dicari lewat header (tanggal/lokasi/personil/status/kegiatan);
 * tanpa header yang dikenali, diasumsikan tata letak Jadwal Kunjungan MR
 * (B tanggal, D lokasi, E kegiatan, J status) mulai kolom B.
 * Status kosong dianggap selesai hanya bila tidak ada kolom status sama
 * sekali; bila ada kolom status, harus Finish/selesai.
 */
export function parseBarisInstrumen(rows) {
  const teks = (v) => String(v ?? '').trim();
  let hdr = -1;
  let kol = null;
  (rows || []).slice(0, 10).forEach((row, r) => {
    if (hdr >= 0) return;
    const cari = (pola) => (row || []).findIndex((c) => pola.test(teks(c)));
    const k = {
      tanggal: cari(/tanggal|hari/i),
      lokasi: cari(/lokasi|site|stasiun|km/i),
      personil: cari(/personil|petugas|pekerja|pic/i),
      status: cari(/status|keterangan/i),
      kegiatan: cari(/kegiatan|pekerjaan|agenda/i),
    };
    if (k.tanggal >= 0 && (k.lokasi >= 0 || k.personil >= 0)) { hdr = r; kol = k; }
  });
  const items = [];
  if (hdr >= 0) {
    for (const row of rows.slice(hdr + 1)) {
      const lokasi = kol.lokasi >= 0 ? teks(row[kol.lokasi]) : '';
      const personilPekerja = kol.personil >= 0 ? teks(row[kol.personil]) : '';
      if (!lokasi && !personilPekerja) continue;
      items.push({
        tanggal: teks(row[kol.tanggal]),
        lokasi: lokasi || 'instrumen',
        kegiatan: /[136]M|1Y/i.test(kol.kegiatan >= 0 ? teks(row[kol.kegiatan]) : '') ? teks(row[kol.kegiatan]) : '1M',
        status: kol.status >= 0 ? teks(row[kol.status]) : 'Finish',
        personilPekerja,
      });
    }
    return items;
  }
  for (const row of rows || []) {
    if (!teks(row?.[2])) continue;
    items.push({
      tanggal: teks(row[0]), lokasi: teks(row[2]),
      kegiatan: /[136]M|1Y/i.test(teks(row[3])) ? teks(row[3]) : '1M', status: teks(row[8]), personilPekerja: '',
    });
  }
  return items;
}

/** Tab perawatan instrumen di spreadsheet Jadwal Kunjungan MR (setelah Agustus). */
export function cariTabInstrumen(tabs) {
  return (tabs || []).find((t) => /perawatan\s*instrumen/i.test(t))
    || (tabs || []).find((t) => /instrumen/i.test(t))
    || null;
}
