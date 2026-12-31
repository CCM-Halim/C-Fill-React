import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  generatePolaShift, ringkasPola, pilihPic, hitungKlasemenBulan,
  liburBulan, targetJamBulan, bolehPindah, keadaanAkhir,
} from '../src/lib/jadwalShift.js';
import { bacaAcuanShift, tulisShift } from '../src/lib/jadwalShiftExcel.js';

const NAMA = ['Andi', 'Budi', 'Citra', 'Dedi', 'Eka', 'Fajar', 'Gita', 'Hadi', 'Intan', 'Gilang', 'Joko'];
function personilContoh() {
  return NAMA.map((nama, i) => {
    const dasar = 'PPSSMLL';
    const pola = dasar.slice(i % 7) + dasar.slice(0, i % 7);
    return { nama, polaSebelumnya: [...pola.repeat(5).slice(0, 31)], sisaJamLama: 0 };
  });
}

test('target jam Januari 2027: 19 hari kerja x 8 (1 & 5 Jan libur)', () => {
  const liburSet = new Set(liburBulan(0, 2027).map((l) => l.tanggal));
  assert.deepEqual(targetJamBulan(0, 2027, liburSet), { hariKerja: 19, jam: 152 });
});

test('aturan jumping, Gilang hanya P->S', () => {
  assert.equal(bolehPindah('S', 'P', 'Andi'), false);
  assert.equal(bolehPindah('M', 'S', 'Andi'), false);
  assert.equal(bolehPindah('P', 'M', 'Andi'), true);
  assert.equal(bolehPindah('P', 'M', 'Gilang'), false);
  assert.equal(bolehPindah('P', 'S', 'Gilang'), true);
  assert.deepEqual(keadaanAkhir([...'PPSSMLL']), { terakhir: 'L', rentetKerja: 0, rentetLibur: 2 });
});

test('generate Januari 2027 memenuhi semua aturan + request', () => {
  const personil = personilContoh();
  const liburSet = new Set(liburBulan(0, 2027).map((l) => l.tanggal));
  const request = [
    { nama: 'Budi', hari: 10, kode: 'L' },
    { nama: 'Citra', hari: 20, kode: 'C' },
    { nama: 'Citra', hari: 21, kode: 'C' },
  ];
  const { pola, ringkasan } = generatePolaShift({ personil, bulan: 0, tahun: 2027, liburSet, request });
  assert.deepEqual(ringkasan.pelanggaran, []);
  assert.ok(Math.min(...ringkasan.perHari.flatMap((h) => [h.P, h.S, h.M])) >= 2);
  assert.equal(pola.Budi[9], 'L');
  assert.equal(pola.Citra[19], 'C');
  assert.equal(pola.Citra[20], 'C');
  for (const o of ringkasan.perOrang) assert.ok(Math.abs(o.selisih) <= 8, `${o.nama} selisih ${o.selisih}`);
  // Deterministik: masukan sama, hasil sama.
  const lagi = generatePolaShift({ personil, bulan: 0, tahun: 2027, liburSet, request });
  assert.deepEqual(lagi.pola, pola);
});

test('request mustahil dilaporkan sebagai konflik, bukan dilanggar diam-diam', () => {
  const personil = personilContoh();
  const liburSet = new Set(liburBulan(0, 2027).map((l) => l.tanggal));
  const request = NAMA.slice(0, 8).map((nama) => ({ nama, hari: 15, kode: 'L' }));
  assert.throws(
    () => generatePolaShift({ personil, bulan: 0, tahun: 2027, liburSet, request }),
    /tidak bisa memenuhi|Tidak ada pola/,
  );
});

