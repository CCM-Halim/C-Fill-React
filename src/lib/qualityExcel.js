/**
 * qualityExcel.js — baca & tulis workbook Quality Reports (exceljs, dimuat dinamis).
 *
 * muatQuality(buffer)  -> membaca semua baris tabel di sheet bernomor ("1. ...", "7. ...")
 * tulisQuality(...)    -> menulis isian form lalu menggeser workbook ke tahun baru
 *
 * Penggeseran tahun:
 *   - sheet "ECD 1 (2026)" diganti nama "ECD 1 (2027)" + rujukan dari Pemeriksaan Harian
 *   - 92 tanggal Pemeriksaan Harian (G7:CT7) digeser ke 1 Juli - 30 September tahun baru
 * Perbaikan rumus (hanya bila pola yang dikenal ditemukan):
 *   - rumus khusus Google Sheets (FILTER via __xludf) -> SUMIF yang jalan di Excel
 *   - persen Unqualified pada baris Subtotal ECD (I/H salah, seharusnya I/F)
 *   - Pemeriksaan Harian yang merujuk sheet beda dari baris ECD-nya (mis. baris 149)
 * Baris di luar kuartal Juli-September (mis. pemeriksaan Oktober) tidak disentuh.
 */
import { teksSel } from './ecs3Excel.js';
import { KOLOM_HASIL, NILAI_HASIL, NILAI_K, tahunSumber, pilihBarisTarget, namaSheetEcd, KUARTAL } from './qualityReports.js';

const KOLOM_NOMOR = { D: 4, E: 5, F: 6, G: 7, H: 8 };
const KOL_LOKASI = 3;
const KOL_TANGGAL = 9;
const KOL_K = 11;
const BARIS_DATA_MULAI = 11;
const PH = 'Pemeriksaan Harian';
const PH_BARIS_TANGGAL = 7;
const PH_KOL_AWAL = 7;   // G
const PH_KOL_AKHIR = 98; // CT (92 hari)

const sheetBernomor = (ws) => /^\d+\.\s/.test(ws.name);

/** Muat workbook; return { wb, baris, tahun, target } (target = baris yang akan diperbarui). */
export async function muatQuality(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const baris = [];
  for (const ws of wb.worksheets.filter(sheetBernomor)) {
    for (let r = BARIS_DATA_MULAI; r <= ws.rowCount; r++) {
      const b = teksSel(ws.getCell(r, 2).value).trim();
      if (!b || /register form/i.test(b)) break;
      const dh = {};
      for (const kol of KOLOM_HASIL) {
        const v = ws.getCell(r, KOLOM_NOMOR[kol]).value;
        dh[kol] = typeof v === 'string' ? v.trim() : null; // angka/rumus (mis. panjang kabel) tidak disentuh
      }
      const t = ws.getCell(r, KOL_TANGGAL).value;
      baris.push({
        sheet: ws.name,
        row: r,
        lokasi: teksSel(ws.getCell(r, KOL_LOKASI).value),
        dh,
        tanggal: t instanceof Date ? t : null,
        k: teksSel(ws.getCell(r, KOL_K).value).trim(),
      });
    }
  }
  const tahun = tahunSumber(baris);
  if (!tahun) throw new Error('Tidak ada tanggal pemeriksaan Juli-September di workbook ini, jadi tahun sumbernya tidak bisa ditentukan.');
  return { wb, baris, tahun, target: pilihBarisTarget(baris, tahun) };
}

/** Ubah rumus FILTER ala Google Sheets (dibungkus __xludf.DUMMYFUNCTION) menjadi SUMIF. */
export function rumusSumif(formula) {
  const m = String(formula).match(/__xludf\.DUMMYFUNCTION\("(.*)"\)/);
  if (!m) return null;
  const inner = m[1].replace(/""/g, '"');
  const p = inner.match(
    /^SUM\(IFERROR\(FILTER\('(.+?)'!\$([A-Z]+)\$(\d+):\$([A-Z]+)\$(\d+)(\/1000)?,'.+?'!\$I\$(\d+):\$I\$(\d+)=(\$?[A-Z]+\$?\d+)\),0\)\)$/
  );
  if (!p) return null;
  const [, sheet, kol, a, , b, bagi, ia, ib, ref] = p;
  return `SUMIF('${sheet}'!$I$${ia}:$I$${ib},${ref},'${sheet}'!$${kol}$${a}:$${kol}$${b})${bagi || ''}`;
}

