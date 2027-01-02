/**
 * jadwalKunjunganMrExcel.js — tulis workbook Jadwal Kunjungan MR dari
 * struktur contoh September 2026 (contoh tidak diembed; header, lebar
 * kolom, rumus, dan daftar struktur sheet pendamping didefinisikan di sini).
 * Sheet Shift BIPO diambil apa adanya dari workbook acuan jadwal shift
 * bulan tujuan (isi pola bulan itu), sheet shift lain dibuang.
 */
import { BULAN_MR, LOKASI_CCTV } from './jadwalKunjunganMr.js';
import { matchTabNameFromCandidates, TAB_SHIFT_BIPO } from './tabNames.js';

const HEADER = ['No', 'Hari & Tanggal', 'Jam', 'lokasi MR - ECS3', 'Kegiatan',
  'Detail Pekerjaan', 'PIC Checksheet', 'Temuan', 'Realisasi',
  'Status Kegiatan', 'Keterangan', '1M', '3M', '6M', '1Y', ''];
const LEBAR = { A: 3.86, B: 27.71, C: 13.29, D: 81.43, E: 26.14, F: 20.43, G: 18, H: 96.43, I: 34.43, J: 16.14, K: 37.14, L: 22, M: 9.14, N: 9.14, O: 9.14, P: 9.14 };

const CCTV = LOKASI_CCTV;

const KODE = [
  ['M1', 'Monthly Maintenance'], ['QTransmisi', '3M Transmission'],
  ['QDataNetwork', '3M Data Network'], ['QLongFo', '3M Long Optical cable (Backbone 48-core spare)'],
  ['QCommLine', '3M Communication Lines'], ['QDispatchSwitch', '3M Dispatching Switch'],
  ['QVoiceRecorder', '3M Voice Recorder'], ['QVideoServer', '3M Video Server'],
  ['QVidFrontEnd', '3M Video Front-end Equipment'], ['QSoftSwitch', '3M Soft Switches'],
  ['QBTS', '3M Base Station'], ['QODFRepeater', '3M ODF Repeater'],
  ['QRTU', '3M RTU'], ['QTower', '3M Tower'],
  ['QHFSPS', '3M High Frequency Switching Power Supply'], ['QUPS', '3M UPS'],
  ['QBattery', '3M Battery'], ['QACDistribution', '3M Panel AC Distribution'],
  ['QLightningProtect', '3M Lightning Protection Facilities'],
  ['QClockSync', '3M Clock synchronization equipment'],
  ['STransmisi', '6M Transmission'], ['SDataNetwork', '6M Data Network'],
  ['SVidFrontEnd', '6M Video Front-end Equipment'], ['SSoftSwitch', '6M Soft Switches'],
  ['SRepeaterAntFeeder', '6M Repeater Antenna Feeder'], ['SMU&FSURepeater', '6M MU and FSU Repeater'],
  ['STower', '6M Tower'], ['SHFSPS', '6M High Frequency Switching Power Supply'],
  ['SUPS', '6M UPS'], ['SACDistribution', '6M Panel AC Distribution'],
  ['YRegionalFo', '1Y Regional Optical cable (Short cable)'], ['YCommLine', '1Y Communication Lines'],
  ['YDispatchSwitch', '1Y Dispatching Switch'], ['YDispatchConsole', '1Y Dispatch Console'],
  ['YVoiceRecorder', '1Y Voice Recorder'], ['YVidFrontEnd', '1Y Video Front-end Equipment'],
  ['YODFRepeater', '1Y ODF Repeater'], ['YRepeaterAntFeeder', '1Y Repeater Antenna Feeder'],
  ['YMU&FSURepeater', '1Y MU and FSU Repeater'], ['YRTU', '1Y RTU'],
  ['YTower', '1Y Tower'], ['YHFSPS', '1Y High Frequency Switching Power Supply'],
  ['YUPS', '1Y UPS'], ['YBatttery', '1Y Battery'],
  ['YACDistribution', '1Y Panel AC Distribution'],
  ['YLightningProtect', '1Y Lightning Protection Facilities'],
  ['YLeakyCable', '1Y Leaky Cable'], ['2YODFRepeater', '2Y ODF Repeater'],
  ['YClockSync', '1Y Clock synchronization equipment'],
];

