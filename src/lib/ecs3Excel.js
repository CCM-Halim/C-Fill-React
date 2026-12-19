/**
 * ecs3Excel.js — membaca template ECS-3 (.xlsx) dan menulis isiannya.
 *
 * Memakai exceljs supaya sel gabungan, warna, border, dan lebar kolom template
 * tetap utuh. Library dimuat dinamis (hanya saat halaman ECS-3 dipakai) agar
 * tidak membebani aplikasi utama.
 *
 * Tata letak template (sheet pertama):
 *   baris 4 = header: kolom tanggal (angka 1..30/31) lalu "Total"
 *   baris 5 dst = pasangan baris: "Scheduled" (baris r) + "Completed" (baris r+1)
 *   kolom C lokasi, E isi pekerjaan, G frekuensi, H jumlah terjadwal sebulan, I Scheduled/Completed
 *   berhenti di baris "Prepare by".
 */
import { petaTemplate, totalPerBaris } from './ecs3.js';

const BARIS_HEADER = 4;
const BARIS_MULAI = 5;
const KOLOM_C = 3;
const KOLOM_E = 5;
const KOLOM_G = 7;
const KOLOM_H = 8;
const KOLOM_I = 9;

/** Nilai sel (string / angka / rich text / formula) -> teks polos. */
export function teksSel(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((x) => x.text).join('');
    if (v.result !== undefined && v.result !== null) return String(v.result);
    if (v.text !== undefined) return String(v.text);
    if (v instanceof Date) return v.toISOString();
    return '';
  }
  return String(v);
}

/** 1 -> A, 27 -> AA */
export function hurufKolom(n) {
  let s = '';
  let x = n;
  while (x > 0) {
    const sisa = (x - 1) % 26;
    s = String.fromCharCode(65 + sisa) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

/**
 * Muat template dari ArrayBuffer. Return objek template yang dipakai tulisEcs3:
 * { wb, ws, skema, kolomHari: Map(tanggal -> nomor kolom), kolomTotal }
 */
export async function muatTemplateEcs3(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('File template tidak berisi sheet.');

  const kolomHari = new Map();
  let kolomTotal = null;
  const header = ws.getRow(BARIS_HEADER);
  for (let c = 1; c <= ws.columnCount; c++) {
    const v = teksSel(header.getCell(c).value).trim();
    if (/^\d{1,2}$/.test(v)) kolomHari.set(Number(v), c);
    else if (/^total$/i.test(v)) kolomTotal = c;
  }
  if (kolomHari.size < 28 || !kolomTotal) {
    throw new Error(
      'Template ECS-3 tidak dikenali: baris 4 harus berisi nomor tanggal (1, 2, 3 ...) lalu kolom "Total". ' +
      `Yang terbaca: ${kolomHari.size} kolom tanggal${kolomTotal ? '' : ', kolom Total tidak ada'}.`
    );
  }

  const baris = [];
  for (let r = BARIS_MULAI; r <= ws.rowCount; r++) {
    const c = teksSel(ws.getCell(r, KOLOM_C).value);
    if (/^prepare by/i.test(c.trim())) break;
    baris.push({
      row: r,
      c,
      e: teksSel(ws.getCell(r, KOLOM_E).value),
      g: teksSel(ws.getCell(r, KOLOM_G).value),
      i: teksSel(ws.getCell(r, KOLOM_I).value),
    });
  }
  const skema = petaTemplate(baris);
  if (skema.semuaBaris.length === 0) throw new Error('Template ECS-3 tidak punya baris "Scheduled".');
  return { wb, ws, skema, kolomHari, kolomTotal };
}

/**
 * Tulis hasil susunIsian ke template, hitung Total (kolom Total) dan jumlah
 * bulanan (kolom H). Return ArrayBuffer .xlsx siap diunduh.
 *
 * sertakanCompleted=false -> versi "Prepared": hanya baris Scheduled yang terisi,
 * baris Completed dibiarkan kosong. Aman dipanggil berkali-kali pada template
 * yang sama (area tanggal selalu dikosongkan dulu).
 */
export async function tulisEcs3(tpl, plan, { sertakanCompleted = true } = {}) {
  const { wb, ws, skema, kolomHari, kolomTotal } = tpl;
  const nomorKolom = [...kolomHari.values()];
  const kolomAwal = Math.min(...nomorKolom);
  const kolomAkhir = Math.max(...nomorKolom);
  const total = totalPerBaris(plan.sel);

  // 1. Kosongkan area tanggal supaya hasil selalu bersih dari isi lama.
  for (const r of skema.semuaBaris) {
    for (const col of nomorKolom) {
      ws.getCell(r, col).value = null;
      ws.getCell(r + 1, col).value = null;
    }
  }

  // 2. Isi angka per tanggal.
  for (const s of plan.sel) {
    const col = kolomHari.get(s.hari);
    ws.getCell(s.row, col).value = s.jadwal;
    if (sertakanCompleted) ws.getCell(s.row + 1, col).value = s.selesai;
  }

  // 3. Total per baris (kolom Total) + jumlah terjadwal sebulan (kolom H).
  //    Rumus ditulis eksplisit per baris (menggantikan shared formula template)
  //    lengkap dengan nilai hasilnya, supaya tampil benar di aplikasi pratinjau.
  const a = hurufKolom(kolomAwal);
  const b = hurufKolom(kolomAkhir);
  const hurufTotal = hurufKolom(kolomTotal);
  for (const r of skema.semuaBaris) {
    const t = total.get(r) || { jadwal: 0, selesai: 0 };
    const selesai = sertakanCompleted ? t.selesai : 0;
    ws.getCell(r, kolomTotal).value = { formula: `SUM(${a}${r}:${b}${r})`, result: t.jadwal };
    ws.getCell(r + 1, kolomTotal).value = { formula: `SUM(${a}${r + 1}:${b}${r + 1})`, result: selesai };
    const h = ws.getCell(r, KOLOM_H);
    (h.isMerged ? h.master : h).value = { formula: `${hurufTotal}${r}`, result: t.jadwal };
  }

  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  return wb.xlsx.writeBuffer();
}
