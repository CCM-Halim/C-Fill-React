// kpiNilaiSiapIsi.js — nilai akhir per orang siap diketik ke aplikasi KPI
// perusahaan (Lampiran Rencana Kerja Semesteran, Tugas Pendukung).
//
// Kategori mengikuti Lampiran template, urutan teknisi mengikuti aplikasi
// KPI perusahaan:
//   Teknisi: Corrective Maintenance, Emergency Drill, Perawatan Mandiri,
//            Pekerjaan Administrasi, Pekerjaan Tambahan.
//   Foreman/Deputy (Lampiran KPI F/DF): Emergency Drill, Perawatan Mandiri,
//            Pekerjaan Administrasi, Pengawasan keselamatan pekerjaan.
//
// Nilai dirakit dari perhitungan yang sama dengan Lampiran, tanpa membaca
// rumus xlsx:
//   - Manual form: drill & admin F/DF, corrective & tambahan teknisi,
//     perawatan F/DF per slot (termasuk hasil Drive yang diterapkan).
//   - Emergency Drill teknisi = jumlah baris PIC drill (B7:B8) yang memuat
//     nama panggilan — meniru COUNTIF("*panggilan*") template.
//   - Bila data Drive diterapkan (isian.drive): Perawatan Mandiri teknisi =
//     total slot perawatan Drive, Pekerjaan Administrasi teknisi =
//     (total slot PIC Drive x 2) + Perawatan Mandiri, Pengawasan F/DF =
//     total hari kerja Drive. Persis rumus Lampiran.
//   - Bila Drive belum diterapkan: Perawatan Mandiri/Administrasi teknisi
//     dan Pengawasan F/DF memakai hasil cache Lampiran di file template.
//
// Aplikasi KPI perusahaan: teknisi diisi angka mentah seperti Lampiran.
// Foreman diisi nilai MENTAH bersatuan + target (contoh Planning KPI
// Foreman, periode 12 bulan): Perbaikan Peralatan 0 Event, Emergency
// Drill 0 Event, Perawatan mandiri 276 Item, Pekerjaan Administrasi
// 10 Report, Pengawasan Keselamatan 118 Hari. Target PM 276 dipakai
// sebagai bawaan semester MAUPUN tahunan (contoh 12 bulan targetnya
// tetap 276, bukan 552); semua target bisa diubah di form.
// Deputy diisi PERSEN (contoh Planning KPI Deputy: CM target 0,
// ED/PM/Admin 100, Pengawasan 105):
//   persen = nilai mentah / penyebut terjadwal x 100, penyebut 0 -> 0%.
// Penyebut Deputy bisa diubah di form; bawaannya:
//   Corrective Maintenance 0 (target contoh DF 0, mentah manual di form)
//   Emergency Drill        2 (drill terjadwal per periode, dari template)
//   Perawatan Mandiri      46 site x jumlah bulan periode
//   Pekerjaan Administrasi 10 (laporan terjadwal, dari template)
//   Pengawasan             hari dinas terjadwal Shift BIPO periode itu
//                          (tanggal berkode selain L/libur, termasuk
//                          cuti/sakit); 0 bila Drive belum diterapkan.
import { totalSlot } from './kpiDrive.js';

const angka = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** COUNTIF("*panggilan*") atas dua baris PIC drill. */
export function hitungDrillTeknisi(drillPic, panggilan) {
  const p = String(panggilan ?? '').trim().toLowerCase();
  if (!p) return 0;
  return (drillPic || []).filter((teks) =>
    String(teks ?? '').toLowerCase().includes(p)).length;
}

export function persenKpi(mentah, penyebut) {
  const d = angka(penyebut);
  if (!d) return 0;
  return Math.round((angka(mentah) / d) * 10000) / 100;
}

/** Penyebut bawaan F/DF; jumlahBulan = bulan dalam periode terpilih. */
export function penyebutBawaanPimpinan(isian, peran, jumlahBulan = 6) {
  if (peran === 'foreman') {
    // Target contoh Planning KPI Foreman; PM 276 untuk semester dan
    // tahunan (dapat diubah di form).
    return {
      'Perbaikan Peralatan': 0,
      'Emergency Drill': 0,
      'Perawatan mandiri': 276,
      'Pekerjaan Administrasi': 10,
      'Pengawasan Keselamatan': 118,
    };
  }
  return {
    'Corrective Maintenance': 0,
    'Emergency Drill': 2,
    'Perawatan Mandiri': 46 * (jumlahBulan || 6),
    'Pekerjaan Administrasi': 10,
    'Pengawasan keselamatan pekerjaan': isian?.drive
      ? totalSlot(isian.drive.hariTerjadwal?.[peran]) : 0,
  };
}

const SATUAN_FOREMAN = {
  'Perbaikan Peralatan': 'Event',
  'Emergency Drill': 'Event',
  'Perawatan mandiri': 'Item',
  'Pekerjaan Administrasi': 'Report',
  'Pengawasan Keselamatan': 'Hari',
};