const INSTRUMEN = [
  '2M Digital Data Performance Analyzer', 'Antena Feeder Cable Comprehensive Tester',
  'Baterry Internal Resistance Tester', 'Battery Comprehensive Tester',
  'Clamp Ammeter (Tang Ampere)', 'Electric Level Oscillator',
  'Ground Resistance Tester', 'GSM-R Base Station Comprehensive Tester',
  'Infrared Thermometer', 'Insulation Table (meter)', 'Kompas Azimuth',
  'Level Meter', 'Lightning Protection Unit Tester', 'Multimeter',
  'Network Cable Tester (LAN Tester)', 'Network Performance Test Analyzer (10G)',
  'Optic Power Meter (OPM)', 'Optic Power Source (OPS/OLS)',
  'Optical Cable Path Detector', 'Emergency Equipment', 'Optical FIber Splicer',
  'OTDR', 'Portable Field Strenght Tester (Spectrum Analyzer)', 'Power Meter - Dynamometer',
  'Telephone GSM-R (OPH)', 'Temperature and Humidity Meter', 'Teropong Binocular (Telescope)',
  'Theodolite Elektronik (Termasuk pengukuran Vertikalitas Tower)',
  'Video Surveillance Tester', 'VSWR Tester',
];

function gayaHeader(ws, baris, jumlahKolom, isi = 'FFD8D8D8') {
  for (let c = 1; c <= jumlahKolom; c++) {
    const cell = ws.getCell(baris, c);
    cell.font = { name: 'Calibri', size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isi }, bgColor: { argb: isi } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

/**
 * Tulis workbook hasil. baris dari susunJadwalMr(); shiftBuffer = acuan
 * jadwal shift bulan tujuan (sheet Shift BIPO-nya dibawa apa adanya),
 * boleh null (sheet Shift BIPO dibuat struktur kosong).
 * Return ArrayBuffer .xlsx.
 */
export async function tulisJadwalMr({ bulan, tahun, baris, shiftBuffer = null }) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  if (shiftBuffer) {
    await wb.xlsx.load(shiftBuffer);
    // Nama sheet acuan bisa varian wajar ("Shift BIPO Januari 2027",
    // "Shift-BIPO"): pertahankan sheet itu dan samakan namanya persis
    // "Shift BIPO" supaya Dashboard/Laporan menemukannya. Sheet lain dibuang.
    const cocok = matchTabNameFromCandidates(wb.worksheets.map((w) => w.name), TAB_SHIFT_BIPO);
    for (const ws of [...wb.worksheets]) {
      if (ws.name !== cocok.tab) wb.removeWorksheet(ws.id);
    }
    if (cocok.tab && cocok.tab !== 'Shift BIPO') wb.getWorksheet(cocok.tab).name = 'Shift BIPO';
  }

  const ws = wb.addWorksheet('Jadwal Kunjungan MR', { views: [{ state: 'frozen', xSplit: 4, ySplit: 2 }] });
  ws.orderNo = 0;
  for (const [huruf, lebar] of Object.entries(LEBAR)) ws.getColumn(huruf).width = lebar;
  ws.mergeCells('L1:O1');
  const judul = ws.getCell('L1');
  judul.value = 'Progress Harian Pekerjaan';
  judul.font = { name: 'Calibri', size: 12 };
  judul.alignment = { horizontal: 'center' };
  HEADER.forEach((h, i) => { ws.getCell(2, i + 1).value = h || null; });
  gayaHeader(ws, 2, 16);
  for (let c = 12; c <= 15; c++) ws.getCell(2, c).font = { name: 'Calibri', size: 12 };

  const barisAkhir = 2 + baris.length;
  baris.forEach((b, i) => {
    const r = 3 + i;
    const [jam, menit] = String(b.jam || '09:00').split(/[:.]/).map(Number);
    const sel = (c) => ws.getCell(r, c);
    sel(1).value = i + 1;
    sel(2).value = new Date(Date.UTC(tahun, bulan, b.hari));
    sel(2).numFmt = '[$-421]dddd","dd\\ mmmm\\ yyyy';
    sel(2).alignment = { horizontal: 'center' };
    sel(3).value = { formula: `TIME(${jam || 9},${menit || 0},0)` };
    sel(3).numFmt = 'h:mm\\ AM/PM';
    sel(3).alignment = { horizontal: 'center' };
    sel(4).value = b.lokasi;
    sel(5).value = b.kegiatan;
    sel(5).alignment = { horizontal: 'center' };
    sel(6).value = b.detail;
    sel(6).alignment = { horizontal: 'center' };
    sel(7).value = b.pic || null;
    sel(7).alignment = { horizontal: 'center' };
    sel(8).value = b.temuan || null;
    sel(8).alignment = { wrapText: true, vertical: 'top' };
    // I Realisasi, K Keterangan, P: kosong, wajib ada strukturnya.
    sel(10).value = { formula: `IF(TODAY()>$B$${r}:$B$${barisAkhir},"Finish","Not Yet")` };
    sel(10).alignment = { horizontal: 'center' };
    const rentang = i === 0 ? `$E$3` : `$E$3:E${r}`;
    ['1M', '3M', '6M', '1Y'].forEach((tag, j) => {
      const c = sel(12 + j);
      c.value = { formula: `COUNTIF(${rentang}, "*${tag}*")` };
      c.font = { name: 'Calibri', size: 12 };
      c.alignment = { horizontal: 'center' };
    });
    for (let c = 1; c <= 16; c++) {
      if (!sel(c).font?.size) sel(c).font = { name: 'Calibri', size: 11 };
    }
  });

  const laporan = wb.addWorksheet('📤 Laporan Siap Kirim');
  laporan.getColumn('A').width = 20.29;
  laporan.getColumn('B').width = 12.14;
  laporan.getColumn('C').width = 71.57;
  laporan.getColumn('D').width = 16;
  ['Waktu', 'Jenis', 'Laporan', 'Status'].forEach((h, i) => { laporan.getCell(1, i + 1).value = h; });
  gayaHeader(laporan, 1, 4);

  const cctv = wb.addWorksheet('Jadwal Perawatan CCTV', { views: [{ state: 'frozen', ySplit: 1 }] });
  cctv.getColumn('A').width = 25.14;
  cctv.getColumn('B').width = 33.71;
  cctv.getColumn('C').width = 30.71;
  cctv.getColumn('D').width = 22.86;
  cctv.getColumn('E').width = 16;
  ['Lokasi', 'Kelompok Perawatan', 'Jadwal Perawatan', 'Kode Perawatan', 'Status']
    .forEach((h, i) => { cctv.getCell(1, i + 1).value = h; });
  gayaHeader(cctv, 1, 5);
  CCTV.forEach(([lokasi, kelompok], i) => {
    cctv.getCell(i + 2, 1).value = lokasi;
    cctv.getCell(i + 2, 2).value = kelompok;
    if (kelompok.startsWith('Maret')) cctv.getCell(i + 2, 3).value = 'Menyesuaikan perawatan RPT';
  });

  const kode = wb.addWorksheet('Kode Perawatan');
  kode.getColumn('A').width = 24;
  kode.getColumn('B').width = 49.57;
  kode.getColumn('C').width = 66.29;
  ['Kode', 'Keterangan Kode', 'Detail Pekerjaan'].forEach((h, i) => { kode.getCell(2, i + 1).value = h; });
  gayaHeader(kode, 2, 3);
  KODE.forEach(([k, ket], i) => {
    kode.getCell(i + 3, 1).value = k;
    kode.getCell(i + 3, 2).value = ket;
  });

  const instrumen = wb.addWorksheet('Jadwal Perawatan Instrumen', { views: [{ state: 'frozen', ySplit: 1 }] });
  instrumen.getColumn('A').width = 4.71;
  instrumen.getColumn('B').width = 56.86;
  instrumen.getColumn('C').width = 25.57;
  instrumen.getColumn('D').width = 21.29;
  instrumen.getColumn('E').width = 16;
  ['Kolom 1', 'Peralatan Instrumen', 'Jadwal Perawatan', 'Status Perawatan', 'Catatan']
    .forEach((h, i) => { instrumen.getCell(1, i + 1).value = h; });
  gayaHeader(instrumen, 1, 5);
  INSTRUMEN.forEach((nama, i) => {
    instrumen.getCell(i + 2, 1).value = i + 1;
    instrumen.getCell(i + 2, 2).value = nama;
    instrumen.getCell(i + 2, 4).value = { formula: `IF(TODAY()>C${i + 2},"Finish","Not Yet")` };
  });

  if (!wb.getWorksheet('Shift BIPO')) {
    // Struktur kosong tetap bernama persis "Shift BIPO" dengan header
    // tanggal bulan tujuan (layout contoh September: B Nama, C NIP,
    // D Contact person, tanggal mulai E) supaya tab-nya dikenali dan
    // tinggal diisi pola shiftnya.
    const bipo = wb.addWorksheet('Shift BIPO');
    bipo.getCell(5, 2).value = 'Nama';
    bipo.getCell(5, 3).value = 'NIP';
    bipo.getCell(5, 4).value = 'Contact person';
    const jumlahHari = new Date(Date.UTC(tahun, bulan + 1, 0)).getUTCDate();
    for (let d = 1; d <= jumlahHari; d++) {
      const sel = bipo.getCell(5, 4 + d);
      sel.value = new Date(Date.UTC(tahun, bulan, d));
      sel.numFmt = 'dd"/"mm';
    }
  } else {
    wb.getWorksheet('Shift BIPO').orderNo = 99;
  }

  wb.properties.title = `Jadwal Kunjungan MR ${BULAN_MR[bulan]} ${tahun}`;
  return wb.xlsx.writeBuffer();
}
