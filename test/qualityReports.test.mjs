import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isianAwal, tahunSumber, pilihBarisTarget, namaFileQuality, namaSheetEcd,
  kmMeter, tanggalLaporan, kunciTanggal, kualifikasiBawaan, bacaKunjungan, cariTanggal, barisTarget,
  kenaliWorkbookQuality, pilihSumberQuality,
} from '../src/lib/qualityReports.js';

// Baris jadwal (range B3:O120): idx 0 B tanggal, 1 C jam, 2 D lokasi, 3 E tag, 8 J status
const j = (tgl, jam, lokasi, tag, status = 'Finish') => [tgl, jam, lokasi, tag, '', '', '', '', status];
const hari = (y, m, d) => new Date(y, m - 1, d);
const k = (d) => kunciTanggal(d);

const JADWAL = [
  j('Jumat,03 Juli 2026', '9:00 AM', 'K6 + 352 Base Station', '1M, 3M'),
  j('Sabtu,04 Juli 2026', '10:00 PM', 'K0 + 316 Halim station signal tower communication room', '1M, 3M, 6M'),
  j('Sabtu,04 Juli 2026', '10:00 PM', 'K0 + 215 Halim 20KV distribution station', '1M, 3M, 6M'),
  j('Sabtu,18 Juli 2026', '10:00 PM', 'K12 + 075 Halim traction substation', '1M, 3M, 6M'),
  j('Jumat,17 Juli 2026', '10:00 PM', 'K2 + 075 (entering Tunnel 1)', '1M, 3M, 6M'),
  j('Jumat,17 Juli 2026', '10:00 PM', 'K3 + 075 (inside Tunnel 1)', '1M, 3M, 6M'),
  j('Rabu,22 Juli 2026', '10:00 PM', 'Lihat sheet Jadwal Perawatan CCTV (Emergency Stairs K7)', '3M'),
  j('Jumat,24 Juli 2026', '10:00 PM', 'Lihat sheet Jadwal Perawatan CCTV (Halim Station-4)', '3M'),
  j('Rabu,26 Agustus 2026', '10:00 PM', 'CCTV Emergency Stairs K32, K34', '3M'),
  j('Kamis,24 September 2026', '10:00 PM', 'CCTV Emergency Stairs K32, K34', '3M'),
  j('Selasa,07 Juli 2026', '9:00 AM', 'K6 + 352 Base Station', '1M'),          // hanya 1M: bukan dasar laporan
  j('Selasa,07 Juli 2026', '9:00 AM', 'Pendampingan vendor', ''),               // tanpa tag
];
const kun = bacaKunjungan(JADWAL);

test('kmMeter: berbagai penulisan nomor KM', () => {
  assert.equal(kmMeter('K34 + 575 Base Station'), 34575);
  assert.equal(kmMeter('Kecamatan K32+475 1'), 32475);
  assert.equal(kmMeter('哈利姆牵引变电所DK11+650'), 11650);
  assert.equal(kmMeter('Kereta Cepat K007+741 Halim'), 7741);
  assert.equal(kmMeter('Ruang Komunikasi Gedung Sinyal Halim'), null);
});

test('tanggalLaporan: shift malam (22:00 ke atas) dicatat hari berikutnya', () => {
  assert.equal(k(tanggalLaporan(hari(2026, 7, 4), '10:00 PM')), '2026-07-05');
  assert.equal(k(tanggalLaporan(hari(2026, 7, 4), '22:00')), '2026-07-05');
  assert.equal(k(tanggalLaporan(hari(2026, 7, 31), '10:00 PM')), '2026-08-01');
  assert.equal(k(tanggalLaporan(hari(2026, 7, 3), '9:00 AM')), '2026-07-03');
  assert.equal(k(tanggalLaporan(hari(2026, 7, 3), '')), '2026-07-03'); // jam tak terbaca: tidak digeser
});