function nilaiPimpinan(isian, peran, label, penyebut, jumlahBulan) {
  const p = isian[peran] || {};
  const drive = isian.drive;
  const pengawasan = drive
    ? totalSlot(drive.hariKerja?.[peran]) : angka(p.pengawasan);
  const mentah = peran === 'foreman'
    ? [
      ['Perbaikan Peralatan', angka(p.corrective)],
      ['Emergency Drill', angka(p.drill)],
      ['Perawatan mandiri', totalSlot(p.perawatan)],
      ['Pekerjaan Administrasi', angka(p.admin)],
      ['Pengawasan Keselamatan', pengawasan],
    ]
    : [
      ['Corrective Maintenance', angka(p.corrective)],
      ['Emergency Drill', angka(p.drill)],
      ['Perawatan Mandiri', totalSlot(p.perawatan)],
      ['Pekerjaan Administrasi', angka(p.admin)],
      ['Pengawasan keselamatan pekerjaan', pengawasan],
    ];
  const bawaan = penyebutBawaanPimpinan(isian, peran, jumlahBulan);
  return {
    nama: p.nama || label,
    peran: label,
    // Foreman: nilai mentah bersatuan/target yang utama. Deputy: persen.
    persen: peran !== 'foreman',
    kategori: mentah.map(([nama, nilai]) => {
      const d = penyebut?.[peran]?.[nama] ?? bawaan[nama] ?? 0;
      const kat = {
        nama, nilai, penyebut: angka(d), persen: persenKpi(nilai, d),
      };
      if (peran === 'foreman') {
        kat.satuan = SATUAN_FOREMAN[nama];
        kat.target = angka(d);
      }
      return kat;
    }),
  };
}

function nilaiTeknisi(isian, t, i) {
  const drive = isian.drive;
  const perawatan = drive
    ? totalSlot(drive.teknisiPerawatan?.[i])
    : angka(t.lampiran?.perawatan);
  const admin = drive
    ? totalSlot(drive.teknisiPic?.[i]) * 2 + perawatan
    : angka(t.lampiran?.admin);
  return {
    nama: t.nama || `Teknisi ${i + 1}`,
    peran: 'Teknisi',
    kategori: [
      { nama: 'Corrective Maintenance', nilai: angka(t.corrective) },
      { nama: 'Emergency Drill', nilai: hitungDrillTeknisi(isian.drillPic, t.panggilan) },
      { nama: 'Perawatan Mandiri', nilai: perawatan },
      { nama: 'Pekerjaan Administrasi', nilai: admin },
      { nama: 'Pekerjaan Tambahan', nilai: angka(t.tambahan) },
    ],
  };
}

/** [{nama, peran, kategori:[{nama, nilai}]}] foreman, deputy, lalu teknisi. */
export function susunNilaiSiapIsi(isian, { penyebut = {}, jumlahBulan = 6 } = {}) {
  if (!isian) return [];
  return [
    nilaiPimpinan(isian, 'foreman', 'Foreman', penyebut, jumlahBulan),
    nilaiPimpinan(isian, 'deputy', 'Deputy Foreman', penyebut, jumlahBulan),
    ...(isian.teknisi || []).map((t, i) => nilaiTeknisi(isian, t, i)),
  ];
}

/** Teks polos satu orang untuk ditempel sambil mengisi aplikasi KPI. */
export function teksNilaiPerOrang(orang, judulPeriode = '') {
  const baris = [
    `${orang.nama} (${orang.peran})${judulPeriode ? ` — ${judulPeriode}` : ''}`,
    ...orang.kategori.map((k) => {
      if (k.satuan) {
        return `${k.nama}: ${k.nilai} ${k.satuan} (target ${k.target} ${k.satuan})`;
      }
      return orang.persen
        ? `${k.nama}: ${k.persen}% (${k.nilai}/${k.penyebut})`
        : `${k.nama}: ${k.nilai}`;
    }),
  ];
  return baris.join('\n');
}

const SEMUA_KATEGORI = [
  'Perbaikan Peralatan', 'Corrective Maintenance', 'Emergency Drill',
  'Perawatan Mandiri', 'Perawatan mandiri', 'Pekerjaan Administrasi',
  'Pekerjaan Tambahan', 'Pengawasan keselamatan pekerjaan',
  'Pengawasan Keselamatan',
];

function barisTabel(daftar) {
  return daftar.map((o) => [
    o.nama, o.peran,
    ...SEMUA_KATEGORI.map((kat) =>
      o.kategori.find((k) => k.nama === kat)?.nilai ?? ''),
    ...SEMUA_KATEGORI.map((kat) =>
      o.kategori.find((k) => k.nama === kat)?.persen ?? ''),
  ]);
}

const KEPALA_TABEL = ['Nama', 'Peran', ...SEMUA_KATEGORI,
  ...SEMUA_KATEGORI.map((k) => `${k} (%)`)];

/** TSV semua orang: tempel langsung ke spreadsheet. */
export function tsvNilaiSiapIsi(daftar) {
  return [KEPALA_TABEL, ...barisTabel(daftar)].map((r) => r.join('\t')).join('\n');
}

const selCsv = (v) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function csvNilaiSiapIsi(daftar) {
  return [KEPALA_TABEL, ...barisTabel(daftar)]
    .map((r) => r.map(selCsv).join(',')).join('\r\n');
}
