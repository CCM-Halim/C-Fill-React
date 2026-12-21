import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { muatTemplateEcs3, tulisEcs3 } from '../src/lib/ecs3Excel.js';
import { kategoriLokasi, petaTemplate, bacaPekerjaan, susunIsian, totalPerBaris, namaFileEcs3, pilihFolderTahunEcs3 } from '../src/lib/ecs3.js';

// ---- template mini: 1 blok base/relay (3 item) + baris bulanan BTS & Relay + blok CCTV
const baris = [
  { row: 5, c: 'Base station, relay station-22\n\nK6+352 base station', e: '1. Cek status', g: 'Triwulan', i: 'Scheduled' },
  { row: 6, c: '', e: '', g: '', i: 'Completed' },
  { row: 7, c: '', e: '1. Fan', g: 'Half year', i: 'Scheduled' },
  { row: 8, c: '', e: '', g: '', i: 'Completed' },
  { row: 9, c: '', e: '1. Kapasitas baterai', g: '3 Years', i: 'Scheduled' },
  { row: 10, c: '', e: '', g: '', i: 'Completed' },
  { row: 11, c: 'In-tube interval - 43', e: '1. Inspeksi', g: 'Triwulan', i: 'Scheduled' },
  { row: 12, c: '', e: '', g: '', i: 'Completed' },
  { row: 13, c: '', e: '1. Inspeksi', g: 'Year', i: 'Scheduled' },
  { row: 14, c: '', e: '', g: '', i: 'Completed' },
  { row: 15, c: 'BTS', e: 'Maintenance bulanan', g: '', i: 'Scheduled' },
  { row: 16, c: '', e: '', g: '', i: 'Completed' },
  { row: 17, c: 'Relay Station', e: 'Maintenance bulanan', g: '', i: 'Scheduled' },
  { row: 18, c: '', e: '', g: '', i: 'Completed' },
  { row: 19, c: 'Work Area', e: 'Foreman meeting', g: '', i: 'Scheduled' },
  { row: 20, c: '', e: '', g: '', i: 'Completed' },
];
const skema = petaTemplate(baris);
const HARI = new Set(Array.from({ length: 30 }, (_, i) => i + 1));

// Baris jadwal (range B3:O120): idx 0 B tanggal, 2 D lokasi, 3 E tag, 7 I realisasi, 8 J status
const j = (tgl, lokasi, tag, status, realisasi = '') => [tgl, '9:00 AM', lokasi, tag, '', '', '', realisasi, status];

test('namaFileEcs3', () => {
  assert.equal(namaFileEcs3(11, 2026), 'ECS 3-CCM Halim Desember 2026.xlsx');
  assert.equal(namaFileEcs3(0, 2027), 'ECS 3-CCM Halim Januari 2027.xlsx');
  assert.equal(namaFileEcs3(11, 2026, 'prepared'), 'ECS 3-CCM Halim Desember 2026 Prepared.xlsx');
});

test('kategoriLokasi: jenis lokasi dari teks kolom D', () => {
  assert.deepEqual(kategoriLokasi('K45 + 241 Base Station'), { kat: 'bts', blok: 'base_relay', bulanan: 'bts' });
  assert.equal(kategoriLokasi('K14 + 276 Relay Station 1').kat, 'relay');
  assert.equal(kategoriLokasi('K41 + 683 Karawang maintenance complex building room (204)').kat, 'bts');
  assert.equal(kategoriLokasi('K74 + 439 (entering Tunnel 2)').kat, 'repeater');
  assert.deepEqual(kategoriLokasi('CCTV Inlet Tunnel 2'), { kat: 'cctv', blok: 'intube', bulanan: null });
  assert.equal(kategoriLokasi('K12 + 075 Halim traction substation').kat, 'power');
  assert.equal(kategoriLokasi('K1 + 267 AT station 1').kat, 'power');
  assert.equal(kategoriLokasi('K41 + 676 Karawang 20KV distribution station (203)').kat, 'power');
  assert.equal(kategoriLokasi('K0 + 316 Halim Signal Building, Conference, OCE, CCR Halim').kat, 'signal');
  assert.equal(kategoriLokasi('K41 + 607 Karawang station signal tower communication room (202)').kat, 'signal');
  assert.equal(kategoriLokasi('K41 + 475 Karawang station building communication room (201)').kat, 'building');
  assert.equal(kategoriLokasi('Pendampingan tim PW'), null);
  assert.equal(kategoriLokasi(''), null);
});

