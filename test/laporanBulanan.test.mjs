import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ringkasProgress, pekerjaanLuarRencana, hitungKehadiran,
  parseNamaFileCp, pilihCpBulan, pilihGangguanLaporan, namaFileLaporan,
  parseBarisCpDariItemPdf, hitungShiftMalam, lokasiJadwalPadaTanggal,
  gabungLokasi, susunDetailCp,
} from '../src/lib/laporanBulanan.js';
import { buatDocxLaporan } from '../src/lib/laporanBulananDocx.js';
import { inflateRawSync } from 'node:zlib';

// Pembaca zip minimal (local file header) untuk memeriksa isi .docx di test.
function isiZip(buffer) {
  const berkas = {};
  let i = 0;
  while (i + 30 <= buffer.length && buffer.readUInt32LE(i) === 0x04034b50) {
    const metode = buffer.readUInt16LE(i + 8);
    const ukuranPadat = buffer.readUInt32LE(i + 18);
    const panjangNama = buffer.readUInt16LE(i + 26);
    const panjangExtra = buffer.readUInt16LE(i + 28);
    const nama = buffer.toString('utf8', i + 30, i + 30 + panjangNama);
    const awal = i + 30 + panjangNama + panjangExtra;
    const padat = buffer.subarray(awal, awal + ukuranPadat);
    berkas[nama] = metode === 8 ? inflateRawSync(padat) : Buffer.from(padat);
    i = awal + ukuranPadat;
  }
  return berkas;
}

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

