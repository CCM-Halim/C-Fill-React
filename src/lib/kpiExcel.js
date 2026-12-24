// kpiExcel.js — baca & tulis workbook KPI Kertas Kerja (exceljs dinamis).
// File template diunggah pengguna (memuat data personil, tidak disematkan
// ke repo); workbook yang sama ditulis kembali dengan sel manual terisi
// ulang, rumus/gaya/sheet lain dipertahankan.
import { bacaIsianKpi, tulisIsianKpi } from './kpiKertasKerja';

async function muatExcelJs() {
  return (await import('exceljs')).default;
}

/** Baca file template -> { workbook, isian } (isian manual saat ini). */
export async function bacaTemplateKpi(file) {
  const ExcelJS = await muatExcelJs();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  return { workbook, isian: bacaIsianKpi(workbook) };
}

/** Terapkan isian ke workbook dan kembalikan Blob xlsx siap unduh. */
export async function buatBlobKpi(workbook, isian) {
  tulisIsianKpi(workbook, isian);
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
