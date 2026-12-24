// kpiDriveService.js — tarik data KPI per periode dari Drive, bulan demi
// bulan BERURUTAN (aman kuota Sheets 429).
//
// Sumber (folder akar KPI dari pengguna, kpiFolderDrive.js):
//   shift > tahun > bulan      : spreadsheet Shift BIPO + PIC Shift
//                                (hari kerja, PIC, personil malam).
//   rencana kerja > tahun > bulan : file rencana kerja; dipakai sebagai
//                                cadangan poin perawatan bila spreadsheet
//                                Jadwal Kunjungan MR bulan itu tidak ada
//                                (tidak dihitung dobel bila jadwal ada).
//   Perawatan instrumen > bulan: jadwal perawatan instrumen Jan–Agu;
//                                Sep–Des dari sheet perawatan instrumen di
//                                spreadsheet Jadwal Kunjungan MR.
// Poin Perawatan Mandiri utama tetap dari tab Jadwal Kunjungan MR.
// Template KPI tidak punya kategori perawatan instrumen terpisah, jadi
// poin instrumen dihitung & ditampilkan terpisah, TIDAK dimasukkan ke
// Lampiran (agar tidak dobel dengan Perawatan Mandiri).
// Bila folder shift tidak ketemu, Shift BIPO/PIC dicari di spreadsheet
// jadwal seperti sebelumnya. Semua kegagalan per bulan jadi peringatan
// yang menyebut jalur folder dan isi yang ditemukan.
import { cariSpreadsheetJadwalBulan } from './cfillService';
import { listFilesInFolder } from './driveApi';
import { listSheetTabs, readRawRange } from './sheetsApi';
import { matchTabNameFromCandidates } from './tabNames';
import { parseJadwalItems } from './jadwalProgress';
import { TAB_JADWAL } from './laporanBulananService';
import {
  slotPeriode, poinPerawatanBulan, bacaShiftBipoBulan, hitungPicBulan,
  BULAN_PANJANG, SITE_PER_BULAN,
} from './kpiDrive';
import {
  KPI_ROOT_FOLDER_ID, POLA_FOLDER, pilihSubfolder, pilihFileSpreadsheet,
  telusuriFolderBulan, parseBarisInstrumen, cariTabInstrumen,
} from './kpiFolderDrive';

const TAB_SHIFT = ['Shift BIPO'];
const TAB_PIC = ['PIC Shift', 'PIC Serah Terima', 'PIC Serah Terima Shift'];
const BULAN_TERAKHIR_FOLDER_INSTRUMEN = 7; // Agustus; setelah itu di sheet jadwal

const slotKosong = () => [0, 0, 0, 0, 0, 0];

function tambahKeSlot(tujuan, nama, slotIdx, nilai) {
  if (!nilai) return;
  if (!tujuan[nama]) tujuan[nama] = slotKosong();
  tujuan[nama][slotIdx] += nilai;
}

const cariTabDari = (tabs) => (kandidat) =>
  matchTabNameFromCandidates(tabs, kandidat).tab;

/** File spreadsheet bulan dari folder sumber (shift/rencana/instrumen). */
async function fileBulanDariFolder(list, sumber, { bulanIdx, tahun, kataKunci }) {
  const telusur = await telusuriFolderBulan(list, sumber, { bulanIdx, tahun });
  if (telusur.gagal) return { gagal: telusur.gagal, jalur: telusur.jalur };
  const { file, kandidat } = pilihFileSpreadsheet(telusur.isiBulan, {
    bulanIdx, tahun, kataKunci,
  });
  if (!file) {
    return {
      gagal: `tidak ada file spreadsheet di ${telusur.jalur.join(' > ')}. Isi folder: ${kandidat.join(', ') || '(kosong)'}.`,
      jalur: telusur.jalur,
    };
  }
  return { file, jalur: [...telusur.jalur, file.name] };
}

/**
 * Muat data KPI satu periode.
 * Return { perawatan, instrumen, hariKerja, pic, situsPerSlot, labelSlot,
 *          bulanTerbaca, sumber: [jalur file per bulan], peringatan }
 */