test('PIC dari yang masuk shift itu dan merata', () => {
  const personil = personilContoh();
  const liburSet = new Set(liburBulan(0, 2027).map((l) => l.tanggal));
  const { pola } = generatePolaShift({ personil, bulan: 0, tahun: 2027, liburSet });
  const { pic, total } = pilihPic({ personil, pola, bulan: 0, tahun: 2027 });
  for (const baris of pic) {
    for (const s of ['P', 'S', 'M']) assert.equal(pola[baris[s]][baris.hari - 1], s);
  }
  const nilai = Object.values(total);
  assert.ok(Math.max(...nilai) - Math.min(...nilai) <= 2);
});

test('klasemen: kelebihan jam + long shift + geser shift', () => {
  const personil = [{ nama: 'Andi', polaSebelumnya: [] }];
  const pola = { Andi: Array(31).fill('M') }; // 310 jam, jauh di atas target
  const liburSet = new Set(liburBulan(0, 2027).map((l) => l.tanggal));
  const hasil = hitungKlasemenBulan({
    personil, pola, bulan: 0, tahun: 2027, liburSet,
    penyesuaian: [
      { nama: 'Andi', hari: 15, jenis: 'long', shift: 'S' },
      { nama: 'Andi', hari: 16, jenis: 'geser', dari: 'P', shift: 'M' },
    ],
  });
  assert.equal(hasil.Andi.deltaJam, 310 - 152 + 6 + 2);
  assert.ok(hasil.Andi.tanggal.some((t) => t.hari === 15 && t.shift === 'S' && t.manual));
  assert.ok(hasil.Andi.tanggal.some((t) => t.hari === 16 && t.shift === 'M' && t.jam === 2));
});

async function workbookContoh() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Shift BIPO');
  ws.getCell(5, 3).value = 'Nama'; ws.getCell(5, 4).value = 'NIP'; ws.getCell(5, 5).value = 'Contact person';
  for (let d = 1; d <= 31; d++) ws.getCell(5, 5 + d).value = new Date(Date.UTC(2026, 11, d));
  ['Pagi', 'Siang', 'Malam', 'Libur', 'Hari kerja', 'Jam kerja']
    .forEach((h, i) => { ws.getCell(5, 37 + i).value = h; });
  const semua = [...NAMA, 'Khusus Satu', 'Khusus Dua'];
  semua.forEach((nama, i) => {
    const r = 6 + i;
    ws.getCell(r, 3).value = nama;
    const dasar = 'PPSSMLL';
    const pola = (dasar.slice(i % 7) + dasar.slice(0, i % 7)).repeat(5).slice(0, 31);
    [...pola].forEach((k, d) => { ws.getCell(r, 6 + d).value = k; });
    ws.getCell(r, 37).value = { formula: `COUNTIF($F${r}:$AJ${r},"P")` };
  });
  ['Shift Malam', 'Shift Siang', 'Shift Pagi', 'Libur'].forEach((label, i) => {
    const r = 19 + i;
    ws.getCell(r, 4).value = label;
    const kode = ['M', 'S', 'P', 'L'][i];
    for (let d = 1; d <= 31; d++) {
      const h = ws.getColumn(5 + d).letter;
      ws.getCell(r, 5 + d).value = { formula: `COUNTIF(${h}5:${h}16,"${kode}")` };
    }
  });
  const pic = wb.addWorksheet('PIC Laporan Shift');
  pic.getCell(2, 2).value = 'Hari & Tanggal';
  pic.getCell(2, 3).value = 'Shift Pagi'; pic.getCell(2, 4).value = 'Shift Siang'; pic.getCell(2, 5).value = 'Shift Malam';
  pic.getCell(2, 14).value = 'KodePagi'; pic.getCell(2, 15).value = 'KodeSiang'; pic.getCell(2, 16).value = 'KodeMalam';
  for (let d = 1; d <= 31; d++) pic.getCell(2 + d, 2).value = new Date(Date.UTC(2026, 11, d));
  pic.getCell(6, 9).value = 'Nama'; pic.getCell(6, 10).value = 'Jumlah total';
  const lebaran = wb.addWorksheet('Shift Lebaran');
  lebaran.getCell(1, 1).value = 'hapus';
  const klas = wb.addWorksheet('Klasemen Pengganti Libur');
  klas.getCell(3, 1).value = 'Nama'; klas.getCell(3, 2).value = 'Sisa Jam';
  klas.getCell(3, 3).value = 'Sisa Hari'; klas.getCell(3, 4).value = 'Tanggal pengganti libur';
  NAMA.forEach((nama, i) => {
    klas.getCell(4 + i, 1).value = nama;
    klas.getCell(4 + i, 2).value = { formula: `'Shift Lebaran'!I${8 + i}`, result: 8 };
    klas.getCell(4 + i, 3).value = { formula: `B${4 + i}/8` };
    klas.getCell(4 + i, 4).value = new Date(Date.UTC(2026, 10, 9));
  });
  return wb.xlsx.writeBuffer();
}