test('parseNamaFileCp: format nama file CP asli KCIC (bulan_tanggal & Mandarin)', () => {
  // Dua nama file contoh asli dari pengguna, 22 Des 2026. modifiedTime sengaja
  // bulan lain: tanggal & nomor CP harus tetap terbaca dari nama file, bukan
  // jatuh ke modifiedTime (yang membuat file hilang dari laporan bulannya).
  const a = parseNamaFileCp({
    name: '12_20_KCIC_______CP_NO.354-26.pdf',
    modifiedTime: '2026-11-30T17:00:00Z',
  });
  assert.equal(a.noCp, 'CP NO. 354-26');
  assert.equal(a.sumberTanggal, 'nama file');
  assert.equal(a.tanggal.getFullYear(), 2026);
  assert.equal(a.tanggal.getMonth(), 11);
  assert.equal(a.tanggal.getDate(), 20);

  const b = parseNamaFileCp({
    name: '12\u670815\u65e5KCIC\u65bd\u5de5\u7ef4\u4fee\u8ba1\u5212(CP NO.349-26).pdf',
    modifiedTime: '2027-01-05T02:00:00Z',
  });
  assert.equal(b.noCp, 'CP NO. 349-26');
  assert.equal(b.sumberTanggal, 'nama file');
  assert.equal(b.tanggal.getFullYear(), 2026);
  assert.equal(b.tanggal.getMonth(), 11);
  assert.equal(b.tanggal.getDate(), 15);

  const { daftar, peringatan } = pilihCpBulan([
    { id: '1', name: '12_20_KCIC_______CP_NO.354-26.pdf', mimeType: 'application/pdf', modifiedTime: '2026-11-30T17:00:00Z' },
    { id: '2', name: '12\u670815\u65e5KCIC\u65bd\u5de5\u7ef4\u4fee\u8ba1\u5212(CP NO.349-26).pdf', mimeType: 'application/pdf', modifiedTime: '2027-01-05T02:00:00Z' },
  ], { bulanIdx: 11, tahun: 2026 });
  assert.equal(daftar.length, 2);
  assert.equal(peringatan.length, 0);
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

test('buatDocxLaporan memuat blok tanda tangan template November 2026', async () => {
  const blob = await buatDocxLaporan({
    bulanIdx: 10,
    tahun: 2026,
    kondisiUmum: 'Normal.',
    progress: ringkasProgress([item('1M', 'Finish')]),
    gangguan: [],
    cp: [],
    luarRencana: [],
    personel: [],
    kendala: [],
    rencanaBulanDepan: [],
  });
  const berkas = isiZip(Buffer.from(await blob.arrayBuffer()));
  const media = Object.keys(berkas).filter((n) => n.startsWith('word/media/'));
  assert.equal(media.length, 1);
  // Gambar tanda tangan hasil ekstrak template: JPEG 5209 byte.
  assert.equal(berkas[media[0]].length, 5209);
  assert.equal(berkas[media[0]][0], 0xff);
  assert.equal(berkas[media[0]][1], 0xd8);
  const xml = berkas['word/document.xml'].toString('utf8');
  for (const teks of [
    'PT. KCIC', 'Dep. Fixed Asset', 'Dandy Puji Setiawan',
    'Foreman Communication Comprehensive Maintenance Halim',
    '30 November 2026', // tanggal akhir bulan laporan
  ]) {
    assert.ok(xml.includes(teks), `teks tanda tangan hilang: ${teks}`);
  }
});

// Item teks meniru keluaran pdfjs dari PDF CP asli 12_20_KCIC CP NO.354-26
// (A3 lanskap 1191x842, halaman 4): sub-baris Mandarin lalu Indonesia,
// baris Dandy Puji No.9. Koordinat disederhanakan dari ekstraksi sungguhan.
const itemPdf = (str, x, y) => ({ str, x, y, page: 4, lebar: 1191 });
const FIXTURE_CP = [
  // sub-baris Mandarin No.9 (harus dilewati)
  itemPdf('卡拉旺站至帕达拉朗站间上、下行线，KCIC 通信部在', 303, 356),
  itemPdf('KCIC 通信部', 848, 356),
  itemPdf('Dandy Puji', 851, 372),
  itemPdf('人员数量：10', 1017, 388),
  // sub-baris Indonesia No.9
  itemPdf('Petak jalan antara Stasiun Karawang s.d Stasiun', 303, 404),
  itemPdf('Stasiun', 96, 412),
  itemPdf('KCIC Biro', 854, 412),
  itemPdf('9', 23, 419),
  itemPdf('Padalarang jalur atas dan jalur bawah, KCIC Biro', 303, 419),
  itemPdf('Pintu Akses:', 1017, 419),
  itemPdf('Karawang', 93, 427),
  itemPdf('Telecommunication melaksanakan pekerjaan', 303, 435),
  itemPdf('20/12', 45, 435),
  itemPdf('17#-46#', 1032, 435),
  itemPdf('s.d.', 105, 443),
  itemPdf('pemeriksaan dan pemeliharaan peralatan', 303, 451),
  itemPdf('/2026', 45, 451),
  itemPdf('Stasiun', 96, 458),
  itemPdf('Dandy Puji', 851, 458),
  itemPdf('telecommunication di area km 42+386 s.d. 49+000, km', 303, 466),
  itemPdf('Personel: 10', 1017, 466),
  itemPdf('Padalarang', 87, 474),
  itemPdf('51+625 s.d. km 108+918.', 303, 482),
];

test('parseBarisCpDariItemPdf: baris Dandy Puji jadi detail sesuai template', () => {
  const { daftar, peringatan } = parseBarisCpDariItemPdf(FIXTURE_CP);
  assert.equal(peringatan.length, 0);
  assert.equal(daftar.length, 1);
  assert.equal(daftar[0].noUrut, 9);
  assert.equal(daftar[0].jumlahPersonel, 10);
  assert.equal(daftar[0].tanggal.getDate(), 20);
  assert.equal(daftar[0].tanggal.getMonth(), 11);
  assert.equal(daftar[0].detail,
    '10 orang dikerahkan untuk melaksanakan pekerjaan ke-3 kereta cepat ' +
    'Jakarta-Bandung (Rencana Konstruksi No.9): pemeriksaan dan pemeliharaan ' +
    'peralatan telecommunication di Stasiun Karawang s.d. Stasiun Padalarang ' +
    '(km 42+386 s.d. 49+000, km 51+625 s.d. km 108+918)');
});

test('parseBarisCpDariItemPdf: tag periode jadi "Perawatan 1M, 3M, 6M"', () => {
  const items = FIXTURE_CP.map((it) => it.str.startsWith('pemeriksaan')
    ? { ...it, str: 'Perawatan 1M, 3M, 6M peralatan telecommunication' } : it);
  const { daftar } = parseBarisCpDariItemPdf(items);
  assert.match(daftar[0].detail, /: Perawatan 1M, 3M, 6M di Stasiun Karawang/);
});

test('parseBarisCpDariItemPdf: baris Indonesia tinggi (CP 349/350) tetap terbaca', () => {
  // Regresi 23 Des 2026: di CP 349-26/350-26 nama Indonesia 70pt di bawah
  // angka No dan "Personel:" 78pt di bawahnya, sehingga jendela tetap +75pt
  // lama memotongnya. Fixture: sub-baris Indonesia digeser +35pt, ditambah
  // angka No baris sebelumnya + Personel-nya (nama Mandarin tidak boleh
  // menempel ke baris itu) dan awal sub-baris Mandarin berikutnya.
  const items = [
    itemPdf('8', 23, 270),
    itemPdf('Personel: 10', 1017, 325),
    ...FIXTURE_CP.map((it) => (it.y >= 404 && it.str !== '9' ? { ...it, y: it.y + 35 } : it)),
    itemPdf('KCIC 工务和房建部', 889, 560),
    itemPdf('15', 20, 640),
  ];
  const { daftar, peringatan } = parseBarisCpDariItemPdf(items);
  assert.equal(peringatan.length, 0);
  assert.equal(daftar.length, 1);
  assert.equal(daftar[0].noUrut, 9);
  assert.equal(daftar[0].jumlahPersonel, 10);
  assert.match(daftar[0].detail, /Rencana Konstruksi No\.9/);
});

test('parseBarisCpDariItemPdf: nama tidak ada -> daftar kosong', () => {
  const { daftar } = parseBarisCpDariItemPdf(
    FIXTURE_CP.filter((it) => !it.str.includes('Dandy')));
  assert.equal(daftar.length, 0);
});

// Shift BIPO Desember 2026: tanggal 20 ada M, PM, P, S, L, C.
const SHIFT_ROWS = (() => {
  const header = ['No', 'Nama', 'NIP', 'Kontak',
    ...Array.from({ length: 31 }, (_, i) => `${String(i + 1).padStart(2, '0')}/12`)];
  const orang = (nama, kode20) => {
    const r = ['', nama, '', ''];
    for (let d = 1; d <= 31; d++) r.push(d === 20 ? kode20 : '');
    return r;
  };
  return [header,
    orang('Andi', 'M'), orang('Budi', 'PM'), orang('Citra', 'M'),
    orang('Dedi', 'P'), orang('Eka', 'S'), orang('Fajar', 'L'), orang('Gita', 'C'),
    ['', '', '', '']];
})();

const JADWAL_20_DES = [
  item('1M, 3M', 'Finish', { tanggal: 'Minggu,20 Desember 2026', lokasi: 'K6' }),
  item('6M', 'Finish', { tanggal: 'Minggu,20 Desember 2026', lokasi: 'K10' }),
  item('1M, 3M, 6M', 'Finish', { tanggal: 'Minggu,20 Desember 2026', lokasi: 'K6' }), // duplikat lokasi
  item('1Y', 'Finish', { tanggal: 'Senin,21 Desember 2026', lokasi: 'K75+500' }), // tanggal lain
];

test('hitungShiftMalam: hanya M dan PM pada tanggal CP yang dihitung', () => {
  const r = hitungShiftMalam(SHIFT_ROWS, new Date(2026, 11, 20));
  assert.equal(r.error, null);
  assert.equal(r.jumlah, 3);
  assert.deepEqual(r.nama, ['Andi', 'Budi', 'Citra']);

  const takAda = hitungShiftMalam(SHIFT_ROWS, new Date(2026, 10, 20)); // bulan lain
  assert.equal(takAda.jumlah, null);
  assert.ok(takAda.error);

  const kosong = hitungShiftMalam(SHIFT_ROWS, new Date(2026, 11, 21)); // tak ada M/PM
  assert.equal(kosong.jumlah, null);
  assert.match(kosong.error, /shift malam/);

  assert.equal(hitungShiftMalam(null, new Date(2026, 11, 20)).jumlah, null);
  assert.equal(hitungShiftMalam(SHIFT_ROWS, null).jumlah, null);
});

test('lokasiJadwalPadaTanggal: lokasi unik + gabungan tag terurut', () => {
  const r = lokasiJadwalPadaTanggal(JADWAL_20_DES, new Date(2026, 11, 20));
  assert.deepEqual(r.lokasi, ['K6', 'K10']);
  assert.equal(r.teks, 'K6 dan K10');
  assert.deepEqual(r.tags, ['1M', '3M', '6M']);
  assert.equal(r.jumlahBaris, 3);

  const kosong = lokasiJadwalPadaTanggal(JADWAL_20_DES, new Date(2026, 11, 25));
  assert.equal(kosong.teks, '');
  assert.deepEqual(kosong.tags, []);

  assert.equal(gabungLokasi(['K75+500']), 'K75+500');
  assert.equal(gabungLokasi(['K6', 'K10', 'K14']), 'K6, K10 dan K14');
  assert.equal(gabungLokasi([]), '');
});

test('susunDetailCp: X shift malam, Q lokasi jadwal, Z Perawatan dari tag', () => {
  const { daftar } = parseBarisCpDariItemPdf(FIXTURE_CP); // No.9, 20/12/2026, PDF: 10 orang
  const r = susunDetailCp(daftar[0], { shiftRows: SHIFT_ROWS, jadwalItems: JADWAL_20_DES });
  assert.equal(r.peringatan.length, 0);
  assert.equal(r.detail,
    '3 orang dikerahkan untuk melaksanakan pekerjaan ke-3 kereta cepat ' +
    'Jakarta-Bandung (Rencana Konstruksi No.9): Perawatan 1M, 3M, 6M di K6 dan K10');
});

test('susunDetailCp: tanpa tag jadwal, Z tetap pekerjaan dari PDF', () => {
  const { daftar } = parseBarisCpDariItemPdf(FIXTURE_CP);
  const jadwalTanpaTag = [
    item('', 'Finish', { tanggal: 'Minggu,20 Desember 2026', lokasi: 'K75+500', detail: 'Perbaikan kabel' }),
  ];
  const r = susunDetailCp(daftar[0], { shiftRows: SHIFT_ROWS, jadwalItems: jadwalTanpaTag });
  assert.equal(r.detail,
    '3 orang dikerahkan untuk melaksanakan pekerjaan ke-3 kereta cepat ' +
    'Jakarta-Bandung (Rencana Konstruksi No.9): pemeriksaan dan pemeliharaan ' +
    'peralatan telecommunication di K75+500');
});

test('susunDetailCp: tanpa baris jadwal tanggal CP, pakai tanggal keberangkatan sebelumnya', () => {
  // Window time mulai 00:00 tanggal CP; shift malam berangkat malam
  // sebelumnya, jadi lokasi/tag + hitungan shift malam dari 19/12.
  const { daftar } = parseBarisCpDariItemPdf(FIXTURE_CP); // CP 20/12/2026
  const jadwal19 = [
    item('1M, 3M, 6M', 'Finish', { tanggal: 'Sabtu,19 Desember 2026', lokasi: 'K75+500' }),
  ];
  const shift19 = SHIFT_ROWS.map((r, i) => {
    if (i === 0 || !r[1]) return r;
    const salin = [...r];
    salin[3 + 19] = i <= 2 ? 'M' : ''; // 2 orang shift malam 19/12
    salin[3 + 20] = '';
    return salin;
  });
  const r = susunDetailCp(daftar[0], { shiftRows: shift19, jadwalItems: jadwal19 });
  assert.equal(r.detail,
    '2 orang dikerahkan untuk melaksanakan pekerjaan ke-3 kereta cepat ' +
    'Jakarta-Bandung (Rencana Konstruksi No.9): Perawatan 1M, 3M, 6M di K75+500');
  assert.equal(r.tanggalSumber.getDate(), 19);
  assert.equal(r.peringatan.length, 1);
  assert.match(r.peringatan[0], /tanggal keberangkatan 19\/12\/2026/);
});

test('susunDetailCp: BIPO/jadwal tidak ada -> cadangan PDF + peringatan', () => {
  const { daftar } = parseBarisCpDariItemPdf(FIXTURE_CP);
  const r = susunDetailCp(daftar[0], { shiftRows: null, jadwalItems: [] });
  assert.equal(r.detail, daftar[0].detail); // persis detail PDF lama
  assert.equal(r.jumlahPersonel, 10);
  assert.equal(r.peringatan.length, 2);
  assert.match(r.peringatan[0], /diambil dari PDF \(10 orang\)/);
  assert.match(r.peringatan[1], /Lokasi CP .* diambil dari PDF/);
});

test('hitungKehadiran: layout hasil generate Jadwal Shift (nama kolom C)', () => {
  const header = ['', '', 'Nama', 'NIP', 'Contact person',
    ...Array.from({ length: 31 }, (_, i) => `${String(i + 1).padStart(2, '0')}/01`)];
  const rows = [
    header,
    ['', '', 'Satu', '111', '0811', 'P', 'M', 'C', 'L', ...Array(27).fill('')],
    ['', '', 'Shift Malam', '', '', 1, 1, 0, 0],
  ];
  const { daftar, error } = hitungKehadiran(rows, { bulanIdx: 0, tahun: 2027 });
  assert.equal(error, null);
  assert.deepEqual(daftar, [{ nama: 'Satu', upt: 'Halim', hadir: 2, cuti: 1, sakit: 0 }]);
});