test('kualifikasiBawaan: ada Not Good -> Not Qualified', () => {
  assert.equal(kualifikasiBawaan(['Good', 'Good', 'Good', 'Good', 'Good']), 'Qualified');
  assert.equal(kualifikasiBawaan(['Good', 'Not Good', 'Good', 'Good', 'Good']), 'Not Qualified');
  assert.equal(kualifikasiBawaan(['good', 'not good']), 'Not Qualified');
  assert.equal(kualifikasiBawaan([]), 'Qualified');
});

test('bacaKunjungan: hanya kunjungan bertag 3M; baris CCTV dibaca KM-nya', () => {
  assert.equal(kun.length, 10);                       // 1M saja dan tanpa tag dibuang
  const stairs = kun.find((v) => /Emergency Stairs K7/.test(v.lokasi));
  assert.equal(stairs.cctv, true);
  assert.deepEqual(stairs.meterCctv, [7000]);
  assert.deepEqual(kun.find((v) => /K32, K34/.test(v.lokasi)).meterCctv, [32000, 34000]);
  assert.equal(kun.find((v) => /K6 \+ 352/.test(v.lokasi)).meter, 6352);
});

test('cariTanggal: KM sama, termasuk +1 hari untuk shift malam', () => {
  const a = cariTanggal('Stasiun Pangkalan K6+352 (HA-KA01)', kun);
  assert.equal(k(a.tanggal), '2026-07-03');
  assert.equal(a.sumber, 'KM sama');
  assert.equal(a.perkiraan, false);
  assert.equal(k(cariTanggal('Menara Sinyal Halim K0+316', kun).tanggal), '2026-07-05');
});

test('cariTanggal: titik tanpa kunjungan sendiri dipasangkan ke KM terdekat (ditandai perkiraan)', () => {
  const r = cariTanggal('Stasiun Relai K6+900', kun);
  assert.equal(r.sumber, 'KM terdekat');
  assert.equal(r.perkiraan, true);
  assert.equal(k(r.tanggal), '2026-07-03');
});

test('cariTanggal: nama area tanpa KM mengikuti aturan area', () => {
  assert.equal(k(cariTanggal('Gardu Traksi Halim', kun).tanggal), '2026-07-19');            // K12+075, malam +1
  assert.equal(k(cariTanggal('Stasiun distribusi Halim 20KV', kun).tanggal), '2026-07-05'); // K0+215
  assert.equal(k(cariTanggal('Ruang Komunikasi Gedung Sinyal Halim', kun).tanggal), '2026-07-05'); // K0+316
  assert.equal(cariTanggal('Gudang yang tidak dikenal', kun).tanggal, null);
});

test('cariTanggal: terowongan dan kamera CCTV', () => {
  assert.equal(k(cariTanggal('Terowongan No. 1', kun).tanggal), '2026-07-18');
  // kamera tangga darurat K7 -> baris Jadwal Perawatan CCTV (22 Juli malam -> 23 Juli)
  const cam = cariTanggal('Kereta Cepat Jakarta-Bandung K007+741 Halim - Karawang 01 Bridge Rescue Channel 1#', kun, '54. CCTV Camera');
  assert.equal(k(cam.tanggal), '2026-07-23');
  assert.equal(cam.sumber, 'CCTV KM terdekat');
  // kamera di ruang komunikasi stasiun -> mengikuti kunjungan stasiun (K0+316), bukan jadwal CCTV
  const ruang = cariTanggal('Ruang Komunikasi Menara Sinyal Halim K000+316 Kereta Cepat Jakarta-Bandung', kun, '54. CCTV Camera');
  assert.equal(k(ruang.tanggal), '2026-07-05');
  // kamera stasiun Halim
  assert.equal(k(cariTanggal('K000+516 Tenggorokan Menara Sinyal Halim [Zoom Luar Ruangan]-1', kun, '56. Video Pole').tanggal), '2026-07-25');
});

