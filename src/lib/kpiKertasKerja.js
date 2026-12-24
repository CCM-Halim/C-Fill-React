// kpiKertasKerja.js — peta sel isian manual KPI Kertas Kerja.
//
// Workbook KPI adalah kertas kerja yang sudah terisi data setahun (jadwal
// shift bulanan, perawatan mandiri bulanan, statistik, emergency drill).
// Rumus-rumusnya bermuara ke tiga sheet Lampiran:
//   - Lampiran KPI F          (foreman, 1 orang)
//   - Lampiran KPI DF         (deputy foreman, 1 orang)
//   - Lampiran KPI Technician (teknisi, 11 orang)
//
// Alur rumus (dianalisis dari template):
//   Lampiran F  D3 = 'Statistik Perawatan Mandiri'!I2 (total C2:H2 manual)
//               F3 = 'Total Dinasan 2026'!O3 (hari kerja Jan–Jun dari
//                    sheet jadwal bulanan 'Jan 2026'..'Juni 2026')
//               C3 Emergency Drill & E3 Pekerjaan Administrasi = manual
//   Lampiran DF sama, baris 3 / I3 / O4.
//   Lampiran Technician per teknisi (baris 2..12):
//               B = 'Emergency Drill'!B10:B20
//                   = COUNTIF($B$7:$B$8, "*<nama panggilan>*")
//               C = 'Statistik Perawatan Mandiri'!I4:I14
//                   = SUM VLOOKUP ke sheet perawatan Jan..Jun (kolom G:J
//                     Personil Pekerja dihitung COUNTIF per nama)
//               D = ('Statistik PIC Serah Terima Shif'!K*2) + C
//                   K = SUM VLOOKUP PIC Jan–Jun dari sheet jadwal bulanan
//                       (tabel J18:O29) + isian manual Juli (I) & Agustus (J)
//               E Corrective Maintenance & F Pekerjaan Tambahan = manual
//
// Karena workbook memuat data personil, template TIDAK disematkan ke repo:
// pengguna mengunggah file KPI-nya di aplikasi, aplikasi membaca nilai
// manual saat ini, pengguna mengubahnya di form, lalu file hasil unduhan
// adalah workbook yang sama dengan sel manual terisi ulang — semua rumus,
// gaya, dan sheet lain dipertahankan apa adanya (exceljs).

export const SHEET_WAJIB = [
  'Lampiran KPI F',
  'Lampiran KPI DF',
  'Lampiran KPI Technician',
  'Emergency Drill',
  'Statistik Perawatan Mandiri',
  'Statistik PIC Serah Terima Shif',
];

export const BULAN_PERAWATAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni'];
export const JUMLAH_TEKNISI = 11;

// Peta sel: satu-satunya tempat alamat sel ditulis.
export const PETA_SEL = {
  foreman: { sheet: 'Lampiran KPI F', nama: 'B3', drill: 'C3', admin: 'E3', pengawasan: 'F3', perawatanBaris: 2 },
  deputy: { sheet: 'Lampiran KPI DF', nama: 'B3', drill: 'C3', admin: 'E3', pengawasan: 'F3', perawatanBaris: 3 },
  // Teknisi baris 2..12 di Lampiran Technician; baris statistiknya 4..14
  // (Perawatan Mandiri) dan 2..12 (PIC Serah Terima).
  teknisi: { sheet: 'Lampiran KPI Technician', barisAwal: 2, corrective: 'E', tambahan: 'F' },
  perawatan: { sheet: 'Statistik Perawatan Mandiri', kolomAwal: 'C' }, // C..H = Jan..Jun
  pic: { sheet: 'Statistik PIC Serah Terima Shif', barisAwal: 2, juli: 'I', agustus: 'J' },
  // COUNTIF Emergency Drill hanya membaca B7:B8 — dua baris PIC drill.
  drill: { sheet: 'Emergency Drill', selPic: ['B7', 'B8'] },
};

const angka = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Nilai sel exceljs -> angka (sel rumus memakai hasil cache-nya). */
export function nilaiAngkaSel(cell) {
  if (!cell) return 0;
  const v = cell.value;
  if (v && typeof v === 'object') return angka(v.result);
  return angka(v);
}

export function nilaiTeksSel(cell) {
  if (!cell) return '';
  const v = cell.value;
  if (v && typeof v === 'object') return String(v.result ?? '');
  return v == null ? '' : String(v);
}

/** Daftar sheet wajib yang tidak ada di workbook. Kosong = template cocok. */
export function sheetHilang(workbook) {
  return SHEET_WAJIB.filter((nama) => !workbook.getWorksheet(nama));
}

