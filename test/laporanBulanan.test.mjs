import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ringkasProgress, pekerjaanLuarRencana, hitungKehadiran,
  parseNamaFileCp, pilihCpBulan, pilihGangguanLaporan, namaFileLaporan,
} from '../src/lib/laporanBulanan.js';
import { buatDocxLaporan } from '../src/lib/laporanBulananDocx.js';

const item = (kegiatan, status, extra = {}) => ({
  tanggal: 'Senin,03 November 2026', jam: '', lokasi: 'K6 Base Station',
  kegiatan, detail: '', pic: '', temuan: '', status, keterangan: '', ...extra,
});

test('ringkasProgress: Rencana/Realisasi per periode + persen keseluruhan', () => {
  const items = [
    item('1M, 3M, 6M', 'Finish'),
    item('1M', 'Finish'),
    item('1M', 'Not Yet'),
    item('3M', 'Finish'),
    item('1Y', 'Finish'),
    item('', 'Finish'), // tanpa tag: tidak masuk tabel progres
  ];
  const r = ringkasProgress(items);
  assert.equal(r.perPeriode['1M'].teks, '3/2');
  assert.equal(r.perPeriode['3M'].teks, '2/2');
  assert.equal(r.perPeriode['6M'].teks, '1/1');
  assert.equal(r.perPeriode['1Y'].teks, '1/1');
  assert.equal(r.totalRencana, 7);
  assert.equal(r.totalRealisasi, 6);
  assert.equal(r.persen, 86);
});

test('pekerjaanLuarRencana: hanya baris tanpa tag periode di bulan laporan', () => {
  const items = [
    item('1M, 3M', 'Finish', { detail: 'Perawatan rutin' }),
    item('', 'Finish', { detail: 'Perbaikan kabel optik', lokasi: 'K70' }),
    item('Inspeksi khusus', 'Not Yet', { detail: 'Cek antena', tanggal: 'Rabu,05 November 2026' }),
    item('', 'Finish', { detail: 'Bulan lalu', tanggal: 'Senin,05 Oktober 2026' }),
    item('', 'Finish', { detail: '', kegiatan: '' }), // baris kosong dilewati
    item('', 'Finish', { detail: 'Tanggal rusak', tanggal: 'tidak jelas' }),
  ];
  const { daftar, peringatan } = pekerjaanLuarRencana(items, { bulanIdx: 10, tahun: 2026 });
  assert.equal(daftar.length, 2);
  assert.equal(daftar[0].detail, 'Perbaikan kabel optik');
  assert.equal(daftar[0].catatan, 'pekerjaan dilakukan dengan baik');
  assert.equal(daftar[1].detail, 'Cek antena');
  assert.equal(peringatan.length, 1);
});

