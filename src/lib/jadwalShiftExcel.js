/**
 * jadwalShiftExcel.js — baca file shift bulan sebelumnya (acuan) dan tulis
 * file shift bulan tujuan dengan mengedit workbook acuan yang sama, supaya
 * warna, gaya, rumus, dan lebar kolom contoh dipertahankan.
 *
 * Tata letak contoh:
 * - "Shift BIPO": baris 4 nama hari, baris 5 header (C Nama, D NIP,
 *   E Contact person, F.. tanggal, AK Pagi, AL Siang, AM Malam, AN Libur,
 *   AO Hari kerja, AP Jam kerja), baris personil, baris total Shift
 *   Malam/Siang/Pagi/Libur. Personil reguler = baris di dalam rentang
 *   rumus total (contoh F5:F16 -> baris 6-16); baris di bawahnya
 *   (Dandy/Aziz) khusus/fleksibel, diisi manual, tidak ikut total.
 * - "PIC Laporan Shift": B tanggal, C/D/E PIC pagi/siang/malam,
 *   H nomor, I nama, J total PIC, M tanggal (=B), N/O/P kode PIC.
 * - "Klasemen Pengganti Libur": A nama, B sisa jam, C sisa hari (=B/8),
 *   D.. tanggal pengganti libur berwarna per shift. Menumpuk antarbulan.
 * - "Shift Lebaran": dihapus dari hasil.
 */
import {
  BULAN_SHIFT, HARI_SHIFT, jumlahHari, kunciTanggal,
} from './jadwalShift.js';
import { teksSel, hurufKolom } from './ecs3Excel.js';

const WARNA_BIPO = { P: 'FF92D050', S: 'FFFFFF00', M: 'FF00B0F0', L: 'FFFF0000' };
const WARNA_KLASEMEN = { P: 'FF00FF00', S: 'FFFFFF00', M: 'FF00B0F0' };

function isiWarna(cell, argb) {
  if (!argb) { cell.fill = { type: 'pattern', pattern: 'none' }; return; }
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb }, bgColor: { argb } };
}

function tanggalDariSel(v) {
  if (v instanceof Date) return { hari: v.getUTCDate(), bulan: v.getUTCMonth(), tahun: v.getUTCFullYear() };
  const m = String(v || '').trim().match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?/);
  if (!m) return null;
  const tahun = m[3] ? (Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3])) : null;
  return { hari: Number(m[1]), bulan: Number(m[2]) - 1, tahun };
}

