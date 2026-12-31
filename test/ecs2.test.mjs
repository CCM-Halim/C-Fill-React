import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { bacaEcs2, itemEcs2Bulan, itemEcs2SemuaBulan, kunciFrekuensiEcs2, blokLokasiEcs2, namaFileEcs2, tahunDariNamaEcs2 } from '../src/lib/ecs2.js';
import { bacaEcs2Buffer } from '../src/lib/ecs2Excel.js';
import { bacaPekerjaan, susunIsianEcs2 } from '../src/lib/ecs3.js';
import { muatTemplateEcs3, siapkanBarisEcs2, tulisEcs3 } from '../src/lib/ecs3Excel.js';

// Fixture ECS2 kecil buatan sendiri (bukan file user): header baris 4-6,
// location/description merged (baris lanjutan kosong), tanda tangan di bawah.
const H = (vals) => { const r = Array(26).fill(''); vals.forEach(([c, v]) => { r[c - 1] = v; }); return r; };
const gridEcs2 = [
  H([[2, 'Annual Maintenance Schedule']]),
  H([]),
  H([]),
  H([[2, 'Category'], [3, 'S/N'], [4, 'Equipment Location'], [5, 'Description'], [6, 'Work Content'], [7, 'Unit'], [8, 'Total Number'], [9, 'Annual Schedule Quantity\n(year)'], [10, 'Annual Frequency'], [11, 'Working hours (unit: work)'], [13, 'Monthly maintenance schedule']]),
  H([[11, 'Unit working hours'], [12, 'Total working hours'], ...Array.from({ length: 12 }, (_, i) => [13 + i, i + 1])]),
  H(Array.from({ length: 12 }, (_, i) => [13 + i, 'Quantity'])),
  // header tergabung vertikal terbaca berulang di baris bawahnya: bukan item
  H([[2, 'Category'], [3, 'S/N'], [4, 'Equipment Location'], [5, 'Description'], [6, 'Work Content'], [7, 'Unit'], [10, 'Annual Frequency']]),
  // Transmission triwulan: terjadwal Jan & Apr
  H([[2, 'Chronology'], [3, 1], [4, 'Station signal tower-2\nK0 Halim'], [5, 'Transmission'], [6, '1. Cek status'], [7, 'Set'], [8, 4], [9, 8], [10, 'Triwulan'], [13, 4], [16, 4]]),
  // lanjutan Transmission half year: hanya Jul
  H([[6, '1. Fan cleaning'], [7, 'Set'], [8, 4], [9, 4], [10, 'Half year'], [19, 4]]),
  // item baru ala 2027: BTS year terjadwal Jan, 2 Years Apr, 3 Years Apr
  H([[3, 2], [5, 'BTS'], [6, '1. Ring switching'], [7, 'Set'], [8, 2], [9, 2], [10, 'Year'], [13, 2]]),
  H([[6, '1. Main control board switch'], [7, 'Set'], [8, 2], [9, 2], [10, '2 Years'], [16, 2]]),
  H([[6, '1. Transmitter test'], [7, 'Set'], [8, 2], [9, 2], [10, '3 Years'], [16, 2]]),
  // lokasi lain, work content sama dengan Transmission di atas = item berbeda
  H([[3, 3], [4, 'Base station, relay station-22\nK6'], [5, 'Transmission'], [6, '1. Cek status'], [7, 'Set'], [8, 22], [9, 22], [10, 'Triwulan'], [13, 22]]),
  H([[2, 'Reviewer'], [3, ':'], [6, 'Acknowledge :']]),
  H([[3, 'Nama Penanda Tangan'], [6, 'Approval :']]),
];