test('cariTanggal: lebih dari satu kunjungan 3M di kuartal -> dipakai yang terakhir', () => {
  const cam = cariTanggal('Kereta Cepat Jakarta-Bandung K034+898 Halim - Karawang 09 Bridge', kun, '54. CCTV Camera');
  assert.equal(k(cam.tanggal), '2026-09-25'); // 26 Agu dan 24 Sep (malam) -> 25 Sep
});

test('barisTarget: hanya baris bertanggal Juli-September tahun sebelumnya', () => {
  const baris = [
    { sheet: '1', row: 11, tanggal: hari(2026, 7, 1) },
    { sheet: '1', row: 12, tanggal: hari(2026, 9, 30) },
    { sheet: '1', row: 13, tanggal: hari(2025, 10, 17) },   // Oktober: dibiarkan
    { sheet: '1', row: 14, tanggal: null },                  // kosong: tidak diproses
    { sheet: '1', row: 15, tanggal: hari(2026, 10, 1) },
  ];
  assert.deepEqual(barisTarget(baris, 2027).map((b) => b.row), [11, 12]);
  assert.deepEqual(barisTarget(baris, 2026).map((b) => b.row), []);
});

test('namaFileQuality / namaSheetEcd mengikuti tahun', () => {
  assert.equal(namaSheetEcd(2027), 'ECD 1 (2027)');
  assert.equal(namaFileQuality(2027), 'HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-2027.xlsx');
});

test('tahunSumber & pilihBarisTarget: hanya Juli-September tahun sumber, Oktober dilewati', () => {
  const b = (tgl) => ({ tanggal: tgl ? new Date(tgl + 'T00:00:00Z') : null });
  const baris = [b('2026-07-05'), b('2026-08-06'), b('2026-09-30'), b('2025-10-17'), b('2025-10-17'), b('2025-10-17'), b(null)];
  assert.equal(tahunSumber(baris), 2026);
  assert.equal(pilihBarisTarget(baris, 2026).length, 3); // Oktober 2025 dan baris kosong tidak ikut
});

test('isianAwal: D-H bawaan Good hanya di kolom yang berisi Good/Not Good, K mengikuti aturan', () => {
  const target = [{ sheet: '7. 10G SDH', row: 11, lokasi: 'K34+575 Base Station', dh: { D: 'Good', E: 'Not Good', F: 'Good', G: null, H: 12.5 }, k: 'Not Qualified' }];
  const kunj = [{ tanggal: new Date(2027, 7, 4), tanggalLaporan: new Date(2027, 7, 4), jam: '9:00 AM', lokasi: 'K34 + 575 Base Station', tag: ['1M', '3M'], selesai: true, cctv: false, meter: 34575, meterCctv: [] }];
  const r = isianAwal(target, kunj, 2027)['7. 10G SDH|11'];
  assert.deepEqual(r.dh, { D: 'Good', E: 'Good', F: 'Good' });   // G kosong dan H angka tidak disentuh
  assert.equal(r.k, 'Qualified');                                 // semua Good -> Qualified
  assert.equal(r.tanggal, '2027-08-04');
  assert.equal(r.perkiraan, false);
  assert.equal(r.tahunLalu.dh.E, 'Not Good');                     // bahan peringatan di form
});