function bacaPimpinan(workbook, peta) {
  const lampiran = workbook.getWorksheet(peta.sheet);
  const perawatan = workbook.getWorksheet(PETA_SEL.perawatan.sheet);
  return {
    nama: nilaiTeksSel(lampiran.getCell(peta.nama)),
    drill: nilaiAngkaSel(lampiran.getCell(peta.drill)),
    admin: nilaiAngkaSel(lampiran.getCell(peta.admin)),
    perawatan: BULAN_PERAWATAN.map((_, i) =>
      nilaiAngkaSel(perawatan.getCell(peta.perawatanBaris, 3 + i))),
    // Hasil cache rumus Lampiran saat file terakhir dihitung Excel —
    // cadangan nilai siap isi bila data Drive belum diterapkan.
    pengawasan: nilaiAngkaSel(lampiran.getCell(peta.pengawasan)),
  };
}

/** Baca semua isian manual saat ini dari workbook template. */
export function bacaIsianKpi(workbook) {
  const hilang = sheetHilang(workbook);
  if (hilang.length) {
    throw new Error(`Sheet tidak ditemukan: ${hilang.join(', ')}. Pastikan file-nya KPI Kertas Kerja.`);
  }
  const lampiranTeknisi = workbook.getWorksheet(PETA_SEL.teknisi.sheet);
  const pic = workbook.getWorksheet(PETA_SEL.pic.sheet);
  const drill = workbook.getWorksheet(PETA_SEL.drill.sheet);
  const statistik = workbook.getWorksheet(PETA_SEL.perawatan.sheet);
  const teknisi = Array.from({ length: JUMLAH_TEKNISI }, (_, i) => {
    const baris = PETA_SEL.teknisi.barisAwal + i;
    const barisPic = PETA_SEL.pic.barisAwal + i;
    return {
      nama: nilaiTeksSel(lampiranTeknisi.getCell(`A${baris}`)),
      // Nama panggilan kolom A Statistik Perawatan Mandiri (kunci VLOOKUP
      // template) — dipakai mencocokkan nama dari Drive.
      panggilan: nilaiTeksSel(statistik.getCell(`A${4 + i}`)),
      corrective: nilaiAngkaSel(lampiranTeknisi.getCell(`${PETA_SEL.teknisi.corrective}${baris}`)),
      tambahan: nilaiAngkaSel(lampiranTeknisi.getCell(`${PETA_SEL.teknisi.tambahan}${baris}`)),
      picJuli: nilaiAngkaSel(pic.getCell(`${PETA_SEL.pic.juli}${barisPic}`)),
      picAgustus: nilaiAngkaSel(pic.getCell(`${PETA_SEL.pic.agustus}${barisPic}`)),
      // Hasil cache rumus Lampiran Technician (B/C/D) — cadangan nilai
      // siap isi bila data Drive belum diterapkan.
      lampiran: {
        drill: nilaiAngkaSel(lampiranTeknisi.getCell(`B${baris}`)),
        perawatan: nilaiAngkaSel(lampiranTeknisi.getCell(`C${baris}`)),
        admin: nilaiAngkaSel(lampiranTeknisi.getCell(`D${baris}`)),
      },
    };
  });
  return {
    foreman: bacaPimpinan(workbook, PETA_SEL.foreman),
    deputy: bacaPimpinan(workbook, PETA_SEL.deputy),
    teknisi,
    drillPic: PETA_SEL.drill.selPic.map((sel) => nilaiTeksSel(drill.getCell(sel))),
  };
}

function tulisPimpinan(workbook, peta, isian) {
  const lampiran = workbook.getWorksheet(peta.sheet);
  const perawatan = workbook.getWorksheet(PETA_SEL.perawatan.sheet);
  lampiran.getCell(peta.drill).value = angka(isian.drill);
  lampiran.getCell(peta.admin).value = angka(isian.admin);
  (isian.perawatan || []).slice(0, 6).forEach((nilai, i) => {
    perawatan.getCell(peta.perawatanBaris, 3 + i).value = angka(nilai);
  });
}

/**
 * Tulis isian manual ke workbook. Hanya sel manual di PETA_SEL yang disentuh;
 * sel rumus Lampiran/statistik tidak diubah. fullCalcOnLoad dinyalakan agar
 * Excel menghitung ulang Lampiran saat file dibuka.
 */
