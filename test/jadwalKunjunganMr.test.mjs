import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  wilayahTriwulan, diWilayahTriwulan, kegiatanLokasi, frekuensiEcs2Bulan,
  pilihPicMr, temuanDariGangguan, susunJadwalMr, daftarLokasiMr, namaFileJadwalMr,
} from '../src/lib/jadwalKunjunganMr.js';
import { tulisJadwalMr } from '../src/lib/jadwalKunjunganMrExcel.js';
import { STATUS } from '../src/lib/gangguanLog.js';

const ecs2 = [
  { blok: 'base_relay', freqKey: '3M', location: 'Base station, relay station-22', months: [22, 0, 0, 22, 0, 0, 22, 0, 0, 22, 0, 0] },
  { blok: 'base_relay', freqKey: '6M', location: 'Base station, relay station-22', months: [22, 0, 0, 0, 0, 0, 22, 0, 0, 0, 0, 0] },
  { blok: 'base_relay', freqKey: '1Y', location: 'Base station, relay station-22', months: [22, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { blok: 'power', freqKey: '3M', location: 'Power station booth 10', months: [0, 10, 0, 0, 10, 0, 0, 10, 0, 0, 10, 0] },
];

test('wilayah triwulan tiga kelompok bulan', () => {
  assert.deepEqual([0, 3, 6, 9].map((b) => wilayahTriwulan(b).label), Array(4).fill('Km0-Km31'));
  assert.deepEqual([1, 4, 7, 10].map((b) => wilayahTriwulan(b).label), Array(4).fill('Km32-Km63'));
  assert.deepEqual([2, 5, 8, 11].map((b) => wilayahTriwulan(b).label), Array(4).fill('Km66-Km83'));
  assert.equal(diWilayahTriwulan('K31 + 367 Base Station', 0), true);
  assert.equal(diWilayahTriwulan('K32 + 475 Substation 1', 0), false);
  assert.equal(diWilayahTriwulan('K63 + 174 base station', 1), true);
  assert.equal(diWilayahTriwulan('K66 + 000 Base Station', 2), true);
});

test('kegiatan E gabungan dari ECS2 + wilayah', () => {
  const jan = frekuensiEcs2Bulan(ecs2, 0);
  assert.equal(kegiatanLokasi('K6 + 352 Base Station', 0, jan).kegiatan, '1M, 3M, 6M, 1Y');
  // Di luar wilayah Januari: 3M tidak diisi, 6M/1Y tetap dari ECS2.
  const luar = kegiatanLokasi('K45 + 241 Base Station', 0, jan);
  assert.equal(luar.kegiatan, '1M, 6M, 1Y');
  assert.match(luar.catatan.join(' '), /di luar wilayah/);
  const feb = frekuensiEcs2Bulan(ecs2, 1);
  assert.equal(kegiatanLokasi('K42 + 365 AT station 3', 1, feb).kegiatan, '1M, 3M');
  assert.equal(kegiatanLokasi('Lokasi bebas', 0, jan).kegiatan, '1M');
});

test('PIC merata pagi/malam, tanpa PIC terdeteksi', () => {
  const personil = [
    { nama: 'Satu', pola: ['P', 'P', 'L'] },
    { nama: 'Dua', pola: ['P', 'M', 'L'] },
    { nama: 'Tiga', pola: ['M', 'P', 'L'] },
  ];
  const { pic, total, tanpaPic } = pilihPicMr([
    { hari: 1, jam: '09:00' }, { hari: 1, jam: '09:00' },
    { hari: 1, jam: '22:00' }, { hari: 2, jam: '09:00' },
    { hari: 3, jam: '09:00' },
  ], personil);
  assert.deepEqual(pic.slice(0, 2).sort(), ['Dua', 'Satu']);
  assert.equal(pic[2], 'Tiga');
  assert.deepEqual(tanpaPic, [4]);
  assert.ok(Math.max(...Object.values(total)) - Math.min(...Object.values(total)) <= 1);
});

test('H hanya gangguan Open di Km lokasi itu', () => {
  const gangguan = [
    { status: STATUS.OPEN, lokasi: 'K63 Base Station', alat: 'UPS', fenomena: 'alarm' },
    { status: STATUS.CLOSED, lokasi: 'K63', alat: 'AC', fenomena: 'selesai' },
    { status: STATUS.OPEN, lokasi: 'K10', alat: 'BTS', fenomena: 'down' },
  ];
  const t = temuanDariGangguan(gangguan, 'K63 + 174 base station');
  assert.equal(t.jumlah, 1);
  assert.match(t.teks, /UPS/);
  assert.doesNotMatch(t.teks, /AC|BTS/);
});

test('susun + daftar lokasi + nama file', () => {
  const { baris, ringkasan } = susunJadwalMr(
    [{ hari: 2, jam: '09:00', lokasi: 'K6 + 352 Base Station' },
     { hari: 1, jam: '22:00', lokasi: 'K45 + 241 Base Station', temuanManual: 'cek manual' }],
    {
      bulan: 0, ecs2Items: ecs2,
      personilShift: [{ nama: 'Satu', pola: ['M', 'P'] }],
      gangguan: [{ status: STATUS.OPEN, lokasi: 'K6', alat: 'ODF', fenomena: 'kotor' }],
    },
  );
  assert.equal(baris[0].hari, 1);
  assert.equal(baris[1].kegiatan, '1M, 3M, 6M, 1Y');
  assert.match(baris[1].temuan, /ODF/);
  assert.match(baris[0].temuan, /cek manual/);
  assert.equal(ringkasan.tag['3M'], 1);
  assert.ok(daftarLokasiMr(ecs2).length >= 46);
  assert.equal(namaFileJadwalMr(0, 2027), 'Jadwal Kunjungan MR Januari 2027.xlsx');
});

test('workbook: rumus J/L-O, kolom P, sheet pendamping', async () => {
  const { baris } = susunJadwalMr(
    [{ hari: 1, jam: '09:00', lokasi: 'K6 + 352 Base Station' }],
    { bulan: 0, ecs2Items: ecs2, personilShift: [{ nama: 'Satu', pola: ['P'] }], gangguan: [] },
  );
  const buffer = await tulisJadwalMr({ bulan: 0, tahun: 2027, baris, shiftBuffer: null });
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  assert.deepEqual(wb.worksheets.map((w) => w.name), [
    'Jadwal Kunjungan MR', '📤 Laporan Siap Kirim', 'Jadwal Perawatan CCTV',
    'Kode Perawatan', 'Jadwal Perawatan Instrumen', 'Shift BIPO',
  ]);
  const ws = wb.getWorksheet('Jadwal Kunjungan MR');
  assert.equal(ws.getCell('L1').value, 'Progress Harian Pekerjaan');
  assert.equal(ws.getCell('E3').value, '1M, 3M, 6M, 1Y');
  assert.equal(ws.getCell('F3').value, 'M1');
  assert.equal(ws.getCell('G3').value, 'Satu');
  assert.match(ws.getCell('J3').value.formula, /IF\(TODAY\(\)>\$B\$3:\$B\$3,"Finish","Not Yet"\)/);
  assert.match(ws.getCell('L3').value.formula, /COUNTIF\(\$E\$3, "\*1M\*"\)/);
  assert.match(ws.getCell('O3').value.formula, /COUNTIF\(\$E\$3, "\*1Y\*"\)/);
  assert.ok(ws.getColumn('P').width > 0);
  assert.equal(ws.getCell('P3').value, null);
});

test('lokasi CCTV dari sheet contoh masuk daftar, kelompok menentukan 3M', () => {
  const daftar = daftarLokasiMr(ecs2);
  const nama = daftar.map((d) => d.nama);
  assert.equal(new Set(nama.map((n) => n.toLowerCase())).size, nama.length);
  assert.ok(!nama.includes('CCTV Emergency Stairs K32, K34, K37'));
  for (const n of ['Halim Station-4', 'Crossway Bridge K4 - 2', 'Emergency Stairs K7',
    'Emergency Stairs K28', 'Emergency Stairs K32', 'Emergency Stairs K37',
    'Karawang Station-4', 'Crossway Bridge K53 - 2', 'Inlet & Outlet Tunnel']) {
    assert.ok(nama.includes(n), n);
  }
  assert.equal(daftar.filter((d) => d.sumber === 'cctv').length, 16);
  assert.equal(nama.length, 62);
  // Kelompok Jan/Apr/Jul/Okt: 3M di Januari, tidak di Februari.
  assert.equal(kegiatanLokasi('Emergency Stairs K7', 0, {}).kegiatan, '1M, 3M');
  assert.equal(kegiatanLokasi('Emergency Stairs K7', 1, {}).kegiatan, '1M');
  // Kelompok Feb/Mei/Agu/Nov dan Mar/Jun/Sep/Des.
  assert.equal(kegiatanLokasi('Karawang Station-4', 1, {}).kegiatan, '1M, 3M');
  assert.equal(kegiatanLokasi('Inlet & Outlet Tunnel', 2, {}).kegiatan, '1M, 3M');
  assert.equal(kegiatanLokasi('Inlet & Outlet Tunnel', 0, {}).kegiatan, '1M');
  // 6M/1Y CCTV dari ECS2 blok in-tube bulan itu.
  const freq = frekuensiEcs2Bulan([
    { blok: 'intube', freqKey: '6M', location: 'In-tube interval - 43', months: [43, 0, 0, 0, 0, 0, 43, 0, 0, 0, 0, 0] },
  ], 0);
  assert.equal(kegiatanLokasi('Halim Station-4', 0, freq).kegiatan, '1M, 3M, 6M');
});

test('workbook: sheet Shift BIPO varian nama disamakan persis, isi dipertahankan', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const acuan = new ExcelJS.Workbook();
  const bipo = acuan.addWorksheet('Shift BIPO Januari 2027');
  bipo.getCell('C5').value = 'Nama';
  bipo.getCell('C6').value = 'Satu';
  acuan.addWorksheet('PIC Laporan Shift').getCell('A1').value = 'buang';
  const shiftBuffer = await acuan.xlsx.writeBuffer();
  const { baris } = susunJadwalMr(
    [{ hari: 1, jam: '09:00', lokasi: 'K6 + 352 Base Station' }],
    { bulan: 0, ecs2Items: ecs2, personilShift: [{ nama: 'Satu', pola: ['P'] }], gangguan: [] },
  );
  const buffer = await tulisJadwalMr({ bulan: 0, tahun: 2027, baris, shiftBuffer });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  assert.ok(wb.getWorksheet('Shift BIPO'));
  assert.equal(wb.getWorksheet('Shift BIPO Januari 2027'), undefined);
  assert.equal(wb.getWorksheet('PIC Laporan Shift'), undefined);
  assert.equal(wb.getWorksheet('Shift BIPO').getCell('C6').value, 'Satu');
});

test('workbook tanpa acuan shift: Shift BIPO struktur kosong berheader tanggal', async () => {
  const { baris } = susunJadwalMr(
    [{ hari: 1, jam: '09:00', lokasi: 'K6 + 352 Base Station' }],
    { bulan: 0, ecs2Items: ecs2, personilShift: [{ nama: 'Satu', pola: ['P'] }], gangguan: [] },
  );
  const buffer = await tulisJadwalMr({ bulan: 0, tahun: 2027, baris, shiftBuffer: null });
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const bipo = wb.getWorksheet('Shift BIPO');
  assert.equal(bipo.getCell('B5').value, 'Nama');
  assert.equal(bipo.getCell('E5').value.getUTCDate(), 1);
  assert.equal(bipo.getCell('AI5').value.getUTCDate(), 31);
});