/** Petakan sheet Shift BIPO: baris header, kolom tanggal, baris personil. */
function petaBipo(ws) {
  let barisHeader = -1; let kolomNama = 3;
  for (let r = 1; r <= Math.min(ws.rowCount, 12) && barisHeader < 0; r++) {
    for (let c = 1; c <= 8; c++) {
      if (/^nama$/i.test(teksSel(ws.getCell(r, c).value).trim())) { barisHeader = r; kolomNama = c; break; }
    }
  }
  if (barisHeader < 0) throw new Error('Sheet Shift BIPO tidak dikenali: header "Nama" tidak ditemukan.');
  const kolomTanggal = [];
  for (let c = kolomNama + 3; c <= ws.columnCount; c++) {
    const t = tanggalDariSel(ws.getCell(barisHeader, c).value);
    if (t) kolomTanggal.push({ kolom: c, ...t });
    else if (kolomTanggal.length) break;
  }
  if (kolomTanggal.length < 28) throw new Error('Sheet Shift BIPO tidak dikenali: kolom tanggal di baris header kurang dari 28.');
  const kolomAwal = kolomTanggal[0].kolom;
  const kolomAkhirMaks = kolomAwal + 30; // F..AJ untuk 31 hari
  // Baris personil: nama terisi, berhenti di label total Shift Malam dst.
  const barisPersonil = [];
  const barisTotal = {};
  for (let r = barisHeader + 1; r <= ws.rowCount; r++) {
    const nama = teksSel(ws.getCell(r, kolomNama).value).trim();
    const label = [kolomNama, kolomNama + 1].map((c) => teksSel(ws.getCell(r, c).value).trim()).join(' ');
    if (/shift malam/i.test(label)) barisTotal.M = r;
    else if (/shift siang/i.test(label)) barisTotal.S = r;
    else if (/shift pagi/i.test(label)) barisTotal.P = r;
    else if (/^libur/i.test(label.trim())) barisTotal.L = r;
    else if (nama) barisPersonil.push({ baris: r, nama });
    else if (barisPersonil.length && Object.keys(barisTotal).length) break;
  }
  if (!barisPersonil.length) throw new Error('Sheet Shift BIPO tidak punya baris personil.');
  // Reguler = baris di dalam rentang rumus total contoh (mis. COUNTIF(F5:F16)).
  let barisRegulerAkhir = barisPersonil[barisPersonil.length - 1].baris;
  const barisTotalPertama = Math.min(...Object.values(barisTotal));
  if (Number.isFinite(barisTotalPertama)) {
    const selRumus = ws.getCell(barisTotalPertama, kolomAwal).value;
    const rumus = (selRumus && typeof selRumus === 'object' && selRumus.formula) || teksSel(selRumus);
    const m = rumus.match(/COUNTIF\(\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?(\d+)/i);
    if (m) barisRegulerAkhir = Number(m[1]);
  }
  const personil = barisPersonil.map((p) => ({ ...p, reguler: p.baris <= barisRegulerAkhir }));
  const t0 = kolomTanggal.find((t) => t.tahun && t.hari > 12) || kolomTanggal.find((t) => t.tahun) || kolomTanggal[0];
  return {
    barisHeader, kolomNama, kolomTanggal, kolomAwal, kolomAkhirMaks,
    personil, barisTotal, barisRegulerAkhir,
    periode: t0.tahun ? { bulan: t0.bulan, tahun: t0.tahun } : null,
  };
}

function bacaPola(ws, peta, baris) {
  return peta.kolomTanggal.map(({ kolom }) => teksSel(ws.getCell(baris, kolom).value).trim().toUpperCase());
}

function bacaKlasemen(ws) {
  const hasil = new Map();
  if (!ws) return hasil;
  let barisHeader = -1;
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
    if (/^nama$/i.test(teksSel(ws.getCell(r, 1).value).trim())) { barisHeader = r; break; }
  }
  if (barisHeader < 0) return hasil;
  for (let r = barisHeader + 1; r <= ws.rowCount; r++) {
    const nama = teksSel(ws.getCell(r, 1).value).trim();
    if (!nama) continue;
    const selB = ws.getCell(r, 2).value;
    let sisaJam = 0;
    if (typeof selB === 'number') sisaJam = selB;
    else if (selB && typeof selB === 'object' && typeof selB.result === 'number') sisaJam = selB.result;
    let kolomTerakhir = 3;
    for (let c = 4; c <= ws.columnCount; c++) {
      if (ws.getCell(r, c).value !== null && ws.getCell(r, c).value !== '') kolomTerakhir = c;
    }
    hasil.set(nama.toLowerCase(), { nama, baris: r, sisaJam, kolomTerakhir });
  }
  return hasil;
}

/**
 * Baca acuan dari ArrayBuffer.
 * Return { personilReguler: [{nama, polaSebelumnya, sisaJamLama}],
 *          personilKhusus: [nama], periode, ringkasan }
 */
export async function bacaAcuanShift(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet('Shift BIPO') || wb.worksheets[0];
  if (!ws) throw new Error('File acuan tidak berisi sheet.');
  const peta = petaBipo(ws);
  const klasemen = bacaKlasemen(wb.getWorksheet('Klasemen Pengganti Libur'));
  const reguler = peta.personil.filter((p) => p.reguler).map((p) => ({
    nama: p.nama,
    polaSebelumnya: bacaPola(ws, peta, p.baris),
    sisaJamLama: klasemen.get(p.nama.toLowerCase())?.sisaJam || 0,
  }));
  if (reguler.length < 6) throw new Error(`Personil reguler terbaca hanya ${reguler.length}; minimal 6 untuk 2 orang per shift.`);
  // Periode acuan dari sheet PIC (tanggal lengkap); header BIPO contoh
  // sebagian berupa teks dd/mm tanpa tahun.
  let periode = peta.periode;
  const wsPic = wb.getWorksheet('PIC Laporan Shift');
  if (wsPic) {
    for (let r = 1; r <= Math.min(wsPic.rowCount, 8); r++) {
      const v = wsPic.getCell(r, 2).value;
      if (v instanceof Date) { periode = { bulan: v.getUTCMonth(), tahun: v.getUTCFullYear() }; break; }
    }
  }
  return {
    personilReguler: reguler,
    personilKhusus: peta.personil.filter((p) => !p.reguler).map((p) => p.nama),
    periode,
  };
}