test('petaTemplate: blok per frekuensi + baris bulanan, frekuensi lain diabaikan', () => {
  assert.deepEqual(skema.blok.base_relay, { '3M': [5], '6M': [7], '1Y': [] }); // "3 Years" tidak masuk
  assert.deepEqual(skema.blok.intube, { '3M': [11], '6M': [], '1Y': [13] });
  assert.deepEqual(skema.bulanan, { bts: 15, relay: 17 });
  assert.deepEqual(skema.semuaBaris, [5, 7, 9, 11, 13, 15, 17, 19]);
});

test('bacaPekerjaan: hanya baris bertag, filter bulan, peringatan', () => {
  const rows = [
    j('Selasa,01 Desember 2026', 'K1 Base Station', '1M', 'Finish'),
    j('Selasa,01 Desember 2026', 'Pendampingan vendor', '', ''),
    j('Rabu,02 Desember 2026', 'Lokasi aneh', '1M', 'Finish'),
    j('Kamis,03 Januari 2027', 'K2 Base Station', '1M', 'Not Yet'),
    j('Kamis,03 Desember 2026', 'K3 Base Station', '1M', '', 'Dibatalkan'),
    ['?', '', 'K4 Base Station', '1M', '', '', '', '', 'Finish'],
  ];
  const r = bacaPekerjaan(rows, { bulan: 11, tahun: 2026 });
  assert.equal(r.tanpaTag, 1);
  assert.deepEqual(r.pekerjaan.map((p) => [p.baris, p.hari, p.selesai]), [[3, 1, true], [7, 3, false]]);
  assert.deepEqual(r.peringatan.map((p) => p.jenis).sort(), ['bulan', 'lokasi', 'realisasi', 'status', 'tanggal']);
});

test('susunIsian: Scheduled = semua, Completed = hanya Finish; tag menentukan baris', () => {
  const rows = [
    j('Selasa,01 Desember 2026', 'K1 Base Station', '1M', 'Finish'),
    j('Selasa,01 Desember 2026', 'K2 Base Station', '1M, 3M', 'Not Yet'),
    j('Selasa,01 Desember 2026', 'K3 Relay Station 1', '1M, 3M, 6M', 'Finish'),
    j('Rabu,02 Desember 2026', 'CCTV Inlet Tunnel 2', '3M, 6M, 1Y', 'Finish'),
  ];
  const { pekerjaan } = bacaPekerjaan(rows, { bulan: 11, tahun: 2026 });
  const hasil = susunIsian(pekerjaan, skema, HARI);
  const nilai = (row, hari) => hasil.sel.find((s) => s.row === row && s.hari === hari);

  assert.deepEqual(nilai(15, 1), { row: 15, hari: 1, jadwal: 2, selesai: 1 }); // BTS bulanan
  assert.deepEqual(nilai(17, 1), { row: 17, hari: 1, jadwal: 1, selesai: 1 }); // Relay bulanan
  assert.deepEqual(nilai(5, 1), { row: 5, hari: 1, jadwal: 2, selesai: 1 });   // Triwulan: BTS(not yet)+Relay(finish)
  assert.deepEqual(nilai(7, 1), { row: 7, hari: 1, jadwal: 1, selesai: 1 });   // Half year: hanya Relay
  assert.equal(nilai(9, 1), undefined);                                        // "3 Years" tidak pernah terisi
  assert.deepEqual(nilai(11, 2), { row: 11, hari: 2, jadwal: 1, selesai: 1 }); // CCTV triwulan
  assert.equal(nilai(13, 2).jadwal, 1);                                        // CCTV year
  assert.equal(nilai(15, 2), undefined);                                       // CCTV tidak punya baris bulanan
  assert.deepEqual(hasil.kunjungan.bts, { jadwal: 2, selesai: 1 });
  assert.deepEqual(hasil.kunjungan.cctv, { jadwal: 1, selesai: 1 });

  const total = totalPerBaris(hasil.sel);
  assert.deepEqual(total.get(15), { jadwal: 2, selesai: 1 });
  assert.deepEqual(total.get(5), { jadwal: 2, selesai: 1 });
});