test('bacaEcs2: header terdeteksi, merged dibawa, tanda tangan dilewati', () => {
  const { items, peringatan } = bacaEcs2(gridEcs2);
  assert.equal(items.length, 6);
  assert.equal(peringatan.length, 0);
  assert.deepEqual(items.map((i) => [i.description, i.freqKey, i.blok]), [
    ['Transmission', '3M', 'signal'],
    ['Transmission', '6M', 'signal'],
    ['BTS', '1Y', 'signal'],
    ['BTS', '2Y', 'signal'],
    ['BTS', '3Y', 'signal'],
    ['Transmission', '3M', 'base_relay'],
  ]);
  assert.equal(items[1].location, 'Station signal tower-2\nK0 Halim'); // warisan merged
  assert.deepEqual(items[0].months, [4, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('itemEcs2Bulan: hanya kuantitas bulan itu > 0, 2/3 Years ikut di bulan terjadwalnya', () => {
  const { items } = bacaEcs2(gridEcs2);
  const jan = itemEcs2Bulan(items, 0);
  assert.deepEqual(jan.map((i) => [i.description, i.qtyBulan]), [['Transmission', 4], ['BTS', 2], ['Transmission', 22]]);
  const apr = itemEcs2Bulan(items, 3);
  assert.deepEqual(apr.map((i) => i.freqKey), ['3M', '2Y', '3Y']);
  assert.equal(itemEcs2Bulan(items, 1).length, 0); // Februari kosong semua
});

test('kunciFrekuensiEcs2 + blokLokasiEcs2 + nama file acuan', () => {
  assert.equal(kunciFrekuensiEcs2('Triwulan'), '3M');
  assert.equal(kunciFrekuensiEcs2('Half year'), '6M');
  assert.equal(kunciFrekuensiEcs2('Year'), '1Y');
  assert.equal(kunciFrekuensiEcs2('2 Years'), '2Y');
  assert.equal(kunciFrekuensiEcs2('3 Years'), '3Y');
  assert.equal(kunciFrekuensiEcs2(''), null);
  assert.equal(blokLokasiEcs2('Power station booth 10\nK1'), 'power');
  assert.equal(blokLokasiEcs2('In-tube interval - 43'), 'intube');
  assert.equal(blokLokasiEcs2('Repeater-11'), 'repeater');
  assert.equal(blokLokasiEcs2('Station building-1'), 'building');
  assert.equal(namaFileEcs2(2027), 'ECS2-2027.xlsx');
  assert.equal(tahunDariNamaEcs2('ECS2-2027.xlsx'), 2027);
  assert.equal(tahunDariNamaEcs2('Halim_Annual_Schedule_2027.xlsx'), null);
});

test('bacaEcs2: file bukan ECS2 ditolak dengan pesan jelas', () => {
  assert.throws(() => bacaEcs2([['a', 'b'], ['c', 'd']]), /tidak dikenali/);
});

// ---- Tingkat Excel: template ECS3 mini + pembangunan ulang dari ECS2
async function templateMini() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('ECS3');
  ws.getCell(2, 3).value = 'Monthly Maintenance Schedule';
  const header = { 3: 'Equipment Location', 4: 'Description', 5: 'Work Content', 6: 'Unit', 7: 'Frequency', 8: 'Quantity', 9: '' };
  Object.entries(header).forEach(([c, v]) => { ws.getCell(4, Number(c)).value = v; });
  for (let d = 1; d <= 31; d++) ws.getCell(4, 9 + d).value = d; // J..AN
  ws.getCell(4, 41).value = 'Total';
  const pasangan = [
    [5, 'Station signal tower-2', 'Transmission', '1. Item lama', 'Set', 'Triwulan'],
    [7, 'Base station, relay station-22', 'Transmission', '1. Item lama', 'Set', 'Triwulan'],
    [9, 'BTS', '', 'Maintenance bulanan', '', ''],
    [11, 'Relay Station', '', 'Maintenance bulanan', '', ''],
  ];
  pasangan.forEach(([r, c, d, e, f, g], idx) => {
    ws.getCell(r, 1).value = idx + 1;
    ws.getCell(r, 3).value = c; ws.getCell(r, 4).value = d;
    ws.getCell(r, 5).value = e; ws.getCell(r, 6).value = f; ws.getCell(r, 7).value = g;
    ws.getCell(r, 9).value = 'Scheduled'; ws.getCell(r + 1, 9).value = 'Completed';
    ws.mergeCells(r, 3, r + 1, 3); ws.mergeCells(r, 4, r + 1, 4); ws.mergeCells(r, 8, r + 1, 8);
    ws.getCell(r, 5).alignment = { wrapText: true, vertical: 'top' };
  });
  ws.getCell(13, 3).value = 'Prepare by:';
  ws.mergeCells('C13:E13');
  ws.getCell(14, 3).value = 'Nama Penanda Tangan';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const num = (v) => (v && typeof v === 'object' ? Number(v.result ?? 0) : Number(v ?? 0));
const j = (tgl, lokasi, tag, status) => [tgl, '9:00 AM', lokasi, tag, '', '', '', '', status];

test('siapkanBarisEcs2 + tulisEcs3: item ECS2 bulan itu, bulanan tetap, H = rencana ECS2', async () => {
  const { items } = bacaEcs2(gridEcs2);
  const itemsBulan = itemEcs2Bulan(items, 0); // Januari: 3 item
  const tpl = await muatTemplateEcs3(await templateMini());
  const { itemRows, bulanan } = siapkanBarisEcs2(tpl, itemsBulan);
  assert.deepEqual(itemRows.map((x) => x.row), [5, 7, 9]);
  assert.deepEqual(bulanan, { bts: 11, relay: 13 });

  const { pekerjaan } = bacaPekerjaan([
    j('Kamis,01 Januari 2027', 'K0 Signal Tower', '1M, 3M, 1Y', 'Finish'),
    j('Kamis,01 Januari 2027', 'K6 Base Station', '1M, 3M', 'Not Yet'),
    j('Jumat,02 Januari 2027', 'K7 Relay Station', '1M, 3M', 'Finish'),
  ], { bulan: 0, tahun: 2027 });
  const plan = susunIsianEcs2(pekerjaan, itemRows, bulanan, new Set(tpl.kolomHari.keys()));
  // Transmission signal 3M: 1 kunjungan; BTS 1Y: 1; Transmission base_relay 3M: 2 (BTS+Relay)
  assert.deepEqual(plan.rencanaTidakSama.map((x) => [x.item.description, x.totalScheduled, x.qtyBulan]), [
    ['Transmission', 1, 4], ['BTS', 1, 2], ['Transmission', 2, 22],
  ]);

  const baca = async (buf) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(buf); return w.worksheets[0]; };
  const ws = await baca(await tulisEcs3(tpl, plan, { sertakanCompleted: true }));

  // Kolom C-H dari ECS2
  assert.equal(ws.getCell(5, 3).value, 'Station signal tower-2\nK0 Halim');
  assert.equal(ws.getCell(5, 4).value, 'Transmission');
  assert.equal(ws.getCell(5, 5).value, '1. Cek status');
  assert.equal(ws.getCell(5, 6).value, 'Set');
  assert.equal(ws.getCell(5, 7).value, 'Triwulan');
  assert.equal(num(ws.getCell(5, 8).value), 4); // H rencana ECS2, bukan total jadwal (1)
  assert.equal(ws.getCell(7, 4).value, 'BTS'); // item baru tampil
  assert.equal(num(ws.getCell(7, 8).value), 2);
  assert.equal(ws.getCell(9, 3).value, 'Base station, relay station-22\nK6');
  assert.equal(num(ws.getCell(9, 8).value), 22);
  // Item kuantitas nol bulan ini tidak tampil di mana pun
  const semuaE = [];
  for (let r = 5; r <= 14; r++) semuaE.push(String(ws.getCell(r, 5).value || ''));
  assert.ok(!semuaE.some((e) => e.includes('Fan cleaning')));
  assert.ok(!semuaE.some((e) => e.includes('Item lama')));
  // Maintenance bulanan tetap dari template dan terisi 1M
  assert.equal(ws.getCell(11, 5).value, 'Maintenance bulanan');
  assert.equal(num(ws.getCell(11, 10).value), 1); // BTS bulanan Scheduled tgl 1
  assert.equal(num(ws.getCell(12, 10).value), 0); // Completed: Not Yet
  assert.equal(num(ws.getCell(13, 11).value), 1); // Relay bulanan Scheduled tgl 2
  assert.equal(num(ws.getCell(11, 8).value), 1);  // H bulanan = total Scheduled
  // Scheduled/Completed + Total kolom I ke kanan seperti format lama
  assert.equal(ws.getCell(5, 9).value, 'Scheduled');
  assert.equal(num(ws.getCell(5, 10).value), 1);
  assert.equal(num(ws.getCell(6, 10).value), 1);
  assert.equal(num(ws.getCell(5, 41).value), 1);
  assert.equal(num(ws.getCell(9, 10).value), 1); // base station tgl 1
  assert.equal(num(ws.getCell(9, 11).value), 1); // relay station tgl 2, blok yang sama
  assert.equal(num(ws.getCell(9, 41).value), 2);
  // Footer tergeser utuh sesudah baris data baru (3 item + 2 bulanan = 10 baris)
  assert.equal(ws.getCell(15, 3).value, 'Prepare by:');
  assert.equal(ws.getCell(16, 3).value, 'Nama Penanda Tangan');
  assert.ok(ws.model.merges.includes('C15:E15'));
});

test('bacaEcs2Buffer: workbook ECS2 mini terbaca dari buffer', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('ECS2 Halim');
  gridEcs2.forEach((row, r) => row.forEach((v, c) => { if (v !== '') ws.getCell(r + 1, c + 1).value = v; }));
  const hasil = await bacaEcs2Buffer(Buffer.from(await wb.xlsx.writeBuffer()));
  assert.equal(hasil.namaSheet, 'ECS2 Halim');
  assert.equal(hasil.items.length, 6);
});

test('itemEcs2SemuaBulan + tulisEcs3: item tidak terjadwal tetap tampil B-G, H s.d. Total kosong', async () => {
  const { items } = bacaEcs2(gridEcs2);
  const semua = itemEcs2SemuaBulan(items, 0); // Januari: 6 item, 3 terjadwal
  assert.equal(semua.length, 6);
  assert.deepEqual(semua.map((i) => i.terjadwal), [true, false, true, false, false, true]);

  const tpl = await muatTemplateEcs3(await templateMini());
  const { itemRows, bulanan } = siapkanBarisEcs2(tpl, semua);
  assert.deepEqual(itemRows.map((x) => x.row), [5, 7, 9, 11, 13, 15]);
  assert.deepEqual(bulanan, { bts: 17, relay: 19 });

  const { pekerjaan } = bacaPekerjaan([
    j('Kamis,01 Januari 2027', 'K0 Signal Tower', '1M, 3M, 1Y', 'Finish'),
  ], { bulan: 0, tahun: 2027 });
  const plan = susunIsianEcs2(pekerjaan, itemRows, bulanan, new Set(tpl.kolomHari.keys()));
  // Tag 3M/1Y hanya mengisi item terjadwal; rencanaTidakSama hanya item terjadwal
  assert.deepEqual(plan.rencanaTidakSama.map((x) => x.item.description), ['Transmission', 'BTS', 'Transmission']);

  const baca = async (buf) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(buf); return w.worksheets[0]; };
  const ws = await baca(await tulisEcs3(tpl, plan, { sertakanCompleted: true }));

  // Item tidak terjadwal (Fan cleaning, Half year): B-G tampil, H/tanggal/Total kosong, label I tetap
  assert.equal(ws.getCell(7, 5).value, '1. Fan cleaning');
  assert.equal(ws.getCell(7, 6).value, 'Set');
  assert.equal(ws.getCell(7, 7).value, 'Half year');
  assert.equal(ws.getCell(7, 8).value, null);
  assert.equal(ws.getCell(7, 9).value, 'Scheduled');
  assert.equal(ws.getCell(8, 9).value, 'Completed');
  for (let c = 10; c <= 41; c++) {
    assert.equal(ws.getCell(7, c).value, null, `baris 7 kolom ${c} harus kosong`);
    assert.equal(ws.getCell(8, c).value, null, `baris 8 kolom ${c} harus kosong`);
  }
  // 2/3 Years tidak terjadwal Januari juga tampil kosong
  assert.equal(ws.getCell(11, 5).value, '1. Main control board switch');
  assert.equal(ws.getCell(11, 8).value, null);
  assert.equal(ws.getCell(11, 41).value, null);
  // Item terjadwal tetap seperti sebelumnya
  assert.equal(num(ws.getCell(5, 8).value), 4);
  assert.equal(num(ws.getCell(5, 10).value), 1);
  assert.equal(num(ws.getCell(5, 41).value), 1);
  assert.equal(num(ws.getCell(15, 8).value), 22); // base_relay terjadwal walau tanpa kunjungan
  // Footer sesudah 6 item + 2 bulanan
  assert.equal(ws.getCell(21, 3).value, 'Prepare by:');
});

test('bulan tanpa pekerjaan sama sekali: semua item tampil, H s.d. Total kosong, bukan error', async () => {
  const { items } = bacaEcs2(gridEcs2);
  const semua = itemEcs2SemuaBulan(items, 1); // Februari: tidak ada yang terjadwal
  assert.ok(semua.every((i) => !i.terjadwal && i.qtyBulan === 0));

  const tpl = await muatTemplateEcs3(await templateMini());
  const { itemRows, bulanan } = siapkanBarisEcs2(tpl, semua);
  const plan = susunIsianEcs2([], itemRows, bulanan, new Set(tpl.kolomHari.keys()));
  assert.equal(plan.sel.length, 0);
  assert.equal(plan.rencanaTidakSama.length, 0);

  const baca = async (buf) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(buf); return w.worksheets[0]; };
  const ws = await baca(await tulisEcs3(tpl, plan, { sertakanCompleted: true }));
  // Semua 6 item + 2 bulanan tampil B-G/I, H dan tanggal/Total kosong semua
  for (const r of [5, 7, 9, 11, 13, 15, 17, 19]) {
    assert.equal(ws.getCell(r, 9).value, 'Scheduled');
    assert.equal(ws.getCell(r, 8).value, null, `H baris ${r} harus kosong`);
    for (let c = 10; c <= 41; c++) {
      assert.equal(ws.getCell(r, c).value, null, `baris ${r} kolom ${c} harus kosong`);
      assert.equal(ws.getCell(r + 1, c).value, null, `baris ${r + 1} kolom ${c} harus kosong`);
    }
  }
  assert.equal(ws.getCell(5, 3).value, 'Station signal tower-2\nK0 Halim');
  assert.equal(ws.getCell(17, 5).value, 'Maintenance bulanan');
  assert.equal(ws.getCell(21, 3).value, 'Prepare by:');
});