/**
 * Tulis hasil generate ke workbook acuan.
 * hasil: { pola, pic, klasemenBulan } dari jadwalShift.js.
 * Return ArrayBuffer .xlsx.
 */
export async function tulisShift(buffer, { bulan, tahun, pola, pic, klasemenBulan }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const lebaran = wb.getWorksheet('Shift Lebaran');
  if (lebaran) wb.removeWorksheet(lebaran.id);

  const ws = wb.getWorksheet('Shift BIPO') || wb.worksheets[0];
  const peta = petaBipo(ws);
  const hariTotal = jumlahHari(bulan, tahun);
  const kolomAkhir = peta.kolomAwal + hariTotal - 1;
  const hurufAwal = hurufKolom(peta.kolomAwal);
  const hurufAkhir = hurufKolom(kolomAkhir);
  const kolomTotal = peta.kolomAkhirMaks + 1; // AK

  // Header tanggal + nama hari; kolom tanggal di luar jumlah hari dikosongkan.
  for (let d = 1; d <= 31; d++) {
    const kolom = peta.kolomAwal + d - 1;
    const selHari = ws.getCell(peta.barisHeader - 1, kolom);
    const selTgl = ws.getCell(peta.barisHeader, kolom);
    if (d <= hariTotal) {
      const tgl = new Date(Date.UTC(tahun, bulan, d));
      selHari.value = HARI_SHIFT[tgl.getUTCDay()];
      selTgl.value = tgl;
      selTgl.numFmt = 'dd"/"mm';
    } else {
      selHari.value = null;
      selTgl.value = null;
    }
  }

  for (const p of peta.personil) {
    for (let d = 1; d <= 31; d++) {
      const cell = ws.getCell(p.baris, peta.kolomAwal + d - 1);
      if (p.reguler && d <= hariTotal) {
        const kode = pola[p.nama]?.[d - 1] || '';
        cell.value = kode || null;
        isiWarna(cell, WARNA_BIPO[kode] || null);
      } else {
        // Personil khusus diisi manual; kolom di luar bulan dikosongkan.
        cell.value = null;
        isiWarna(cell, null);
      }
    }
    // AK-AP. Reguler mengikuti aturan jam user (C=8 ikut AP, AN=L+R+C,
    // AO hari kerja P/S/M/PM). Baris khusus mempertahankan rumus contohnya
    // (9/8/8) hanya rentangnya disesuaikan jumlah hari.
    const r = p.baris;
    const rentang = `$${hurufAwal}${r}:$${hurufAkhir}${r}`;
    const ak = hurufKolom(kolomTotal); const al = hurufKolom(kolomTotal + 1);
    const am = hurufKolom(kolomTotal + 2); const an = hurufKolom(kolomTotal + 3);
    if (p.reguler) {
      ws.getCell(r, kolomTotal).value = { formula: `COUNTIF(${rentang},"P")+COUNTIF(${rentang},"PM")` };
      ws.getCell(r, kolomTotal + 1).value = { formula: `COUNTIF(${rentang},"S")` };
      ws.getCell(r, kolomTotal + 2).value = { formula: `COUNTIF(${rentang},"M")+COUNTIF(${rentang},"PM")` };
      ws.getCell(r, kolomTotal + 3).value = { formula: `COUNTIF(${rentang},"L")+COUNTIF(${rentang},"R")+COUNTIF(${rentang},"C")` };
      ws.getCell(r, kolomTotal + 4).value = {
        formula: `COUNTIF(${rentang},"P")+COUNTIF(${rentang},"S")+COUNTIF(${rentang},"M")+COUNTIF(${rentang},"PM")`,
      };
      ws.getCell(r, kolomTotal + 5).value = {
        formula: `${ak}${r}*8+${al}${r}*6+${am}${r}*10+COUNTIF(${rentang},"C")*8`,
      };
    } else {
      // Baris khusus: pertahankan rumus contohnya (shared formula di file
      // contoh membuat AK Dandy = P saja, AK Aziz = P+PM, AM = M+PM,
      // AN = L, AO = SUM(AK:AM), AP = 9/8/8), rentang sesuaikan hari.
      const akLama = ws.getCell(r, kolomTotal).value;
      const akAdaPm = !!(akLama && typeof akLama === 'object' && akLama.formula && akLama.formula.includes('"PM"'));
      ws.getCell(r, kolomTotal).value = { formula: `COUNTIF(${rentang},"P")${akAdaPm ? `+COUNTIF(${rentang},"PM")` : ''}` };
      ws.getCell(r, kolomTotal + 1).value = { formula: `COUNTIF(${rentang},"S")` };
      ws.getCell(r, kolomTotal + 2).value = { formula: `COUNTIF(${rentang},"M")+COUNTIF(${rentang},"PM")` };
      ws.getCell(r, kolomTotal + 3).value = { formula: `COUNTIF(${rentang},"L")` };
      ws.getCell(r, kolomTotal + 4).value = { formula: `SUM(${ak}${r}:${am}${r})` };
      ws.getCell(r, kolomTotal + 5).value = { formula: `SUM($${ak}${r}*9)+($${al}${r}*8)+($${am}${r}*8)` };
      void an;
    }
  }

  // Baris total per tanggal: hanya personil reguler (seperti contoh).
  const barisAwalTotal = peta.barisHeader; // contoh COUNTIF(F5:F16)
  for (const [kode, baris] of Object.entries(peta.barisTotal)) {
    for (let d = 1; d <= 31; d++) {
      const kolom = peta.kolomAwal + d - 1;
      const cell = ws.getCell(baris, kolom);
      if (d <= hariTotal) {
        const h = hurufKolom(kolom);
        cell.value = kode === 'L'
          ? { formula: `COUNTIF(${h}${barisAwalTotal}:${h}${peta.barisRegulerAkhir},"L")+COUNTIF(${h}${barisAwalTotal}:${h}${peta.barisRegulerAkhir},"R")+COUNTIF(${h}${barisAwalTotal}:${h}${peta.barisRegulerAkhir},"C")` }
          : { formula: `COUNTIF(${h}${barisAwalTotal}:${h}${peta.barisRegulerAkhir},"${kode}")` };
      } else cell.value = null;
    }
  }

  tulisPic(wb, { bulan, tahun, pic, personil: peta.personil.filter((p) => p.reguler) });
  tulisKlasemen(wb, { bulan, tahun, klasemenBulan, personil: peta.personil.filter((p) => p.reguler) });

  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  return wb.xlsx.writeBuffer();
}