const isRumus = (v) => v && typeof v === 'object' && (v.formula !== undefined || v.sharedFormula !== undefined);
const namaSheetDariRumus = (f) => (String(f).match(/'([^']+)'!/) || [])[1] || null;

/**
 * Tulis isian form lalu geser ke tahun baru.
 *   isian: { "<sheet>|<baris>": { tanggal:'YYYY-MM-DD', dh:{D..H}, k } }
 * Return { buffer, ringkas: { diubah, tanpaTanggal, rumusDiperbaiki[], catatan[] } }
 */
export async function tulisQuality(q, isian, tahunBaru) {
  const { wb, target, tahun: tahunLama } = q;
  const rumusDiperbaiki = [];
  const catatan = [];

  // 1. Isi baris target dari form.
  let diubah = 0;
  let tanpaTanggal = 0;
  for (const b of target) {
    const e = isian[`${b.sheet}|${b.row}`];
    if (!e || !e.tanggal) { tanpaTanggal += 1; continue; }
    const ws = wb.getWorksheet(b.sheet);
    const [y, m, d] = e.tanggal.split('-').map(Number);
    ws.getCell(b.row, KOL_TANGGAL).value = new Date(Date.UTC(y, m - 1, d));
    for (const kol of KOLOM_HASIL) {
      if (NILAI_HASIL.includes(b.dh[kol]) && NILAI_HASIL.includes(e.dh?.[kol])) ws.getCell(b.row, KOLOM_NOMOR[kol]).value = e.dh[kol];
    }
    if (NILAI_K.includes(b.k) && NILAI_K.includes(e.k)) ws.getCell(b.row, KOL_K).value = e.k;
    diubah += 1;
  }

  // 2. Geser tahun: nama sheet ECD + rujukannya + tanggal Pemeriksaan Harian.
  const ph = wb.getWorksheet(PH);
  const namaLama = namaSheetEcd(tahunLama);
  const namaBaru = namaSheetEcd(tahunBaru);
  const ecd = wb.getWorksheet(namaLama);
  if (tahunBaru !== tahunLama && ecd) {
    ecd.name = namaBaru;
    if (ph) {
      for (let r = 1; r <= ph.rowCount; r++) {
        for (let c = 1; c <= PH_KOL_AKHIR; c++) {
          const v = ph.getCell(r, c).value;
          if (isRumus(v) && typeof v.formula === 'string' && v.formula.includes(`'${namaLama}'!`)) {
            ph.getCell(r, c).value = { formula: v.formula.split(`'${namaLama}'!`).join(`'${namaBaru}'!`) };
          }
        }
      }
    }
  }
  const ecdAktif = wb.getWorksheet(namaBaru) || ecd;
  if (ph) {
    for (let i = 0; i <= PH_KOL_AKHIR - PH_KOL_AWAL; i++) {
      ph.getCell(PH_BARIS_TANGGAL, PH_KOL_AWAL + i).value = new Date(Date.UTC(tahunBaru, KUARTAL.awal - 1, 1 + i));
    }
  }

  // 3. Perbaikan rumus.
  //    Sheet yang dirujuk ECD per baris (kolom F). Dipakai untuk mendeteksi rujukan yang tertukar.
  const rujukEcd = new Map(); // nama sheet -> [baris ECD]
  if (ecdAktif) {
    for (let r = 8; r <= ecdAktif.rowCount; r++) {
      const f = ecdAktif.getCell(r, 6).value;
      const nm = isRumus(f) && f.formula ? namaSheetDariRumus(f.formula) : null;
      if (nm) rujukEcd.set(nm, [...(rujukEcd.get(nm) || []), r]);
    }
    for (const [nm, rs] of rujukEcd) {
      if (rs.length > 1) catatan.push(`ECD 1 baris ${rs.join(' dan ')} merujuk sheet yang sama ("${nm}"). Cek apakah salah satunya perlu sheet sendiri.`);
    }
  }
  if (ph) {
    for (let r = 8; r <= ph.rowCount; r++) {
      let sheetEcd = null;
      const fE = ecdAktif ? ecdAktif.getCell(r, 6).value : null;
      if (isRumus(fE) && fE.formula) sheetEcd = namaSheetDariRumus(fE.formula);
      let n = 0;
      for (let c = PH_KOL_AWAL; c <= PH_KOL_AKHIR; c++) {
        const cell = ph.getCell(r, c);
        let f = isRumus(cell.value) && cell.value.formula ? cell.value.formula : null;
        if (!f) continue;
        const sumif = rumusSumif(f);
        if (sumif) { f = sumif; n += 1; }
        const sheetPh = namaSheetDariRumus(f);
        if (sheetEcd && sheetPh && sheetPh !== sheetEcd && wb.getWorksheet(sheetEcd)) {
          // Hanya perbaiki rujukan yang jelas tertukar: sheet yang dirujuk milik baris ECD lain.
          const milikLain = (rujukEcd.get(sheetPh) || []).some((x) => x !== r);
          if (wb.getWorksheet(sheetPh) && milikLain) {
            f = f.split(`'${sheetPh}'!`).join(`'${sheetEcd}'!`);
            n += 1;
          }
        }
        if (sheetPh && !wb.getWorksheet(sheetPh) && !/^IFERROR\(/.test(f)) {
          // Sheet yang dirujuk tidak ada -> #REF! yang merambat ke total. Bungkus supaya bernilai 0.
          f = `IFERROR(${f},0)`;
          n += 1;
          if (c === PH_KOL_AWAL) {
            catatan.push(`Pemeriksaan Harian baris ${r} merujuk sheet "${sheetPh}" yang tidak ada di workbook, jadi dihitung 0 (ECD merujuk "${sheetEcd || '-'}"). Tambahkan sheet itu bila memang ada datanya.`);
          }
        }
        if (n) cell.value = { formula: f };
      }
      if (n) rumusDiperbaiki.push(`${PH} baris ${r}`);
    }
  }
  if (ecdAktif) {
    for (let r = 8; r <= ecdAktif.rowCount; r++) {
      if (teksSel(ecdAktif.getCell(r, 3).value).trim() !== 'Subtotal') continue;
      const v = ecdAktif.getCell(r, 10).value;
      if (isRumus(v) && new RegExp(`^I${r}/H${r}\\*100%$`).test(String(v.formula || ''))) {
        ecdAktif.getCell(r, 10).value = { formula: `I${r}/F${r}*100%` };
        rumusDiperbaiki.push(`ECD 1 baris ${r} (persen Unqualified)`);
      }
    }
  }

  // 4. Buang hasil hitung lama (tahun lalu) pada rumus; Excel/Sheets menghitung ulang saat dibuka.
  const bersihkan = (ws, barisMin, barisMax, kolMin, kolMax) => {
    for (let r = barisMin; r <= barisMax; r++) {
      for (let c = kolMin; c <= kolMax; c++) {
        const v = ws.getCell(r, c).value;
        if (isRumus(v) && v.result !== undefined) {
          const { result, ...tanpa } = v;
          ws.getCell(r, c).value = tanpa;
        }
      }
    }
  };
  for (const ws of wb.worksheets.filter(sheetBernomor)) bersihkan(ws, 7, 7, 6, 11);
  if (ecdAktif) bersihkan(ecdAktif, 1, ecdAktif.rowCount, 1, 20);
  if (ph) bersihkan(ph, 1, ph.rowCount, 1, PH_KOL_AKHIR + 2);

  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, ringkas: { diubah, tanpaTanggal, rumusDiperbaiki, catatan } };
}
