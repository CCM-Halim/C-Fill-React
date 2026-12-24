import test from 'node:test';
import assert from 'node:assert/strict';
import {
  susunNilaiSiapIsi, teksNilaiPerOrang, tsvNilaiSiapIsi, csvNilaiSiapIsi,
  hitungDrillTeknisi, persenKpi, penyebutBawaanPimpinan,
} from '../src/lib/kpiNilaiSiapIsi.js';

const isianDasar = () => ({
  foreman: {
    nama: 'Foreman Contoh', drill: 2, admin: 10, corrective: 0,
    perawatan: [46, 46, 46, 46, 46, 46], pengawasan: 118,
  },
  deputy: {
    nama: 'Deputy Contoh', drill: 2, admin: 10, corrective: 0,
    perawatan: [46, 46, 46, 46, 46, 46], pengawasan: 118,
  },
  teknisi: [{
    nama: 'Ahmad Fadhila', panggilan: 'Fadhil', corrective: 0, tambahan: 0,
    picJuli: 0, picAgustus: 0,
    lampiran: { drill: 2, perawatan: 90, admin: 218 },
  }],
  drillPic: ['Fadhil, Alfa', 'Fadhil'],
});

test('teknisi tanpa Drive: urutan aplikasi KPI, nilai cache Lampiran', () => {
  const [, , fadhil] = susunNilaiSiapIsi(isianDasar());
  assert.deepEqual(fadhil.kategori.map((k) => [k.nama, k.nilai]), [
    ['Corrective Maintenance', 0],
    ['Emergency Drill', 2],
    ['Perawatan Mandiri', 90],
    ['Pekerjaan Administrasi', 218],
    ['Pekerjaan Tambahan', 0],
  ]);
  assert.match(teksNilaiPerOrang(fadhil, 'Semester 1 2026'),
    /Perawatan Mandiri: 90/);
});

test('teknisi dengan Drive: PM slot, Admin = PIC x2 + PM', () => {
  const isian = isianDasar();
  isian.drive = {
    teknisiPerawatan: [[15, 15, 15, 15, 15, 15]],
    teknisiPic: [[10, 11, 10, 11, 11, 11]],
    hariKerja: { foreman: [20, 20, 20, 20, 19, 19], deputy: [20, 20, 20, 20, 19, 19] },
    hariTerjadwal: { foreman: [19, 19, 19, 19, 18, 18], deputy: [19, 19, 19, 19, 18, 18] },
  };
  const [, , fadhil] = susunNilaiSiapIsi(isian);
  const nilai = Object.fromEntries(fadhil.kategori.map((k) => [k.nama, k.nilai]));
  assert.equal(nilai['Perawatan Mandiri'], 90);
  assert.equal(nilai['Pekerjaan Administrasi'], 218);
});

test('Foreman nilai mentah bersatuan/target, Deputy persen', () => {
  const isian = isianDasar();
  isian.drive = {
    teknisiPerawatan: [[0, 0, 0, 0, 0, 0]], teknisiPic: [[0, 0, 0, 0, 0, 0]],
    hariKerja: { foreman: [118, 0, 0, 0, 0, 0], deputy: [118, 0, 0, 0, 0, 0] },
    hariTerjadwal: { foreman: [112, 0, 0, 0, 0, 0], deputy: [112, 0, 0, 0, 0, 0] },
  };
  const [foreman, deputy] = susunNilaiSiapIsi(isian, { jumlahBulan: 6 });
  assert.equal(foreman.persen, false);
  assert.deepEqual(
    foreman.kategori.map((k) => [k.nama, k.nilai, k.satuan, k.target]),
    [
      ['Perbaikan Peralatan', 0, 'Event', 0],
      ['Emergency Drill', 2, 'Event', 0],
      ['Perawatan mandiri', 276, 'Item', 276],
      ['Pekerjaan Administrasi', 10, 'Report', 10],
      ['Pengawasan Keselamatan', 118, 'Hari', 118],
    ]);
  const teks = teksNilaiPerOrang(foreman, 'Semester 1 2026');
  assert.match(teks, /Perbaikan Peralatan: 0 Event \(target 0 Event\)/);
  assert.match(teks, /Perawatan mandiri: 276 Item \(target 276 Item\)/);
  assert.match(teks, /Pengawasan Keselamatan: 118 Hari \(target 118 Hari\)/);
  assert.doesNotMatch(teks, /%/);

  assert.equal(deputy.persen, true);
  const kat = Object.fromEntries(deputy.kategori.map((k) => [k.nama, k]));
  assert.equal(kat['Corrective Maintenance'].persen, 0);
  assert.equal(kat['Emergency Drill'].persen, 100);
  assert.equal(kat['Perawatan Mandiri'].persen, 100); // 276/(46x6)
  assert.equal(kat['Pekerjaan Administrasi'].persen, 100);
  assert.equal(kat['Pengawasan keselamatan pekerjaan'].persen, 105.36);
  assert.equal(kat['Pengawasan keselamatan pekerjaan'].nilai, 118);
  assert.match(teksNilaiPerOrang(deputy), /Pengawasan keselamatan pekerjaan: 105\.36% \(118\/112\)/);
});

test('target PM Foreman bawaan 276 semester dan tahunan, bisa diubah', () => {
  assert.equal(
    penyebutBawaanPimpinan({}, 'foreman', 6)['Perawatan mandiri'], 276);
  assert.equal(
    penyebutBawaanPimpinan({}, 'foreman', 12)['Perawatan mandiri'], 276);
  assert.equal(
    penyebutBawaanPimpinan({}, 'deputy', 12)['Perawatan Mandiri'], 552);
  const [foreman, deputy] = susunNilaiSiapIsi(isianDasar(), {
    jumlahBulan: 12,
    penyebut: {
      foreman: { 'Perawatan mandiri': 552 },
      deputy: { 'Emergency Drill': 4 },
    },
  });
  assert.equal(
    foreman.kategori.find((k) => k.nama === 'Perawatan mandiri').target, 552);
  assert.equal(
    deputy.kategori.find((k) => k.nama === 'Emergency Drill').persen, 50);
  assert.equal(persenKpi(5, 0), 0);
});

test('drill teknisi meniru COUNTIF nama panggilan', () => {
  assert.equal(hitungDrillTeknisi(['fadhil, alfa', 'FADHIL'], 'Fadhil'), 2);
  assert.equal(hitungDrillTeknisi(['Alfa'], ''), 0);
});

test('TSV dan CSV memuat mentah dan persen', () => {
  const daftar = susunNilaiSiapIsi(isianDasar());
  const tsv = tsvNilaiSiapIsi(daftar);
  assert.match(tsv, /Nama\tPeran\tPerbaikan Peralatan\tCorrective Maintenance/);
  assert.match(tsv, /Foreman Contoh\tForeman\t0\t\t2\t\t276\t10\t\t\t118/);
  assert.match(tsv, /Ahmad Fadhila\tTeknisi\t\t0\t2\t90\t\t218\t0/);
  const csv = csvNilaiSiapIsi(daftar);
  assert.match(csv, /Pengawasan keselamatan pekerjaan \(%\)/);
  assert.match(csv, /Deputy Contoh,Deputy Foreman/);
});
