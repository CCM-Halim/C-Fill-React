import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bacaIsianKpi, tulisIsianKpi, sheetHilang, namaFileKpi, SHEET_WAJIB,
} from '../src/lib/kpiKertasKerja.js';

// Workbook palsu minimal meniru struktur template KPI.
function workbookPalsu() {
  const sheets = {};
  for (const nama of SHEET_WAJIB) {
    const sel = {};
    sheets[nama] = {
      getCell(alamat, kolom) {
        const kunci = kolom ? `${alamat},${kolom}` : alamat;
        if (!sel[kunci]) sel[kunci] = { value: null };
        return sel[kunci];
      },
      _sel: sel,
    };
  }
  return { getWorksheet: (nama) => sheets[nama], _sheets: sheets, calculation: {} };
}

function isiAwal(wb) {
  wb.getWorksheet('Lampiran KPI F').getCell('B3').value = 'Foreman Contoh';
  wb.getWorksheet('Lampiran KPI F').getCell('C3').value = 2;
  wb.getWorksheet('Lampiran KPI F').getCell('E3').value = 10;
  wb.getWorksheet('Lampiran KPI F').getCell('D3').value =
    { formula: "'Statistik Perawatan Mandiri'!I2", result: 276 };
  wb.getWorksheet('Lampiran KPI DF').getCell('B3').value = 'Deputy Contoh';
  const perawatan = wb.getWorksheet('Statistik Perawatan Mandiri');
  for (let i = 0; i < 6; i++) {
    perawatan.getCell(2, 3 + i).value = 46;
    perawatan.getCell(3, 3 + i).value = 46;
  }
  const teknisi = wb.getWorksheet('Lampiran KPI Technician');
  const pic = wb.getWorksheet('Statistik PIC Serah Terima Shif');
  for (let i = 0; i < 11; i++) {
    teknisi.getCell(`A${2 + i}`).value = `Teknisi ${i + 1}`;
    teknisi.getCell(`E${2 + i}`).value = 0;
    teknisi.getCell(`F${2 + i}`).value = 0;
    pic.getCell(`I${2 + i}`).value = 8;
    pic.getCell(`J${2 + i}`).value = 9;
  }
  wb.getWorksheet('Emergency Drill').getCell('B7').value = 'Alfa, Ian';
  wb.getWorksheet('Emergency Drill').getCell('B8').value = 'Fadhil';
  return wb;
}

test('baca isian manual dari template', () => {
  const isian = bacaIsianKpi(isiAwal(workbookPalsu()));
  assert.equal(isian.foreman.nama, 'Foreman Contoh');
  assert.equal(isian.foreman.drill, 2);
  assert.equal(isian.foreman.admin, 10);
  assert.deepEqual(isian.foreman.perawatan, [46, 46, 46, 46, 46, 46]);
  assert.equal(isian.teknisi.length, 11);
  assert.equal(isian.teknisi[0].picJuli, 8);
  assert.equal(isian.teknisi[10].picAgustus, 9);
  assert.deepEqual(isian.drillPic, ['Alfa, Ian', 'Fadhil']);
});

test('tulis isian hanya menyentuh sel manual, rumus Lampiran utuh', () => {
  const wb = isiAwal(workbookPalsu());
  const isian = bacaIsianKpi(wb);
  isian.foreman.drill = 3;
  isian.deputy.admin = 12;
  isian.foreman.perawatan[0] = 40;
  isian.teknisi[0].corrective = 5;
  isian.teknisi[0].tambahan = 2;
  isian.teknisi[0].picJuli = 10;
  isian.drillPic[0] = 'Alfa, Ian, Fadhil';
  tulisIsianKpi(wb, isian);
  assert.equal(wb.getWorksheet('Lampiran KPI F').getCell('C3').value, 3);
  assert.equal(wb.getWorksheet('Lampiran KPI DF').getCell('E3').value, 12);
  assert.equal(wb.getWorksheet('Statistik Perawatan Mandiri').getCell(2, 3).value, 40);
  assert.equal(wb.getWorksheet('Lampiran KPI Technician').getCell('E2').value, 5);
  assert.equal(wb.getWorksheet('Lampiran KPI Technician').getCell('F2').value, 2);
  assert.equal(wb.getWorksheet('Statistik PIC Serah Terima Shif').getCell('I2').value, 10);
  assert.equal(wb.getWorksheet('Emergency Drill').getCell('B7').value, 'Alfa, Ian, Fadhil');
  // Sel rumus tidak diubah.
  assert.deepEqual(wb.getWorksheet('Lampiran KPI F').getCell('D3').value,
    { formula: "'Statistik Perawatan Mandiri'!I2", result: 276 });
  assert.equal(wb.calculation.fullCalcOnLoad, true);
});

test('template tidak cocok ditolak dengan nama sheet yang hilang', () => {
  const wb = { getWorksheet: () => undefined };
  assert.equal(sheetHilang(wb).length, SHEET_WAJIB.length);
  assert.throws(() => bacaIsianKpi(wb), /Sheet tidak ditemukan/);
});

test('nama file KPI mengikuti tahun', () => {
  assert.equal(namaFileKpi('2026'), 'KPI_Kertas_Kerja_Semester_1_2026.xlsx');
  assert.equal(namaFileKpi('2026', 'semester-2'), 'KPI_Kertas_Kerja_Semester_2_2026.xlsx');
  assert.equal(namaFileKpi('2026', 'tahunan'), 'KPI_Kertas_Kerja_Tahunan_2026.xlsx');
  assert.equal(namaFileKpi(''), 'KPI_Kertas_Kerja_Semester_1_2026.xlsx');
});