test('kenaliWorkbookQuality: variasi nama file Drive diterima', () => {
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const kasus = [
    ['HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-2025.xlsx', 2025],
    ['HLM ECD-1 Annual Communication Equipment Quality Analysis Summary 2025.xlsx', 2025],
    ['Quality Analysis Summary_2025.xlsx', 2025],
    ['Quality Analysis Summary (2025).xlsx', 2025],
    ['2025 Quality Analysis Summary.xlsx', 2025],
    ['HLM_ECD-1_Quality_Analysis_Summary-2025 (1).xlsx', 2025],
    ['HLM_ECD-1_Quality_Analysis_Summary-2025 - Copy.xlsx', 2025],
    ['Quality Reports 2025.xlsx', 2025],
    ['ECD-1 Quality 2025.xlsm', 2025],
  ];
  for (const [name, tahun] of kasus) {
    assert.equal(kenaliWorkbookQuality({ name, mimeType: XLSX })?.tahun, tahun, name);
  }
  // Google Sheets hasil konversi: ekstensi hilang.
  assert.equal(kenaliWorkbookQuality({
    name: 'HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-2025',
    mimeType: 'application/vnd.google-apps.spreadsheet',
  })?.tahun, 2025);
  // Tahun hanya di nama folder tahun.
  assert.equal(kenaliWorkbookQuality({
    name: 'HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary.xlsx',
    mimeType: XLSX, tahunFolder: 2025,
  })?.tahun, 2025);
  // Bukan workbook Quality Reports / tidak bisa dibaca.
  assert.equal(kenaliWorkbookQuality({ name: 'Jadwal Kunjungan MR 2025.xlsx', mimeType: XLSX }), null);
  assert.equal(kenaliWorkbookQuality({ name: 'Quality Analysis Summary-2025.pdf', mimeType: 'application/pdf' }), null);
  assert.equal(kenaliWorkbookQuality({ name: 'Quality Analysis Summary-2025.xls', mimeType: 'application/vnd.ms-excel' }), null);
  assert.equal(kenaliWorkbookQuality({ name: '2025', mimeType: 'application/vnd.google-apps.folder' }), null);
  assert.equal(kenaliWorkbookQuality({ name: 'Quality Analysis Summary.xlsx', mimeType: XLSX }), null); // tanpa tahun di mana pun
});

test('pilihSumberQuality: tahun lampau terbaru menang, cadangan tahun sama/mendatang dengan peringatan', () => {
  const f = (id, name, extra = {}) => ({ id, name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ...extra });
  const baku = (y) => `HLM_ECD-1_Annual_Communication_Equipment_Quality_Analysis_Summary-${y}.xlsx`;

  // Normal: 2025 untuk laporan 2026, mengalahkan 2024 dan 2026.
  let r = pilihSumberQuality([f('a', baku(2024)), f('b', baku(2026)), f('c', baku(2025))], 2026);
  assert.equal(r.id, 'c');
  assert.equal(r.peringatan, null);

  // Hanya ada workbook tahun yang sama (kasus tes Desember): dipakai + peringatan, tidak berhenti.
  r = pilihSumberQuality([f('b', baku(2026))], 2026);
  assert.equal(r.id, 'b');
  assert.match(r.peringatan, /tahun 2026/);

  // Hanya ada tahun mendatang: yang terdekat dipakai + peringatan.
  r = pilihSumberQuality([f('d', baku(2028)), f('e', baku(2027))], 2026);
  assert.equal(r.id, 'e');
  assert.match(r.peringatan, /lebih baru/);

  // Setahun: nama baku mengalahkan salinan " (1)"; duplikat id diabaikan.
  r = pilihSumberQuality([
    f('x', 'HLM_ECD-1_Quality_Analysis_Summary-2025 (1).xlsx', { modifiedTime: '2026-01-02' }),
    f('y', baku(2025), { modifiedTime: '2026-01-01' }),
    f('y', baku(2025)),
  ], 2026);
  assert.equal(r.id, 'y');

  // Di subfolder tahun, nama tanpa tahun tetap ketemu.
  r = pilihSumberQuality([f('z', 'HLM_ECD-1_Quality_Analysis_Summary.xlsx', { tahunFolder: 2025 })], 2026);
  assert.equal(r.tahun, 2025);

  assert.equal(pilihSumberQuality([], 2026), null);
  assert.equal(pilihSumberQuality([f('q', 'Laporan lain 2025.xlsx')], 2026), null);
});
