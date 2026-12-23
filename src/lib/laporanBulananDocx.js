/**
 * laporanBulananDocx.js — susun file .docx Laporan Bulanan mengikuti struktur
 * template Laporan_Bulanan_UPT_CCM_Halim_November_2026.docx.
 * Data masuk sudah dihitung lib/laporanBulanan.js; modul ini hanya tampilan.
 */
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, BorderStyle, WidthType, VerticalAlign, ImageRun,
} from 'docx';
import { tandaTanganDandyBytes } from './tandaTanganDandy.js';
import {
  BULAN_ID, LABEL_PERIODE, formatTanggalPanjang, formatTanggalSingkat,
  tanggalAkhirBulan, kalimatProgress, kalimatCp,
} from './laporanBulanan.js';
import { PERIODS } from './jadwalProgress.js';

const GARIS = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
const BORDER_TABEL = {
  top: GARIS, bottom: GARIS, left: GARIS, right: GARIS,
  insideHorizontal: GARIS, insideVertical: GARIS,
};

function para(teks, { bold = false, center = false, size = 22, after = 80, indentLeft = 0 } = {}) {
  return new Paragraph({
    alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT,
    spacing: { after },
    ...(indentLeft ? { indent: { left: indentLeft } } : {}),
    children: [new TextRun({ text: String(teks ?? ''), bold, size })],
  });
}

function sel(teks, { bold = false, center = false } = {}) {
  return new TableCell({
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT,
      spacing: { after: 0 },
      children: [new TextRun({ text: String(teks ?? ''), bold, size: 20 })],
    })],
  });
}

function tabel(baris, lebarPersen) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: lebarPersen.map((p) => Math.round((p / 100) * 9350)),
    borders: BORDER_TABEL,
    rows: baris.map((r) => new TableRow({ children: r })),
  });
}

const kosong = (n) => Array.from({ length: n }, () => sel(''));

/**
 * data: {
 *   bulanIdx, tahun, kondisiUmum, progress (ringkasProgress),
 *   gangguan: [...], cp: [...], luarRencana: [...], personel: [...],
 *   kendala: [string], rencanaBulanDepan: [string]
 * }
 * Return Blob .docx.
 */