test('hitungKehadiran: P/S/M/PM hadir, C cuti, SK sakit, tanggal berbeda', () => {
  const header = ['No', 'Nama', 'NIP', 'Kontak',
    ...Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(2, '0')}/11`)];
  const barisOrang = (nama, kodePerHari) => {
    const r = ['', nama, '', ''];
    for (let d = 1; d <= 30; d++) r.push(kodePerHari[d] || '');
    return r;
  };
  const rows = [
    header,
    barisOrang('Andi', { 1: 'P', 2: 'S', 3: 'M', 4: 'PM', 5: 'L', 6: 'C', 7: 'C', 8: 'SK' }),
    barisOrang('Budi', { 1: 'P', 2: 'P', 3: 'Sakit', 4: 'X' }),
    ['', '', '', ''], // berhenti di baris tanpa nama
    barisOrang('Tidak Ikut', { 1: 'P' }),
  ];
  const { daftar, peringatan, error } = hitungKehadiran(rows, { bulanIdx: 10, tahun: 2026 });
  assert.equal(error, null);
  assert.deepEqual(daftar, [
    { nama: 'Andi', upt: 'Halim', hadir: 4, cuti: 2, sakit: 1 },
    { nama: 'Budi', upt: 'Halim', hadir: 2, cuti: 0, sakit: 1 },
  ]);
  assert.equal(peringatan.length, 1);
  assert.match(peringatan[0], /X/);
});

test('parseNamaFileCp: nomor CP, tanggal, dan detail dari nama file', () => {
  const a = parseNamaFileCp({ name: 'CP NO. 279-26 Perawatan 1M 3M 6M di K6 dan K10 03-11-2026.pdf' });
  assert.equal(a.noCp, 'CP NO. 279-26');
  assert.equal(a.tanggal.getDate(), 3);
  assert.equal(a.tanggal.getMonth(), 10);
  assert.match(a.detail, /Perawatan 1M 3M 6M di K6 dan K10/);

  const b = parseNamaFileCp({ name: 'CP-280-26_2026-11-04.pdf' });
  assert.equal(b.noCp, 'CP NO. 280-26');
  assert.equal(b.tanggal.getDate(), 4);

  const c = parseNamaFileCp({ name: 'CP 281/2026 instalasi antena.pdf', modifiedTime: '2026-11-05T02:00:00Z' });
  assert.equal(c.noCp, 'CP NO. 281-26');
  assert.equal(c.sumberTanggal, 'modifiedTime');

  const d = parseNamaFileCp({ name: 'dokumen tanpa nomor.pdf' });
  assert.equal(d.noCp, '');
  assert.equal(d.tanggal, null);
});

test('pilihCpBulan: hanya CP bulan laporan, yang tak bertanggal diperingatkan', () => {
  const files = [
    { id: '1', name: 'CP NO. 279-26 perawatan 03-11-2026.pdf', mimeType: 'application/pdf' },
    { id: '2', name: 'CP NO. 270-26 perawatan 03-10-2026.pdf', mimeType: 'application/pdf' },
    { id: '3', name: 'CP NO. 280-26 tanpa tanggal.pdf', mimeType: 'application/pdf' },
    { id: '4', name: 'Subfolder', mimeType: 'application/vnd.google-apps.folder' },
  ];
  const { daftar, peringatan } = pilihCpBulan(files, { bulanIdx: 10, tahun: 2026 });
  assert.equal(daftar.length, 1);
  assert.equal(daftar[0].noCp, 'CP NO. 279-26');
  assert.equal(peringatan.length, 1);
});

test('pilihGangguanLaporan: Open lama + semua bulan laporan, urut tanggal', () => {
  const g = (day, month, year, status, extra = {}) => ({
    tanggal: { day, month, year }, status, lokasi: `K${day}+000`, alat: '', fenomena: 'AC offline',
    analisis: '', pulihRaw: '', tab: 'Gangguan AC', baris: day, ...extra,
  });
  const items = [
    g(8, 2, 2026, 'open'),                       // lama masih Open: masuk
    g(10, 9, 2026, 'closed'),                    // lama sudah Close: tidak masuk
    g(6, 11, 2026, 'open'),                      // bulan laporan Open: masuk
    g(14, 11, 2026, 'closed', { pulihRaw: '15/11/2026 10:00' }), // bulan laporan Close: masuk
    g(2, 12, 2026, 'open'),                      // bulan depan: tidak masuk
    { tanggal: null, status: 'open', lokasi: 'K1', tab: 'X', baris: 1 }, // tanpa tanggal
  ];
  const { daftar, peringatan } = pilihGangguanLaporan(items, { bulanIdx: 10, tahun: 2026 });
  assert.equal(daftar.length, 3);
  assert.equal(daftar[0].tanggal.month, 2);
  assert.equal(daftar[1].status, 'Open');
  assert.equal(daftar[2].status, 'Close');
  assert.deepEqual(daftar[2].tanggalTl, { day: 15, month: 11, year: 2026 });
  assert.match(daftar[0].detail, /AC offline/);
  assert.equal(peringatan.length, 1);
});

test('namaFileLaporan mengikuti pola template', () => {
  assert.equal(namaFileLaporan(10, 2026), 'Laporan_Bulanan_UPT_CCM_Halim_November_2026.docx');
});

test('buatDocxLaporan menghasilkan .docx yang tidak kosong', async () => {
  const blob = await buatDocxLaporan({
    bulanIdx: 10,
    tahun: 2026,
    kondisiUmum: 'Normal.',
    progress: ringkasProgress([item('1M', 'Finish')]),
    gangguan: [],
    cp: [],
    luarRencana: [],
    personel: [{ nama: 'Andi', upt: 'Halim', hadir: 22, cuti: 0, sakit: 0 }],
    kendala: ['Rumput tebal'],
    rencanaBulanDepan: ['Perawatan rutin'],
  });
  assert.ok(blob.size > 1000);
});
