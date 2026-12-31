/**
 * ecs2Excel.js — membaca file ECS2 (.xlsx) menjadi daftar item tahunan.
 * Library exceljs dimuat dinamis seperti ecs3Excel.js. Sheet yang dipakai
 * adalah sheet pertama yang headernya dikenali bacaEcs2 (bukan hardcode
 * nama sheet), supaya nama sheet berubah pun tetap terbaca.
 */
import { bacaEcs2 } from './ecs2.js';
import { teksSel } from './ecs3Excel.js';

function nilaiSel(v) {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && typeof v.result === 'number') return v.result;
  return teksSel(v);
}

/** Grid nilai satu worksheet (indeks 0 = baris 1 / kolom A). */
export function gridWorksheet(ws) {
  const grid = [];
  const maksKolom = Math.max(ws.columnCount || 0, 26);
  for (let r = 1; r <= ws.rowCount; r++) {
    const baris = [];
    for (let c = 1; c <= maksKolom; c++) baris.push(nilaiSel(ws.getCell(r, c).value));
    grid.push(baris);
  }
  return grid;
}

/**
 * Parse buffer .xlsx ECS2. Return { items, peringatan, namaSheet }.
 * Melempar error berbahasa jelas bila file bukan ECS2 yang dikenali.
 */
export async function bacaEcs2Buffer(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  if (!wb.worksheets.length) throw new Error('File ECS2 tidak berisi sheet.');
  let errorTerakhir = null;
  for (const ws of wb.worksheets) {
    try {
      const hasil = bacaEcs2(gridWorksheet(ws));
      return { ...hasil, namaSheet: ws.name };
    } catch (e) {
      errorTerakhir = e;
    }
  }
  throw errorTerakhir || new Error('File ECS2 tidak dikenali.');
}
