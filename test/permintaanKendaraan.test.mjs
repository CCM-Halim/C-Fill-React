import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ISIAN_BAWAAN, terbilang, formatHariTanggal, buatTeksChat, buatBarisPdf,
  namaFilePdf, ringkasanJenis, totalUnit, PILIHAN_KEBERANGKATAN,
  normalisasiKeberangkatan,
} from '../src/lib/permintaanKendaraan.js';
import { buatPdfKendaraan } from '../src/lib/permintaanKendaraanPdf.js';

test('terbilang Indonesia', () => {
  assert.equal(terbilang(0), 'nol');
  assert.equal(terbilang(1), 'satu');
  assert.equal(terbilang(11), 'sebelas');
  assert.equal(terbilang(20), 'dua puluh');
  assert.equal(terbilang(21), 'dua puluh satu');
  assert.equal(terbilang(100), 'seratus');
  assert.equal(terbilang(115), 'seratus lima belas');
  assert.equal(terbilang(1000), 'seribu');
  assert.equal(terbilang(2026), 'dua ribu dua puluh enam');
});

test('hari/tanggal Indonesia dari ISO', () => {
  assert.equal(formatHariTanggal('2026-12-21'), 'Senin, 21 Desember 2026');
  assert.equal(formatHariTanggal('bukan-tanggal'), '');
});

test('teks chat persis format contoh pengguna', () => {
  assert.equal(buatTeksChat(ISIAN_BAWAAN), [
    'Jumlah: 2 unit kendaraan (elf dan suv)',
    '',
    'Hari/Tanggal: Senin, 21 Desember 2026',
    'Durasi: Pukul 08.00 WIB - selesai',
    'Agenda:',
    '1. Perawatan Peralatan Telekomunikasi',
    '2. Training Peserta Batch 5 Telekomunikasi',
    '',
    'Tujuan: K4',
    'Peserta: 20 (dua puluh) orang personil',
    'Berangkat dari: Stasiun Halim',
  ].join('\n'));
});

test('jenis kendaraan dengan jumlah > 1 dan jam selesai tertentu', () => {
  const isian = {
    ...ISIAN_BAWAAN,
    kendaraan: [{ jenis: 'elf', jumlah: 2 }, { jenis: 'suv', jumlah: 1 }, { jenis: 'pickup', jumlah: 1 }],
    sampaiSelesai: false,
    jamSelesai: '17:30',
  };
  assert.equal(totalUnit(isian.kendaraan), 4);
  assert.equal(ringkasanJenis(isian.kendaraan), '2 elf, suv dan pickup');
  assert.match(buatTeksChat(isian), /Durasi: Pukul 08\.00 WIB - 17\.30/);
});

test('baris PDF dwibahasa dan nama file seperti contoh', () => {
  const baris = buatBarisPdf(ISIAN_BAWAAN);
  assert.deepEqual(baris[0], { label: ['Hari/Tanggal', 'Day /Date'], nilai: ['Senin, 21 Desember 2026'] });
  assert.deepEqual(baris[1].nilai, ['08:00 - Selesai']);
  assert.deepEqual(baris[3].nilai, ['Stasiun Halim']);
  assert.deepEqual(baris[4].nilai, [
    '1. Perawatan Peralatan Telekomunikasi',
    '2. Training Peserta Batch 5 Telekomunikasi',
  ]);
  assert.deepEqual(baris[5].nilai, ['20 (dua puluh) orang personil']);
  assert.match(baris[6].nilai[0], /^Dandy Puji S\. \(wa\.me\/\+62\d+\)$/);
  assert.equal(namaFilePdf(ISIAN_BAWAAN), '06_Formulir_Kendaraan_Senin_21_Desember_2026.pdf');
  assert.equal(namaFilePdf({ ...ISIAN_BAWAAN, nomorUrut: '7' }),
    '07_Formulir_Kendaraan_Senin_21_Desember_2026.pdf');
});

test('PDF terbentuk: header, judul, dan xref utuh', () => {
  const byte = buatPdfKendaraan(ISIAN_BAWAAN, {});
  const teks = new TextDecoder('latin1').decode(byte);
  assert.ok(teks.startsWith('%PDF-1.4'));
  assert.match(teks, /FORMULIR PERMOHONAN KENDARAAN OPERASIONAL/);
  assert.match(teks, /OPERATIONAL VEHICLE APPLICATION FORM/);
  assert.match(teks, /Senin, 21 Desember 2026/);
  assert.match(teks, /Manager Communication Technology/);
  assert.ok(teks.trimEnd().endsWith('%%EOF'));
});

test('keberangkatan dropdown: hanya Stasiun Halim dan Stasiun Karawang', () => {
  assert.deepEqual(PILIHAN_KEBERANGKATAN, ['Stasiun Halim', 'Stasiun Karawang']);
  assert.equal(ISIAN_BAWAAN.berangkatDari, 'Stasiun Halim');
  const karawang = { ...ISIAN_BAWAAN, berangkatDari: 'Stasiun Karawang' };
  assert.match(buatTeksChat(karawang), /Berangkat dari: Stasiun Karawang/);
  assert.deepEqual(buatBarisPdf(karawang)[3].nilai, ['Stasiun Karawang']);
  // nilai lama/asing dinormalisasi ke pilihan dropdown
  assert.equal(normalisasiKeberangkatan('Halim'), 'Stasiun Halim');
  assert.equal(normalisasiKeberangkatan('Karawang'), 'Stasiun Karawang');
  assert.equal(normalisasiKeberangkatan(''), 'Stasiun Halim');
  assert.match(buatTeksChat({ ...ISIAN_BAWAAN, berangkatDari: 'Halim' }),
    /Berangkat dari: Stasiun Halim/);
});