function tulisPic(wb, { bulan, tahun, pic, personil }) {
  const ws = wb.getWorksheet('PIC Laporan Shift');
  if (!ws) return;
  const hariTotal = jumlahHari(bulan, tahun);
  const urutan = new Map(personil.map((p, i) => [p.nama, i + 1]));
  // Baris data PIC: mulai baris 3 (di bawah header baris 2), 31 baris.
  let barisMulai = 3;
  for (let r = 1; r <= Math.min(ws.rowCount, 8); r++) {
    if (/hari/i.test(teksSel(ws.getCell(r, 2).value))) { barisMulai = r + 1; break; }
  }
  for (let d = 1; d <= 31; d++) {
    const r = barisMulai + d - 1;
    if (d <= hariTotal) {
      const tgl = new Date(Date.UTC(tahun, bulan, d));
      ws.getCell(r, 2).value = tgl;
      const baris = pic[d - 1] || {};
      ws.getCell(r, 3).value = baris.P || null;
      ws.getCell(r, 4).value = baris.S || null;
      ws.getCell(r, 5).value = baris.M || null;
      ws.getCell(r, 13).value = { formula: `B${r}` }; // M = tanggal
      ws.getCell(r, 14).value = urutan.get(baris.P) || null; // KodePagi
      ws.getCell(r, 15).value = urutan.get(baris.S) || null; // KodeSiang
      ws.getCell(r, 16).value = urutan.get(baris.M) || null; // KodeMalam
    } else {
      for (const c of [2, 3, 4, 5, 13, 14, 15, 16]) ws.getCell(r, c).value = null;
    }
  }
  // I/J: nama personil reguler + total PIC; H nomor urut.
  let barisNama = -1;
  for (let r = 1; r <= Math.min(ws.rowCount, 12); r++) {
    if (/^nama$/i.test(teksSel(ws.getCell(r, 9).value).trim())) { barisNama = r + 1; break; }
  }
  if (barisNama > 0) {
    personil.forEach((p, i) => {
      const r = barisNama + i;
      ws.getCell(r, 8).value = i === 0 ? 1 : { formula: `H${r - 1}+1` };
      ws.getCell(r, 9).value = p.nama;
      ws.getCell(r, 10).value = {
        formula: `COUNTIF(C$${barisMulai}:E$${barisMulai + hariTotal - 1},I${r})`,
      };
    });
    for (let r = barisNama + personil.length; r <= barisNama + 14; r++) {
      for (const c of [8, 9, 10]) ws.getCell(r, c).value = null;
    }
  }
}

