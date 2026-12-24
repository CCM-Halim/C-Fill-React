import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slotPeriode, poinPerawatanBulan, bacaShiftBipoBulan, hitungPicBulan,
  cocokkanNamaSumber, gabungHasilDrive,
} from '../src/lib/kpiDrive.js';
import { tulisIsianKpi, SHEET_WAJIB } from '../src/lib/kpiKertasKerja.js';

test('slot periode semester dan tahunan', () => {
  assert.deepEqual(slotPeriode('semester-1').map((s) => s.bulan), [[0], [1], [2], [3], [4], [5]]);
  assert.deepEqual(slotPeriode('semester-2').map((s) => s.label),
    ['Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']);
  assert.deepEqual(slotPeriode('tahunan').map((s) => s.bulan),
    [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11]]);
});

test('poin perawatan: contoh pengguna 19 Sep, 3 orang, K63 dan K59 = 2 poin tiap orang', () => {
  const items = [
    { tanggal: 'Sabtu, 19 September 2026', lokasi: 'K63', kegiatan: '1M', status: 'Finish' },
    { tanggal: 'Sabtu, 19 September 2026', lokasi: 'K59', kegiatan: '1M, 3M', status: 'Finish' },
    // Lokasi sama tanggal sama tidak dihitung dua kali.
    { tanggal: 'Sabtu, 19 September 2026', lokasi: 'K63', kegiatan: '3M', status: 'Finish' },
    // Belum finish dan tanpa tag tidak dihitung.
    { tanggal: 'Minggu, 20 September 2026', lokasi: 'K10', kegiatan: '1M', status: '' },
    { tanggal: 'Minggu, 20 September 2026', lokasi: 'K11', kegiatan: '', status: 'Finish' },
  ];
  const personilMalam = new Map([[19, ['Fadhil', 'Adib', 'Alfa']]]);
  const hasil = poinPerawatanBulan(items, { bulanIdx: 8, tahun: 2026, personilMalam });
  assert.deepEqual(hasil.poin, { Fadhil: 2, Adib: 2, Alfa: 2 });
  assert.equal(hasil.situs, 2);
  assert.equal(hasil.belumFinish, 1);
});

test('poin perawatan memakai Personil Pekerja bila ada', () => {
  const items = [
    { tanggal: 'Senin, 7 September 2026', lokasi: 'K1', kegiatan: '1M', status: 'Finish', personilPekerja: 'Bima, Ian' },
  ];
  const hasil = poinPerawatanBulan(items, {
    bulanIdx: 8, tahun: 2026, personilMalam: new Map([[7, ['Alfa']]]),
  });
  assert.deepEqual(hasil.poin, { Bima: 1, Ian: 1 });
});

function barisShift() {
  const header = ['', 'Nama', 'NIP', 'Contact'];
  for (let d = 1; d <= 30; d++) header.push(`${String(d).padStart(2, '0')}/09`);
  const buat = (nama, kode) => {
    const row = ['', nama, '123', '08'];
    for (let d = 1; d <= 30; d++) row.push(kode[d] || 'L');
    return row;
  };
  return [
    header,
    buat('Fadhil', { 19: 'M', 20: 'PM', 21: 'P' }),
    buat('Adib', { 19: 'M', 22: 'S' }),
    buat('Dandy Puji Setiawan', { 1: 'Fle', 2: 'Fle', 3: 'C' }),
    ['', '', '', 'Shift Malam'],
  ];
}

test('hari kerja Shift BIPO: P/S/M/PM/Fle dihitung, PM satu hari, personil malam terbaca', () => {
  const hasil = bacaShiftBipoBulan(barisShift(), { bulanIdx: 8 });
  assert.equal(hasil.error, null);
  assert.equal(hasil.hariKerja.Fadhil, 3);
  assert.equal(hasil.hariKerja.Adib, 2);
  assert.equal(hasil.hariKerja['Dandy Puji Setiawan'], 2);
  assert.deepEqual(hasil.personilMalam.get(19), ['Fadhil', 'Adib']);
  assert.deepEqual(hasil.personilMalam.get(20), ['Fadhil']);
});

test('PIC Shift mode daftar: tanggal + nama per shift', () => {
  const rows = [
    ['Hari & Tanggal', 'Shift Pagi', 'Shift Siang', 'Shift Malam'],
    ['19/09/2026', 'Bima', 'Adib', 'Alfa'],
    ['20/09/2026', 'Bima', 'Ian', 'Alfa'],
    ['05/10/2026', 'Bima', 'Adib', 'Alfa'], // bulan lain tidak dihitung
  ];
  const { pic, mode } = hitungPicBulan(rows, { bulanIdx: 8, tahun: 2026 });
  assert.equal(mode, 'daftar');
  assert.deepEqual(pic, { Bima: 2, Adib: 1, Alfa: 2, Ian: 1 });
});

