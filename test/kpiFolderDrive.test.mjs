import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POLA_FOLDER, pilihSubfolder, pilihFileSpreadsheet, telusuriFolderBulan,
  parseBarisInstrumen, cariTabInstrumen, MIME_FOLDER, MIME_SHEETS,
} from '../src/lib/kpiFolderDrive.js';
import { poinPerawatanBulan } from '../src/lib/kpiDrive.js';

const folder = (id, name) => ({ id, name, mimeType: MIME_FOLDER });
const sheet = (id, name, modifiedTime = '2026-09-01T00:00:00Z') =>
  ({ id, name, mimeType: MIME_SHEETS, modifiedTime });

test('subfolder akar dikenali longgar: shift, rencana kerja, perawatan instrumen', () => {
  const akar = [
    folder('a', 'Perawatan Instrumen'),
    folder('b', 'Rencana Kerja'),
    folder('c', 'SHIFT'),
    folder('d', 'Lainnya'),
    sheet('e', 'shift.xlsx'),
  ];
  assert.equal(pilihSubfolder(akar, POLA_FOLDER.shift).id, 'c');
  assert.equal(pilihSubfolder(akar, POLA_FOLDER.rencanaKerja).id, 'b');
  assert.equal(pilihSubfolder(akar, POLA_FOLDER.perawatanInstrumen).id, 'a');
});

test('telusuri shift > tahun > bulan sampai file spreadsheet-nya', async () => {
  const isi = {
    shift: [folder('y25', '2025'), folder('y26', '2026')],
    y26: [folder('m8', '8. Agustus'), folder('m9', '9. September')],
    m9: [
      { id: 'pdf', name: 'catatan.pdf', mimeType: 'application/pdf' },
      sheet('s1', 'Shift BIPO September 2026'),
      sheet('s2', 'Jadwal September 2026', '2026-09-20T00:00:00Z'),
    ],
  };
  const list = async (id) => isi[id] || [];
  const hasil = await telusuriFolderBulan(list, folder('shift', 'shift'),
    { bulanIdx: 8, tahun: 2026 });
  assert.deepEqual(hasil.jalur, ['shift', '2026', '9. September']);
  const { file } = pilihFileSpreadsheet(hasil.isiBulan,
    { bulanIdx: 8, tahun: 2026, kataKunci: ['shift', 'bipo'] });
  assert.equal(file.id, 's1');
});

test('folder bulan langsung tanpa folder tahun (perawatan instrumen)', async () => {
  const isi = {
    ins: [folder('jan', 'Januari'), folder('feb', '2. Februari 2026')],
    feb: [sheet('i1', 'Jadwal Perawatan Instrumen Februari')],
  };
  const hasil = await telusuriFolderBulan(async (id) => isi[id] || [],
    folder('ins', 'Perawatan instrumen'), { bulanIdx: 1, tahun: 2026 });
  assert.deepEqual(hasil.jalur, ['Perawatan instrumen', '2. Februari 2026']);
  assert.equal(pilihFileSpreadsheet(hasil.isiBulan,
    { bulanIdx: 1, tahun: 2026, kataKunci: ['instrumen'] }).file.id, 'i1');
});

test('bulan tidak ada: gagal menyebut jalur dan isi folder terakhir', async () => {
  const isi = { rk: [folder('y26', '2026')], y26: [folder('m1', '1. Januari')] };
  const hasil = await telusuriFolderBulan(async (id) => isi[id] || [],
    folder('rk', 'rencana kerja'), { bulanIdx: 8, tahun: 2026 });
  assert.match(hasil.gagal, /September 2026 tidak ditemukan di rencana kerja > 2026/);
  assert.match(hasil.gagal, /"1\. Januari"/);
});

test('pilih file: spreadsheet Google + kata kunci + bulan/tahun menang atas xlsx', () => {
  const files = [
    { id: 'x', name: 'Rencana Kerja September 2026.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    sheet('g', 'Rencana September'),
    { id: 'p', name: 'rencana september 2026.pdf', mimeType: 'application/pdf' },
  ];
  const { file, kandidat } = pilihFileSpreadsheet(files,
    { bulanIdx: 8, tahun: 2026, kataKunci: ['rencana'] });
  assert.equal(file.id, 'g');
  assert.equal(kandidat.length, 3);
  assert.equal(pilihFileSpreadsheet([], { bulanIdx: 8, tahun: 2026 }).file, null);
});

test('baris perawatan instrumen berheader -> poin per lokasi berbeda per tanggal', () => {
  const rows = [
    ['Tanggal', 'Lokasi', 'Personil Pekerja', 'Status'],
    ['Senin, 7 September 2026', 'K63', 'Fadhil, Adib', 'Finish'],
    ['Senin, 7 September 2026', 'K59', 'Fadhil, Adib', 'Finish'],
    ['Selasa, 8 September 2026', 'K10', 'Alfa', 'Belum'],
  ];
  const items = parseBarisInstrumen(rows);
  const poin = poinPerawatanBulan(items, { bulanIdx: 8, tahun: 2026 });
  assert.deepEqual(poin.poin, { Fadhil: 2, Adib: 2 });
});

test('tab instrumen di spreadsheet jadwal dicari longgar', () => {
  assert.equal(cariTabInstrumen(['Jadwal Kunjungan MR', 'Perawatan Instrumen', 'Shift BIPO']),
    'Perawatan Instrumen');
  assert.equal(cariTabInstrumen(['Jadwal Instrumen Baru']), 'Jadwal Instrumen Baru');
  assert.equal(cariTabInstrumen(['Jadwal Kunjungan MR', 'Shift BIPO']), null);
});
