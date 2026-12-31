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
  let barisFooter = ws.rowCount + 1;
  for (let r = BARIS_MULAI; r <= ws.rowCount; r++) {
    const c = teksSel(ws.getCell(r, KOLOM_C).value);
    const b = teksSel(ws.getCell(r, 2).value);
    if (/^prepare by/i.test(c.trim()) || /^prepare by/i.test(b.trim())) { barisFooter = r; break; }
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

  // Potret pasangan baris template untuk pembangunan ulang berbasis ECS2:
  // baris Maintenance bulanan dipertahankan apa adanya, pasangan item
  // pertama jadi contoh gaya/merge kolom C-H dan I ke kanan.
  const kunciBulananDariRow = new Map(Object.entries(skema.bulanan).map(([k, row]) => [row, k]));
  const pasangan = skema.semuaBaris.map((row) => ({
    row,
    bulanan: kunciBulananDariRow.get(row) || null,
    sel: [row, row + 1].map((r) => Array.from({ length: kolomTotal }, (_, i) => potretSel(ws.getCell(r, i + 1)))),
    tinggi: [ws.getRow(row).height, ws.getRow(row + 1).height],
  }));
  const contohItem = pasangan.find((p) => !p.bulanan) || pasangan[0];
  const merges = (ws.model.merges || []).map(parseRange).filter(Boolean);

  return {
    wb, ws, skema, kolomHari, kolomTotal,
    barisMulai: skema.semuaBaris[0],
    barisFooter,
    pasanganBulanan: pasangan.filter((p) => p.bulanan),
    contohItem,
    merges,
    hRencana: null,
  };
}

function klon(v) {
  if (v === null || v === undefined) return v;
  if (v instanceof Date) return new Date(v.getTime());
  return JSON.parse(JSON.stringify(v));
}

function potretSel(cell) {
  return { value: klon(cell.value), style: klon(cell.style) || {} };
}

/** "C5:H6" -> { r1, c1, r2, c2 } (1-based), atau null. */
function parseRange(range) {
  const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(String(range || '').toUpperCase());
  if (!m) return null;
  const kolom = (huruf) => [...huruf].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
  return { r1: Number(m[2]), c1: kolom(m[1]), r2: Number(m[4] || m[2]), c2: kolom(m[3] || m[1]) };
}

const KOLOM_D = 4;
const KOLOM_F = 6;

/**
 * Bangun ulang baris item ECS3 dari SEMUA item ECS2 tahun itu.
 * Kolom B-G diisi dari ECS2 (C lokasi, D description, E work content,
 * F unit, G frekuensi); H kuantitas rencana bulan itu hanya untuk item
 * terjadwal bulan itu — item tidak terjadwal H-nya kosong dan barisnya
 * dicatat di tpl.barisKosong supaya tanggal/Total juga kosong (aturan
 * user 31 Des 2026: lokasi tanpa pekerjaan bulan itu tetap tampil).
 * Label I Scheduled/Completed tetap ada sebagai struktur baris.
 * Kolom I ke kanan mengikuti contoh pasangan baris template. Baris
 * Maintenance bulanan template dipertahankan sesudah item ECS2, header
 * dan blok tanda tangan ("Prepare by" ke bawah) digeser utuh.
 *
 * Mengubah tpl di tempat: tpl.skema dan tpl.hRencana diperbarui.
 * Return { itemRows: [{ item, row }], bulanan: { kunci: row } }.
 */