export async function muatDataKpiDrive(periode, tahun, onStatus = () => {}) {
  const slots = slotPeriode(periode);
  const hasil = {
    perawatan: {}, instrumen: {}, hariKerja: {}, hariTerjadwal: {}, pic: {},
    situsPerSlot: slotKosong(),
    labelSlot: slots.map((s) => s.label),
    bulanTerbaca: [], sumber: [], peringatan: [],
  };
  let picPernahAda = false;

  // Folder akar + tiga subfolder, dibaca sekali.
  let folderSumber = {};
  try {
    const isiAkar = await listFilesInFolder(KPI_ROOT_FOLDER_ID);
    folderSumber = {
      shift: pilihSubfolder(isiAkar, POLA_FOLDER.shift),
      rencanaKerja: pilihSubfolder(isiAkar, POLA_FOLDER.rencanaKerja),
      instrumen: pilihSubfolder(isiAkar, POLA_FOLDER.perawatanInstrumen),
    };
    const hilang = Object.entries(folderSumber)
      .filter(([, v]) => !v).map(([k]) => k);
    if (hilang.length) {
      hasil.peringatan.push(
        `Folder ${hilang.join(', ')} tidak ditemukan di folder akar KPI. `
        + `Isi folder akar: ${isiAkar.map((f) => `"${f.name}"`).join(', ') || '(kosong)'}.`);
    }
  } catch (e) {
    hasil.peringatan.push(
      `Folder akar KPI tidak bisa dibaca (${e.message || e}); `
      + 'shift/PIC dicari di spreadsheet Jadwal Kunjungan MR seperti sebelumnya.');
  }
  const list = (id) => listFilesInFolder(id);

  for (let slotIdx = 0; slotIdx < slots.length; slotIdx++) {
    for (const bulanIdx of slots[slotIdx].bulan) {
      const namaBulan = `${BULAN_PANJANG[bulanIdx]} ${tahun}`;
      onStatus(`Membaca data KPI ${namaBulan}...`);

      // Spreadsheet Jadwal Kunjungan MR (poin perawatan utama; boleh gagal,
      // rencana kerja jadi cadangan).
      let jadwalId = null;
      let tabsJadwal = [];
      try {
        jadwalId = await cariSpreadsheetJadwalBulan(bulanIdx, tahun);
        try { tabsJadwal = await listSheetTabs(jadwalId); } catch { /* kosong */ }
      } catch (e) {
        hasil.peringatan.push(`Spreadsheet Jadwal Kunjungan MR ${namaBulan} tidak ditemukan (${e.message || e}).`);
      }

      // --- Shift BIPO + PIC: folder shift > tahun > bulan, cadangan tab jadwal.
      let shift = { hariKerja: {}, hariTerjadwal: {}, personilMalam: new Map(), error: null };
      let shiftTerbaca = false;
      const bacaShiftDari = async (spreadsheetId, tabs, labelSumber) => {
        const cariTab = cariTabDari(tabs);
        const tabShift = cariTab(TAB_SHIFT);
        if (!tabShift) return false;
        const rows = await readRawRange(spreadsheetId, tabShift, 'A1:AL60');
        shift = bacaShiftBipoBulan(rows, { bulanIdx });
        if (shift.error) hasil.peringatan.push(`${namaBulan}: ${shift.error} (${labelSumber})`);
        const tabPic = cariTab(TAB_PIC);
        if (tabPic) {
          picPernahAda = true;
          const rowsPic = await readRawRange(spreadsheetId, tabPic, 'A1:AL200');
          const { pic, mode } = hitungPicBulan(rowsPic, { bulanIdx, tahun });
          Object.entries(pic).forEach(([nama, nilai]) =>
            tambahKeSlot(hasil.pic, nama, slotIdx, nilai));
          if (!mode) {
            hasil.peringatan.push(`${namaBulan}: tab ${tabPic} terbaca tapi tidak ada PIC yang dikenali untuk bulan itu; periksa format tanggal/namanya.`);
          }
        } else {
          hasil.peringatan.push(`${namaBulan}: tab PIC Shift tidak ada di ${labelSumber}; PIC bulan itu kosong. Tab yang ada: ${tabs.join(' | ')}`);
        }
        return true;
      };

      if (folderSumber.shift) {
        try {
          const dari = await fileBulanDariFolder(list, folderSumber.shift, {
            bulanIdx, tahun, kataKunci: ['shift', 'bipo'],
          });
          if (dari.gagal) {
            hasil.peringatan.push(`${namaBulan}: file shift ${dari.gagal}`);
          } else {
            hasil.sumber.push(`${namaBulan} shift: ${dari.jalur.join(' > ')}`);
            const tabs = await listSheetTabs(dari.file.id).catch(() => []);
            shiftTerbaca = await bacaShiftDari(dari.file.id, tabs, dari.file.name);
            if (!shiftTerbaca) {
              hasil.peringatan.push(`${namaBulan}: tab Shift BIPO tidak ada di file shift "${dari.file.name}". Tab yang ada: ${tabs.join(' | ')}`);
            }
          }
        } catch (e) {
          hasil.peringatan.push(`${namaBulan}: folder shift tidak bisa dibaca (${e.message || e}).`);
        }
      }
      if (!shiftTerbaca && jadwalId) {
        try {
          shiftTerbaca = await bacaShiftDari(jadwalId, tabsJadwal, 'spreadsheet Jadwal Kunjungan MR');
        } catch (e) {
          hasil.peringatan.push(`${namaBulan}: Shift BIPO di spreadsheet jadwal tidak bisa dibaca (${e.message || e}).`);
        }
      }
      if (!shiftTerbaca) {
        hasil.peringatan.push(`${namaBulan}: Shift BIPO tidak terbaca dari folder shift maupun spreadsheet jadwal; hari kerja & personil malam kosong.`);
      }
      Object.entries(shift.hariKerja).forEach(([nama, hari]) =>
        tambahKeSlot(hasil.hariKerja, nama, slotIdx, hari));
      Object.entries(shift.hariTerjadwal || {}).forEach(([nama, hari]) =>
        tambahKeSlot(hasil.hariTerjadwal, nama, slotIdx, hari));

      // --- Poin Perawatan Mandiri: tab jadwal, cadangan file rencana kerja.
      const terapkanPoin = (items, labelSumber) => {
        const poin = poinPerawatanBulan(items, {
          bulanIdx, tahun, personilMalam: shift.personilMalam,
        });
        Object.entries(poin.poin).forEach(([nama, nilai]) =>
          tambahKeSlot(hasil.perawatan, nama, slotIdx, nilai));
        hasil.situsPerSlot[slotIdx] += Math.min(poin.situs, SITE_PER_BULAN);
        if (poin.belumFinish) {
          hasil.peringatan.push(`${namaBulan}: ${poin.belumFinish} baris perawatan MR belum berstatus Finish (${labelSumber}), tidak dihitung poin/site-nya.`);
        }
        if (poin.tanpaPersonil.length) {
          hasil.peringatan.push(`${namaBulan}: perawatan tanggal ${poin.tanpaPersonil.join(', ')} tidak ada personil shift malamnya di Shift BIPO, poinnya tidak diberikan ke siapa pun.`);
        }
        return poin;
      };

      let poinTerbaca = false;
      const tabJadwal = jadwalId ? cariTabDari(tabsJadwal)(TAB_JADWAL) : null;
      if (tabJadwal) {
        try {
          const rows = await readRawRange(jadwalId, tabJadwal, 'B3:O200');
          terapkanPoin(parseJadwalItems(rows), 'Jadwal Kunjungan MR');
          poinTerbaca = true;
        } catch (e) {
          hasil.peringatan.push(`${namaBulan}: jadwal kunjungan tidak bisa dibaca (${e.message || e}).`);
        }
      } else if (jadwalId) {
        hasil.peringatan.push(`${namaBulan}: tab Jadwal Kunjungan MR tidak ada; poin perawatan dicoba dari rencana kerja. Tab yang ada: ${tabsJadwal.join(' | ')}`);
      }

      if (folderSumber.rencanaKerja) {
        try {
          const dari = await fileBulanDariFolder(list, folderSumber.rencanaKerja, {
            bulanIdx, tahun, kataKunci: ['rencana', 'jadwal'],
          });
          if (dari.gagal) {
            hasil.peringatan.push(`${namaBulan}: file rencana kerja ${dari.gagal}`);
          } else {
            hasil.sumber.push(`${namaBulan} rencana kerja: ${dari.jalur.join(' > ')}`);
            if (!poinTerbaca) {
              const tabs = await listSheetTabs(dari.file.id).catch(() => []);
              const tab = cariTabDari(tabs)([...TAB_JADWAL, 'Rencana Kerja', 'Rencana'])
                || tabs.find((t) => /jadwal|rencana/i.test(t)) || tabs[0];
              if (tab) {
                const rows = await readRawRange(dari.file.id, tab, 'B3:O200');
                terapkanPoin(parseJadwalItems(rows), `rencana kerja "${dari.file.name}"`);
                poinTerbaca = true;
                hasil.peringatan.push(`${namaBulan}: poin perawatan diambil dari rencana kerja "${dari.file.name}" tab "${tab}" karena Jadwal Kunjungan MR tidak terbaca.`);
              }
            }
          }
        } catch (e) {
          hasil.peringatan.push(`${namaBulan}: folder rencana kerja tidak bisa dibaca (${e.message || e}).`);
        }
      }
      if (!poinTerbaca) {
        hasil.peringatan.push(`${namaBulan}: poin Perawatan Mandiri kosong (Jadwal Kunjungan MR dan rencana kerja tidak terbaca).`);
      }

      // --- Perawatan instrumen: folder bulan s.d. Agustus, sheet jadwal setelahnya.
      try {
        let itemsInstrumen = null;
        let labelInstrumen = '';
        if (bulanIdx <= BULAN_TERAKHIR_FOLDER_INSTRUMEN && folderSumber.instrumen) {
          const dari = await fileBulanDariFolder(list, folderSumber.instrumen, {
            bulanIdx, tahun, kataKunci: ['instrumen'],
          });
          if (dari.gagal) {
            hasil.peringatan.push(`${namaBulan}: file perawatan instrumen ${dari.gagal}`);
          } else {
            hasil.sumber.push(`${namaBulan} instrumen: ${dari.jalur.join(' > ')}`);
            const tabs = await listSheetTabs(dari.file.id).catch(() => []);
            const tab = cariTabInstrumen(tabs)
              || tabs.find((t) => /jadwal/i.test(t)) || tabs[0];
            if (tab) {
              const rows = await readRawRange(dari.file.id, tab, 'A1:O200');
              itemsInstrumen = parseBarisInstrumen(rows);
              labelInstrumen = `"${dari.file.name}" tab "${tab}"`;
            }
          }
        } else if (jadwalId) {
          const tab = cariTabInstrumen(tabsJadwal);
          if (tab) {
            const rows = await readRawRange(jadwalId, tab, 'A1:O200');
            itemsInstrumen = parseBarisInstrumen(rows);
            labelInstrumen = `sheet "${tab}" di Jadwal Kunjungan MR`;
            hasil.sumber.push(`${namaBulan} instrumen: sheet "${tab}" (Jadwal Kunjungan MR)`);
          } else {
            hasil.peringatan.push(`${namaBulan}: sheet perawatan instrumen tidak ditemukan di Jadwal Kunjungan MR. Tab yang ada: ${tabsJadwal.join(' | ')}`);
          }
        }
        if (itemsInstrumen) {
          const poin = poinPerawatanBulan(itemsInstrumen, {
            bulanIdx, tahun, personilMalam: shift.personilMalam,
          });
          Object.entries(poin.poin).forEach(([nama, nilai]) =>
            tambahKeSlot(hasil.instrumen, nama, slotIdx, nilai));
          if (!Object.keys(poin.poin).length) {
            hasil.peringatan.push(`${namaBulan}: perawatan instrumen terbaca dari ${labelInstrumen} tapi tidak ada poin yang dikenali (periksa kolom tanggal/lokasi/personil/status).`);
          }
        }
      } catch (e) {
        hasil.peringatan.push(`${namaBulan}: perawatan instrumen tidak bisa dibaca (${e.message || e}).`);
      }

      hasil.bulanTerbaca.push(namaBulan);
    }
  }

  if (!picPernahAda) {
    hasil.peringatan.push('Tab "PIC Shift" tidak ditemukan di file shift maupun spreadsheet jadwal periode ini, jadi PIC serah terima kosong. Periksa nama tab di file folder shift.');
  }
  if (Object.keys(hasil.instrumen).length) {
    hasil.peringatan.push('Poin perawatan instrumen ditampilkan terpisah di pratinjau dan tidak dimasukkan ke Lampiran, karena template KPI tidak punya kategori perawatan instrumen (agar tidak dobel dengan Perawatan Mandiri).');
  }
  return hasil;
}