test('PIC Shift mode matriks tanggal', () => {
  const header = ['', 'Nama'];
  for (let d = 1; d <= 30; d++) header.push(`${String(d).padStart(2, '0')}/09`);
  const row = ['', 'Alfa'];
  for (let d = 1; d <= 30; d++) row.push([2, 5, 9].includes(d) ? 'PIC' : '');
  const { pic, mode } = hitungPicBulan([header, row], { bulanIdx: 8, tahun: 2026 });
  assert.equal(mode, 'matriks');
  assert.equal(pic.Alfa, 3);
});

test('pencocokan nama dan penggabungan pemetaan', () => {
  const roster = [
    { kunci: 'foreman', nama: 'Dandy Puji Setiawan', panggilan: '' },
    { kunci: 0, nama: 'Ahmad Fadhila', panggilan: 'Fadhil' },
    { kunci: 1, nama: 'Toyibah', panggilan: 'Toyibah' },
  ];
  assert.equal(cocokkanNamaSumber('Fadhil', roster), 0);
  assert.equal(cocokkanNamaSumber('Thoyibah', roster), null); // beda ejaan: manual
  assert.equal(cocokkanNamaSumber('Dandy', roster), 'foreman');
  const hasil = {
    perawatan: { Fadhil: [1, 2, 0, 0, 0, 0], Thoyibah: [3, 0, 0, 0, 0, 0] },
    hariKerja: {}, pic: { Fadhil: [0, 0, 4, 0, 0, 0] },
  };
  const gabung = gabungHasilDrive(hasil, { Fadhil: 0, Thoyibah: 1 }, roster);
  assert.deepEqual(gabung[0].perawatan, [1, 2, 0, 0, 0, 0]);
  assert.deepEqual(gabung[1].perawatan, [3, 0, 0, 0, 0, 0]);
  assert.equal(gabung[0].pic[2], 4);
});

test('tulis hasil Drive ke sel statistik slot, tanpa Drive tidak menyentuh statistik', () => {
  const sheets = {};
  for (const nama of [...SHEET_WAJIB, 'Total Dinasan 2026']) {
    const sel = {};
    sheets[nama] = {
      name: nama,
      getCell(a, k) {
        const kunci = k ? `${a},${k}` : a;
        if (!sel[kunci]) sel[kunci] = { value: null };
        return sel[kunci];
      },
    };
  }
  const wb = {
    getWorksheet: (n) => sheets[n],
    worksheets: Object.values(sheets),
    calculation: {},
  };
  const isian = {
    foreman: { drill: 2, admin: 10, perawatan: [40, 41, 42, 43, 44, 45] },
    deputy: { drill: 2, admin: 10, perawatan: [40, 41, 42, 43, 44, 45] },
    teknisi: Array.from({ length: 11 }, () => ({ corrective: 0, tambahan: 0, picJuli: 9, picAgustus: 9 })),
    drillPic: ['', ''],
  };
  tulisIsianKpi(wb, isian);
  // Tanpa Drive: sel statistik teknisi tidak disentuh (rumus template utuh).
  assert.equal(sheets['Statistik Perawatan Mandiri'].getCell(4, 3).value, null);
  assert.equal(sheets['Statistik PIC Serah Terima Shif'].getCell('I2').value, 9);

  isian.drive = {
    labelSlot: slotPeriode('semester-2').map((s) => s.label),
    teknisiPerawatan: Array.from({ length: 11 }, (_, i) => [i, 0, 0, 0, 0, 0]),
    teknisiPic: Array.from({ length: 11 }, () => [1, 2, 3, 4, 5, 6]),
    hariKerja: {
      foreman: [20, 21, 22, 20, 21, 22],
      deputy: [19, 20, 21, 19, 20, 21],
      teknisi: Array.from({ length: 11 }, () => [15, 15, 15, 15, 15, 15]),
    },
  };
  tulisIsianKpi(wb, isian);
  const perawatan = sheets['Statistik Perawatan Mandiri'];
  assert.equal(perawatan.getCell(1, 3).value, 'Juli');
  assert.equal(perawatan.getCell(1, 8).value, 'Desember');
  assert.equal(perawatan.getCell(4, 3).value, 0);
  assert.equal(perawatan.getCell(5, 3).value, 1);
  const pic = sheets['Statistik PIC Serah Terima Shif'];
  assert.equal(pic.getCell(2, 8).value, 6);
  assert.equal(pic.getCell('I2').value, 0); // Juli manual dinolkan
  const dinasan = sheets['Total Dinasan 2026'];
  assert.equal(dinasan.getCell(1, 3).value, 'Juli');
  assert.equal(dinasan.getCell(3, 3).value, 20);
  assert.equal(dinasan.getCell(4, 13).value, 21);
  assert.equal(dinasan.getCell(5, 3).value, 15);
});