test('excel: baca acuan, tulis hasil tanpa Shift Lebaran, klasemen menumpuk', async () => {
  const buffer = await workbookContoh();
  const acuan = await bacaAcuanShift(buffer);
  assert.deepEqual(acuan.periode, { bulan: 11, tahun: 2026 });
  assert.equal(acuan.personilReguler.length, 11);
  assert.deepEqual(acuan.personilKhusus, ['Khusus Satu', 'Khusus Dua']);
  assert.equal(acuan.personilReguler[0].sisaJamLama, 8);

  const liburSet = new Set(liburBulan(0, 2027).map((l) => l.tanggal));
  const { pola, ringkasan } = generatePolaShift({ personil: acuan.personilReguler, bulan: 0, tahun: 2027, liburSet });
  assert.deepEqual(ringkasan.pelanggaran, []);
  const { pic } = pilihPic({ personil: acuan.personilReguler, pola, bulan: 0, tahun: 2027 });
  const klasemenBulan = hitungKlasemenBulan({ personil: acuan.personilReguler, pola, bulan: 0, tahun: 2027, liburSet });
  const hasil = await tulisShift(buffer, { bulan: 0, tahun: 2027, pola, pic, klasemenBulan });

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(hasil);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Shift BIPO', 'PIC Laporan Shift', 'Klasemen Pengganti Libur']);
  const ws = wb.getWorksheet('Shift BIPO');
  assert.equal(ws.getCell(6, 6).value, pola.Andi[0]);
  assert.equal(ws.getCell(17, 6).value, null); // khusus kosong, isi manual
  assert.match(ws.getCell(19, 6).value.formula, /COUNTIF\(F5:F16,"M"\)/);
  const wsPic = wb.getWorksheet('PIC Laporan Shift');
  assert.equal(wsPic.getCell(3, 3).value, pic[0].P);
  assert.equal(wsPic.getCell(3, 13).value.formula, 'B3');
  assert.ok(wsPic.getCell(3, 14).value >= 1);
  const wsKlas = wb.getWorksheet('Klasemen Pengganti Libur');
  assert.equal(wsKlas.getCell(4, 2).value, 8 + klasemenBulan.Andi.deltaJam);
  assert.equal(wsKlas.getCell(4, 3).value.formula, 'B4/8');
  // Tanggal lama tetap, tidak ada rumus menunjuk Shift Lebaran.
  assert.ok(wsKlas.getCell(4, 4).value instanceof Date);
  for (const sheet of wb.worksheets) {
    sheet.eachRow((row) => row.eachCell((cell) => {
      const f = cell.value?.formula || '';
      assert.ok(!f.includes('Shift Lebaran'), `${sheet.name} ${cell.address}: ${f}`);
    }));
  }
  // Hasil bisa jadi acuan bulan berikutnya.
  const acuanBaru = await bacaAcuanShift(hasil);
  assert.deepEqual(acuanBaru.periode, { bulan: 0, tahun: 2027 });
  assert.equal(acuanBaru.personilReguler.length, 11);
});