export function siapkanBarisEcs2(tpl, itemsBulan) {
  const { ws, kolomTotal, barisMulai, barisFooter, pasanganBulanan, contohItem, merges } = tpl;
  const entri = [
    ...itemsBulan.map((item) => ({ jenis: 'ecs2', item })),
    ...pasanganBulanan.map((pasangan) => ({ jenis: 'bulanan', pasangan })),
  ];
  const barisBaru = entri.length * 2;
  const barisLama = barisFooter - barisMulai;
  const delta = barisBaru - barisLama;

  // Merge di wilayah data + footer dilepas dulu; merge header dibiarkan.
  // Merge footer dipasang lagi tergeser delta, merge data dibangun ulang
  // mengikuti pola contoh pasangan baris template.
  const mergesFooter = merges.filter((m) => m.r1 >= barisFooter);
  for (const m of merges) {
    if (m.r2 >= barisMulai) {
      try { ws.unMergeCells(m.r1, m.c1, m.r2, m.c2); } catch { /* sudah lepas */ }
    }
  }
  if (delta > 0) ws.spliceRows(barisFooter, 0, ...Array.from({ length: delta }, () => []));
  else if (delta < 0) ws.spliceRows(barisMulai + barisBaru, -delta);

  // Kosongkan wilayah data (nilai + gaya lama) sebelum ditulis ulang.
  for (let r = barisMulai; r < barisMulai + barisBaru; r++) {
    for (let c = 1; c <= kolomTotal; c++) {
      const cell = ws.getCell(r, c);
      cell.value = null;
      cell.style = {};
    }
    ws.getRow(r).height = undefined;
  }

  const polaMerge = merges
    .filter((m) => m.r1 >= contohItem.row && m.r2 <= contohItem.row + 1)
    .map((m) => ({ dr1: m.r1 - contohItem.row, c1: m.c1, dr2: m.r2 - contohItem.row, c2: m.c2 }));
  // Kolom C/D digabung seblok bila template menggabungnya vertikal.
  const gabungBlok = (kolom) => polaMerge.some((m) => m.c1 <= kolom && m.c2 >= kolom && m.dr2 > m.dr1)
    || merges.some((m) => m.c1 <= kolom && m.c2 >= kolom && m.r1 <= contohItem.row && m.r2 >= contohItem.row + 1 && m.r2 - m.r1 > 1);

  const itemRows = [];
  const bulanan = {};
  const semuaBaris = [];
  const hRencana = new Map();
  const barisKosong = new Set(); // item ECS2 tidak terjadwal bulan itu: H s.d. Total kosong

  entri.forEach((e, idx) => {
    const row = barisMulai + idx * 2;
    semuaBaris.push(row);
    const contoh = e.jenis === 'bulanan' ? e.pasangan : contohItem;
    for (let dr = 0; dr < 2; dr++) {
      ws.getRow(row + dr).height = contoh.tinggi[dr];
      for (let c = 1; c <= kolomTotal; c++) {
        const cell = ws.getCell(row + dr, c);
        cell.style = klon(contoh.sel[dr][c - 1].style) || {};
        cell.value = null;
      }
    }
    // Kolom A-B: pertahankan isi contoh; bila angka (nomor urut), urutkan ulang.
    for (const c of [1, 2]) {
      const v = contoh.sel[0][c - 1].value;
      if (typeof v === 'number') ws.getCell(row, c).value = idx + 1;
      else if (e.jenis === 'bulanan') ws.getCell(row, c).value = klon(v);
    }
    ws.getCell(row, KOLOM_I).value = 'Scheduled';
    ws.getCell(row + 1, KOLOM_I).value = 'Completed';

    if (e.jenis === 'bulanan') {
      bulanan[e.pasangan.bulanan] = row;
      for (let dr = 0; dr < 2; dr++) {
        for (let c = KOLOM_C; c < KOLOM_I; c++) {
          ws.getCell(row + dr, c).value = klon(e.pasangan.sel[dr][c - 1].value);
        }
      }
    } else {
      const { item } = e;
      itemRows.push({ item, row });
      ws.getCell(row, KOLOM_C).value = item.location;
      ws.getCell(row, KOLOM_D).value = item.description;
      ws.getCell(row, KOLOM_E).value = item.workContent;
      ws.getCell(row, KOLOM_F).value = item.unit;
      ws.getCell(row, KOLOM_G).value = item.frequency;
      if (item.qtyBulan > 0) {
        hRencana.set(row, item.qtyBulan);
        ws.getCell(row, KOLOM_H).value = item.qtyBulan;
      } else {
        barisKosong.add(row);
        ws.getCell(row, KOLOM_H).value = null;
      }
    }

    for (const m of polaMerge) {
      if (m.c1 <= KOLOM_D && m.c2 >= KOLOM_C) continue; // C/D diatur penggabungan blok di bawah
      if (m.dr1 === m.dr2 && m.c1 === m.c2) continue;
      try { ws.mergeCells(row + m.dr1, m.c1, row + m.dr2, m.c2); } catch { /* tumpang tindih */ }
    }
  });

  // Gabung kolom C untuk lokasi yang sama berurutan, kolom D untuk
  // lokasi+description yang sama berurutan (bila template begitu).
  const gabung = (kolom, kunciDari) => {
    let awal = 0;
    for (let i = 1; i <= entri.length; i++) {
      const sama = i < entri.length
        && entri[i].jenis === 'ecs2' && entri[awal].jenis === 'ecs2'
        && kunciDari(entri[i].item) === kunciDari(entri[awal].item);
      if (!sama) {
        if (entri[awal].jenis === 'ecs2' && i - awal > 1) {
          try { ws.mergeCells(barisMulai + awal * 2, kolom, barisMulai + i * 2 - 1, kolom); } catch { /* abaikan */ }
        } else if (entri[awal].jenis === 'ecs2') {
          try { ws.mergeCells(barisMulai + awal * 2, kolom, barisMulai + awal * 2 + 1, kolom); } catch { /* abaikan */ }
        }
        awal = i;
      }
    }
  };
  if (gabungBlok(KOLOM_C)) gabung(KOLOM_C, (item) => item.location);
  if (gabungBlok(KOLOM_D)) gabung(KOLOM_D, (item) => `${item.location}\n${item.description}`);

  for (const m of mergesFooter) {
    try { ws.mergeCells(m.r1 + delta, m.c1, m.r2 + delta, m.c2); } catch { /* abaikan */ }
  }

  tpl.skema = { blok: {}, bulanan, semuaBaris };
  tpl.hRencana = hRencana;
  tpl.barisKosong = barisKosong;
  tpl.barisFooter = barisFooter + delta;
  return { itemRows, bulanan };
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
    const h = ws.getCell(r, KOLOM_H);
    if (tpl.barisKosong?.has(r)) {
      // Item ECS2 tidak terjadwal bulan itu: H, tanggal, Total kosong
      // (bukan 0, bukan rumus) — item B-G dan label I tetap tampil.
      ws.getCell(r, kolomTotal).value = null;
      ws.getCell(r + 1, kolomTotal).value = null;
      (h.isMerged ? h.master : h).value = null;
      continue;
    }
    if (!tpl.hRencana?.has(r) && t.jadwal === 0) {
      // Baris Maintenance bulanan tanpa kunjungan 1M bulan itu: kosong juga,
      // bukan rumus menghasilkan 0 (bulan tanpa pekerjaan: H s.d. Total kosong).
      ws.getCell(r, kolomTotal).value = null;
      ws.getCell(r + 1, kolomTotal).value = null;
      (h.isMerged ? h.master : h).value = null;
      continue;
    }
    ws.getCell(r, kolomTotal).value = { formula: `SUM(${a}${r}:${b}${r})`, result: t.jadwal };
    ws.getCell(r + 1, kolomTotal).value = { formula: `SUM(${a}${r + 1}:${b}${r + 1})`, result: selesai };
    if (tpl.hRencana?.has(r)) {
      // Item ECS2 terjadwal: H = kuantitas rencana bulan itu dari ECS2, bukan hitungan jadwal.
      (h.isMerged ? h.master : h).value = tpl.hRencana.get(r);
    } else {
      (h.isMerged ? h.master : h).value = { formula: `${hurufTotal}${r}`, result: t.jadwal };
    }
  }

  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  return wb.xlsx.writeBuffer();
}