export async function buatDocxLaporan(data) {
  const { bulanIdx, tahun } = data;
  const bulanNama = BULAN_ID[bulanIdx];
  const isi = [];

  isi.push(para('Laporan Bulanan Departemen Fixed Asset Biro – Telekomunikasi', { bold: true, center: true, size: 24 }));
  isi.push(para('UPT Communication Comprehensive Maintenance Halim-Karawang', { bold: true, center: true, size: 24 }));
  isi.push(para(`Laporan Periode Bulan ${bulanNama} ${tahun}`, { bold: true, center: true, size: 24, after: 200 }));

  isi.push(para('I. Status Pelaksanaan Rencana Perawatan', { bold: true, after: 120 }));

  isi.push(para('1. Kondisi peralatan communication'));
  isi.push(para(data.kondisiUmum));

  isi.push(para('2. Progres pekerjaan'));
  isi.push(tabel([
    [sel('UPT', { bold: true, center: true }),
      ...PERIODS.map((p) => sel(LABEL_PERIODE[p], { bold: true, center: true }))],
    [sel('', { center: true }),
      sel('Rencana/Realisasi', { center: true }), sel('', { center: true }),
      sel('', { center: true }), sel('', { center: true })],
    [sel('Halim', { center: true }),
      ...PERIODS.map((p) => sel(data.progress.perPeriode[p].teks, { center: true }))],
    [sel('Tegalluar', { center: true }), ...kosong(4)],
    [sel('NMC', { center: true }), ...kosong(4)],
  ], [20, 20, 20, 20, 20]));
  isi.push(para(kalimatProgress(bulanIdx, tahun, data.progress.persen), { after: 160 }));

  // Down Grade C3: dikosongkan (ranah UPT lain, keputusan pengguna).
  isi.push(para('3. Down Grade C3'));
  isi.push(tabel([
    ['No.', 'Tanggal', 'Train No', 'Locomotive No', 'MSISDN', 'Lokasi Gangguan', 'Penyebab']
      .map((h) => sel(h, { bold: true, center: true })),
    ...Array.from({ length: 6 }, (_, i) => [sel(`${i + 1}.`, { center: true }), ...kosong(6)]),
  ], [6, 14, 14, 16, 14, 18, 18]));
  isi.push(para('', { after: 120 }));

  isi.push(para('4. Laporan dan Penanganan Gangguan peralatan (malfungsi)'));
  isi.push(tabel([
    [sel('No.', { bold: true, center: true }),
      sel('Tanggal Laporan', { bold: true, center: true }),
      sel('Tanggal TL', { bold: true, center: true }),
      sel('Detail Gangguan', { bold: true, center: true }),
      sel('Status', { bold: true, center: true })],
    ...(data.gangguan.length
      ? data.gangguan.map((g, i) => [
        sel(`${i + 1}.`, { center: true }),
        sel(formatTanggalSingkat(g.tanggal), { center: true }),
        sel(g.tanggalTl ? formatTanggalSingkat(g.tanggalTl) : '-', { center: true }),
        sel(g.detail),
        sel(g.status, { center: true }),
      ])
      : [[sel('1.', { center: true }), ...kosong(4)]]),
  ], [7, 16, 16, 46, 15]));
  isi.push(para('', { after: 120 }));

  isi.push(para('5. Perintah kerja dan status konstruksi'));
  isi.push(para(kalimatCp(bulanIdx, tahun, data.cp.length)));
  isi.push(tabel([
    [sel('No.', { bold: true, center: true }),
      sel('Tanggal', { bold: true, center: true }),
      sel('No.CP', { bold: true, center: true }),
      sel('Detail Pekerjaan', { bold: true, center: true })],
    ...(data.cp.length
      ? data.cp.map((c, i) => [
        sel(`${i + 1}.`, { center: true }),
        sel(formatTanggalSingkat(c.tanggal), { center: true }),
        sel(c.noCp, { center: true }),
        sel(c.detail),
      ])
      : [[sel('1.', { center: true }), ...kosong(3)]]),
  ], [7, 16, 18, 59]));
  isi.push(para('', { after: 120 }));

  isi.push(para('6. Pekerjaan di luar rencana'));
  isi.push(tabel([
    [sel('No.', { bold: true, center: true }),
      sel('Tanggal', { bold: true, center: true }),
      sel('Detail Pekerjaan', { bold: true, center: true }),
      sel('Catatan', { bold: true, center: true })],
    ...(data.luarRencana.length
      ? data.luarRencana.map((p, i) => [
        sel(`${i + 1}.`, { center: true }),
        sel(formatTanggalSingkat(p.tanggal), { center: true }),
        sel(p.lokasi && !p.detail.includes(p.lokasi) ? `${p.detail} di ${p.lokasi}` : p.detail),
        sel(p.catatan),
      ])
      : [[sel('1.', { center: true }), ...kosong(3)]]),
  ], [7, 16, 47, 30]));
  isi.push(para('', { after: 120 }));

  isi.push(para('7. Kondisi Personel'));
  isi.push(tabel([
    [sel('No', { bold: true, center: true }),
      sel('Nama', { bold: true, center: true }),
      sel('UPT', { bold: true, center: true }),
      sel('Hadir', { bold: true, center: true }),
      sel('Cuti', { bold: true, center: true }),
      sel('Sakit', { bold: true, center: true })],
    [sel('', { center: true }), sel('', { center: true }), sel('', { center: true }),
      sel('Kehadiran (Hari)', { bold: true, center: true }), sel('', { center: true }), sel('', { center: true })],
    ...(data.personel.length
      ? data.personel.map((p, i) => [
        sel(`${i + 1}.`, { center: true }),
        sel(p.nama),
        sel(p.upt, { center: true }),
        sel(p.hadir || '', { center: true }),
        sel(p.cuti || '', { center: true }),
        sel(p.sakit || '', { center: true }),
      ])
      : [[sel('1.', { center: true }), ...kosong(5)]]),
  ], [7, 40, 13, 14, 13, 13]));
  isi.push(para('', { after: 120 }));

  isi.push(para('8. Kendala yang dihadapi'));
  data.kendala.filter(Boolean).forEach((k, i) => {
    isi.push(para(`${String.fromCharCode(97 + i)}. ${k}`));
  });

  isi.push(para('9. Rencana bulan depan'));
  data.rencanaBulanDepan.filter(Boolean).forEach((r, i) => {
    isi.push(para(`${String.fromCharCode(97 + i)}. ${r}`));
  });

  isi.push(para('II. Lain - Lain', { bold: true, after: 200 }));

  // Blok tanda tangan mengikuti template November 2026: kotak di kanan
  // halaman, teks tengah; "PT. KCIC / Dep. Fixed Asset" 10,5pt, gambar
  // tanda tangan 2,28 x 1,94 inci, lalu nama/jabatan/tanggal akhir bulan
  // 7,5pt. Indent kiri menempatkan blok selebar +-3,2 inci di kanan.
  const ttd = { center: true, indentLeft: 5400 };
  isi.push(para('PT. KCIC', { ...ttd, size: 21, after: 20 }));
  isi.push(para('Dep. Fixed Asset', { ...ttd, size: 21, after: 60 }));
  isi.push(new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 60 },
    indent: { left: 5400 },
    children: [new ImageRun({
      type: 'jpg',
      data: tandaTanganDandyBytes(),
      transformation: { width: 219, height: 186 },
    })],
  }));
  isi.push(para('Dandy Puji Setiawan', { ...ttd, size: 15, after: 20 }));
  isi.push(para('Foreman Communication Comprehensive Maintenance Halim', { ...ttd, size: 15, after: 20 }));
  isi.push(para(formatTanggalPanjang(tanggalAkhirBulan(bulanIdx, tahun)), { ...ttd, size: 15, after: 0 }));

  const doc = new Document({
    sections: [{
      properties: {
        page: { margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } },
      },
      children: isi,
    }],
  });
  return Packer.toBlob(doc);
}