test('susunIsian: tanggal tanpa kolom di template diberi peringatan, tidak ditulis', () => {
  const { pekerjaan } = bacaPekerjaan([j('Kamis,31 Desember 2026', 'K1 Base Station', '1M', 'Not Yet')], { bulan: 11, tahun: 2026 });
  const hasil = susunIsian(pekerjaan, skema, HARI); // template hanya sampai tanggal 30
  assert.equal(hasil.sel.length, 0);
  assert.equal(hasil.peringatan[0].jenis, 'hari');
  assert.match(hasil.peringatan[0].pesan, /kolom tanggal 31/);
});

// ---- Tingkat Excel: template mini dibuat di memori (tata letak sama dengan master ECS-3)
async function templateMini() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('ECS3');
  for (let d = 1; d <= 30; d++) ws.getCell(4, 9 + d).value = d; // J..AM
  ws.getCell(4, 40).value = 'Total';
  baris.forEach((b) => {
    ws.getCell(b.row, 3).value = b.c || null;
    ws.getCell(b.row, 5).value = b.e || null;
    ws.getCell(b.row, 7).value = b.g || null;
    ws.getCell(b.row, 9).value = b.i;
  });
  ws.getCell(21, 3).value = 'Prepare by:';
  ws.mergeCells('H5:H6'); // seperti master: kolom H digabung per pasangan baris
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const num = (v) => (v && typeof v === 'object' ? Number(v.result ?? 0) : Number(v ?? 0));

test('tulisEcs3: versi Completed mengisi Scheduled+Completed, Prepared hanya Scheduled', async () => {
  const tpl = await muatTemplateEcs3(await templateMini());
  const { pekerjaan } = bacaPekerjaan([
    j('Selasa,01 Desember 2026', 'K1 Base Station', '1M', 'Finish'),
    j('Selasa,01 Desember 2026', 'K2 Base Station', '1M', 'Not Yet'),
  ], { bulan: 11, tahun: 2026 });
  const plan = susunIsian(pekerjaan, tpl.skema, new Set(tpl.kolomHari.keys()));

  const baca = async (buf) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(buf); return w.worksheets[0]; };
  const prepared = await baca(await tulisEcs3(tpl, plan, { sertakanCompleted: false }));
  const lengkap = await baca(await tulisEcs3(tpl, plan, { sertakanCompleted: true }));

  for (const ws of [prepared, lengkap]) {
    assert.equal(num(ws.getCell(15, 10).value), 2);       // BTS bulanan, Scheduled tgl 1
    assert.equal(num(ws.getCell(15, 40).value), 2);       // Total Scheduled
    assert.equal(num(ws.getCell(15, 8).value), 2);        // kolom H = total Scheduled sebulan
    assert.equal(num(ws.getCell(5, 8).value), 0);         // baris tak terpakai (sel H digabung) tetap 0
  }
  assert.equal(prepared.getCell(16, 10).value, null);     // Prepared: Completed kosong
  assert.equal(num(prepared.getCell(16, 40).value), 0);
  assert.equal(num(lengkap.getCell(16, 10).value), 1);    // Completed: hanya yang Finish
  assert.equal(num(lengkap.getCell(16, 40).value), 1);
});

test('pilihFolderTahunEcs3: hanya folder bernama persis tahun tujuan', () => {
  const entries = [
    { id: 'a', name: '2026', mimeType: 'application/vnd.google-apps.folder' },
    { id: 'b', name: '2027', mimeType: 'application/vnd.google-apps.folder' },
    { id: 'c', name: '2028', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    { id: 'd', name: 'Quality 2027', mimeType: 'application/vnd.google-apps.folder' },
  ];
  assert.equal(pilihFolderTahunEcs3(entries, 2027)?.id, 'b');
  assert.equal(pilihFolderTahunEcs3(entries, 2028), null);
  assert.equal(pilihFolderTahunEcs3([], 2027), null);
});