export function tulisIsianKpi(workbook, isian) {
  const hilang = sheetHilang(workbook);
  if (hilang.length) {
    throw new Error(`Sheet tidak ditemukan: ${hilang.join(', ')}. Pastikan file-nya KPI Kertas Kerja.`);
  }
  tulisPimpinan(workbook, PETA_SEL.foreman, isian.foreman || {});
  tulisPimpinan(workbook, PETA_SEL.deputy, isian.deputy || {});
  const lampiranTeknisi = workbook.getWorksheet(PETA_SEL.teknisi.sheet);
  const pic = workbook.getWorksheet(PETA_SEL.pic.sheet);
  (isian.teknisi || []).slice(0, JUMLAH_TEKNISI).forEach((t, i) => {
    const baris = PETA_SEL.teknisi.barisAwal + i;
    const barisPic = PETA_SEL.pic.barisAwal + i;
    lampiranTeknisi.getCell(`${PETA_SEL.teknisi.corrective}${baris}`).value = angka(t.corrective);
    lampiranTeknisi.getCell(`${PETA_SEL.teknisi.tambahan}${baris}`).value = angka(t.tambahan);
    pic.getCell(`${PETA_SEL.pic.juli}${barisPic}`).value = angka(t.picJuli);
    pic.getCell(`${PETA_SEL.pic.agustus}${barisPic}`).value = angka(t.picAgustus);
  });
  const drill = workbook.getWorksheet(PETA_SEL.drill.sheet);
  (isian.drillPic || []).slice(0, PETA_SEL.drill.selPic.length).forEach((teks, i) => {
    drill.getCell(PETA_SEL.drill.selPic[i]).value = String(teks ?? '');
  });
  if (isian.drive) tulisHasilDrive(workbook, isian.drive);
  workbook.calculation = { ...(workbook.calculation || {}), fullCalcOnLoad: true };
  return workbook;
}

/**
 * Tulis hasil penarikan Drive ke sel statistik per slot periode (C:H).
 * Ini menggantikan rumus VLOOKUP bulanan di sel itu dengan nilai periode
 * terpilih; rumus Total (I/K/O) dan Lampiran tetap utuh dan menghitung
 * dari nilai ini. Label kolom C:H diganti label slot periode.
 * drive: { labelSlot:[6], teknisiPerawatan:[[6] x11], teknisiPic:[[6] x11],
 *          hariKerja:{foreman:[6], deputy:[6], teknisi:[[6] x11]} }
 * PIC Juli/Agustus manual (I/J) dinolkan karena sudah termasuk slot periode.
 * Hari kerja ditulis ke sheet "Total Dinasan <tahun>" bila ada:
 * baris 3 foreman, 4 deputy, 5..15 teknisi; kolom C/E/G/I/K/M = slot,
 * kolom cuti di antaranya dinolkan.
 */
export function tulisHasilDrive(workbook, drive) {
  const label = drive.labelSlot || [];
  const perawatan = workbook.getWorksheet(PETA_SEL.perawatan.sheet);
  const pic = workbook.getWorksheet(PETA_SEL.pic.sheet);
  label.slice(0, 6).forEach((teks, i) => {
    perawatan.getCell(1, 3 + i).value = teks;
    pic.getCell(1, 3 + i).value = teks;
  });
  (drive.teknisiPerawatan || []).slice(0, JUMLAH_TEKNISI).forEach((slot, i) => {
    (slot || []).slice(0, 6).forEach((nilai, j) => {
      perawatan.getCell(4 + i, 3 + j).value = angka(nilai);
    });
  });
  (drive.teknisiPic || []).slice(0, JUMLAH_TEKNISI).forEach((slot, i) => {
    const baris = PETA_SEL.pic.barisAwal + i;
    (slot || []).slice(0, 6).forEach((nilai, j) => {
      pic.getCell(baris, 3 + j).value = angka(nilai);
    });
    pic.getCell(`${PETA_SEL.pic.juli}${baris}`).value = 0;
    pic.getCell(`${PETA_SEL.pic.agustus}${baris}`).value = 0;
  });
  const dinasan = (workbook.worksheets || [])
    .find((ws) => /^total dinasan/i.test(ws.name || ''));
  if (dinasan && drive.hariKerja) {
    const kolomSlot = [3, 5, 7, 9, 11, 13]; // C E G I K M
    label.slice(0, 6).forEach((teks, i) => {
      dinasan.getCell(1, kolomSlot[i]).value = teks;
    });
    const tulisBaris = (baris, slot) => {
      kolomSlot.forEach((kol, j) => {
        dinasan.getCell(baris, kol).value = angka((slot || [])[j]);
        dinasan.getCell(baris, kol + 1).value = 0; // cuti tidak ditarik
      });
    };
    tulisBaris(3, drive.hariKerja.foreman);
    tulisBaris(4, drive.hariKerja.deputy);
    (drive.hariKerja.teknisi || []).slice(0, JUMLAH_TEKNISI)
      .forEach((slot, i) => tulisBaris(5 + i, slot));
  }
}

export const PERIODE_KPI = [
  { kunci: 'semester-1', label: 'Semester 1 (Januari–Juni)', akhiran: 'Semester_1' },
  { kunci: 'semester-2', label: 'Semester 2 (Juli–Desember)', akhiran: 'Semester_2' },
  { kunci: 'tahunan', label: 'Tahunan (Januari–Desember)', akhiran: 'Tahunan' },
];

export function namaFileKpi(tahun, periode = 'semester-1') {
  const t = String(tahun || '').replace(/\D/g, '') || '2026';
  const p = PERIODE_KPI.find((x) => x.kunci === periode) || PERIODE_KPI[0];
  return `KPI_Kertas_Kerja_${p.akhiran}_${t}.xlsx`;
}