function tulisKlasemen(wb, { bulan, tahun, klasemenBulan, personil }) {
  let ws = wb.getWorksheet('Klasemen Pengganti Libur');
  if (!ws) ws = wb.addWorksheet('Klasemen Pengganti Libur');
  const lama = bacaKlasemen(ws);
  let barisHeader = 3;
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
    if (/^nama$/i.test(teksSel(ws.getCell(r, 1).value).trim())) { barisHeader = r; break; }
  }
  if (!teksSel(ws.getCell(barisHeader, 1).value).trim()) {
    ws.getCell(barisHeader, 1).value = 'Nama';
    ws.getCell(barisHeader, 2).value = 'Sisa Jam';
    ws.getCell(barisHeader, 3).value = 'Sisa Hari';
    ws.getCell(barisHeader, 4).value = 'Tanggal pengganti libur';
  }
  let barisBerikut = Math.max(barisHeader + 1, ...[...lama.values()].map((x) => x.baris + 1), barisHeader + 1);
  for (const p of personil) {
    const ada = lama.get(p.nama.toLowerCase());
    const baris = ada ? ada.baris : barisBerikut++;
    if (!ada) ws.getCell(baris, 1).value = p.nama;
    const delta = klasemenBulan[p.nama]?.deltaJam || 0;
    const sisaBaru = (ada?.sisaJam || 0) + delta;
    // B ditulis sebagai angka hasil (rumus lama menunjuk Shift Lebaran yang
    // dihapus); C tetap rumus =B/8 seperti contoh.
    ws.getCell(baris, 2).value = sisaBaru;
    ws.getCell(baris, 2).numFmt = 'General';
    ws.getCell(baris, 3).value = { formula: `B${baris}/8` };
    let kolom = (ada?.kolomTerakhir || 3) + 1;
    for (const t of klasemenBulan[p.nama]?.tanggal || []) {
      const cell = ws.getCell(baris, kolom++);
      const tgl = new Date(Date.UTC(tahun, bulan, t.hari));
      cell.value = t.jam < ({ P: 8, S: 6, M: 10 }[t.shift] || 8)
        ? `${t.hari} ${BULAN_SHIFT[bulan]} (${t.jam} jam)`
        : tgl;
      if (cell.value instanceof Date) cell.numFmt = 'dd mmmm yyyy';
      isiWarna(cell, WARNA_KLASEMEN[t.shift]);
    }
    void kunciTanggal;
  }
}
