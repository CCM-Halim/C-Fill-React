/**
 * ecs3Service.js — sambungan jaringan untuk fitur ECS-3 otomatis (khusus Reports).
 *
 *   jadwal   : file "Jadwal Kunjungan MR" bulan itu, sama persis dengan yang dipakai
 *              Dashboard (override link admin / folder bulanan), dibaca lewat Sheets API.
 *   template : file master ECS-3 (.xlsx atau Google Sheets) di Drive, ID-nya di
 *              VITE_ECS3_TEMPLATE_FILE_ID. Sengaja TIDAK ditaruh di repo/public karena
 *              berisi nama pejabat dan bisa diunduh siapa saja bila ikut ter-deploy.
 *              Template hanya menentukan format kolom I ke kanan, header, tanda
 *              tangan, dan baris Maintenance bulanan.
 *   ECS2     : rencana tahunan acuan item ECS3, satu file per tahun
 *              (ECS2-2027.xlsx, dst). Disimpan di Drive pada subfolder "ECS2"
 *              di folder yang sama dengan file template ECS3 master, supaya
 *              sekali upload dipakai semua bulan dan akun Reports lain.
 *              Bila folder itu tidak bisa ditentukan/diakses, fallback ke
 *              penyimpanan lokal browser (IndexedDB, lihat ecs2Store.js).
 */
import { getValidAccessToken } from './googleAuth';
import { fetchUlang } from './fetchUlang';
import { cariSpreadsheetJadwalBulan } from './cfillService';
import { resolveTabName, readRawRange } from './sheetsApi';
import { dataBersama, catatLogReports, ECS3_TEMPLATE_FILE_ID } from './dataBersamaService';
import { bacaPekerjaan, susunIsianEcs2, namaFileEcs3, KATEGORI_LABEL, BULAN_ECS3 } from './ecs3';
import { itemEcs2SemuaBulan, namaFileEcs2, tahunDariNamaEcs2 } from './ecs2';
import { bacaEcs2Buffer } from './ecs2Excel';
import { muatTemplateEcs3, siapkanBarisEcs2, tulisEcs3 } from './ecs3Excel';

export { ECS3_TEMPLATE_FILE_ID };

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_GSHEET = 'application/vnd.google-apps.spreadsheet';
const TAB_JADWAL = ['Jadwal Kunjungan MR', 'Jadwal Kunjungan MR New', 'jadwal kunjungan MR New'];

/** Unduh file template dari Drive sebagai ArrayBuffer (Google Sheets diekspor ke .xlsx). */
export async function ambilTemplateEcs3(fileId = ECS3_TEMPLATE_FILE_ID) {
  if (!fileId) throw new Error('ID file template ECS-3 belum diatur (VITE_ECS3_TEMPLATE_FILE_ID).');
  const token = await getValidAccessToken();
  const headers = { Authorization: 'Bearer ' + token };
  const base = `https://www.googleapis.com/drive/v3/files/${fileId}`;

  const metaRes = await fetchUlang(`${base}?fields=mimeType,name&supportsAllDrives=true`, { headers });
  if (!metaRes.ok) throw new Error(`Template ECS-3 tidak bisa dibuka (${metaRes.status}). Pastikan akun ini punya akses ke file template di Drive.`);
  const meta = await metaRes.json();

  const url = meta.mimeType === MIME_GSHEET
    ? `${base}/export?mimeType=${encodeURIComponent(MIME_XLSX)}`
    : `${base}?alt=media&supportsAllDrives=true`;
  const res = await fetchUlang(url, { headers });
  if (!res.ok) throw new Error(`Gagal mengunduh template ECS-3 (${res.status}).`);
  return res.arrayBuffer();
}

/** Baris mentah jadwal bulan itu (B3:O120) — tanpa fallback ke bulan lain. */
export async function bacaJadwalEcs3(bulan, tahun) {
  const id = await cariSpreadsheetJadwalBulan(bulan, tahun);
  const tab = await resolveTabName(id, TAB_JADWAL);
  return readRawRange(id, tab, 'B3:O120');
}

// ---------------------------------------------------------------- ECS2 store
// Acuan ECS2 tersimpan di Drive bersama Reports (dataBersamaService), bukan
// lagi hanya subfolder di folder induk template — akun Reports yang hanya
// dibagikan file template tetap bisa melihatnya. IndexedDB hanya cadangan
// lokal berlabel jelas; data lokal/folder lama terdeteksi untuk migrasi.

const kunciEcs2DariNama = (nama) => {
  const t = tahunDariNamaEcs2(nama);
  return t ? String(t) : null;
};

/**
 * Daftar acuan ECS2 gabungan Drive bersama + folder lama + lokal.
 * Return { sumber, daftar: [{tahun,nama,diperbarui,sumber,belumBersama}],
 *          belumBersama, akses, catatan }
 */
export async function daftarEcs2() {
  const r = await dataBersama.daftarAcuan('ecs2', kunciEcs2DariNama);
  const daftar = r.daftar.map((d) => ({ ...d, tahun: Number(d.kunci) }));
  return { ...r, daftar, belumBersama: daftar.filter((d) => d.belumBersama) };
}

/** Pindahkan ECS2+Shift lokal/folder lama ke Drive bersama (sekali klik). */
export async function pindahkanAcuanKeBersama() {
  const { kunciShiftDariNama } = await import('./jadwalShiftService');
  return dataBersama.migrasiKeBersama({ ecs2: kunciEcs2DariNama, shift: kunciShiftDariNama });
}

/**
 * Simpan/ganti acuan ECS2 satu tahun dari file pilihan user.
 * File divalidasi dulu sebagai ECS2 yang dikenali. Return ringkasan parse
 * + sumber ('bersama'|'lokal') + peringatan besar bila hanya lokal.
 */
export async function simpanEcs2(tahun, file) {
  const buffer = await file.arrayBuffer();
  const { items, namaSheet } = await bacaEcs2Buffer(buffer);
  const terjadwal = items.filter((i) => i.months.some((q) => q > 0)).length;
  if (terjadwal === 0) {
    throw new Error(`File ECS2 ${tahun} terbaca (${items.length} item), tapi tidak ada item yang terjadwal di bulan mana pun. Periksa kolom kuantitas bulannya.`);
  }
  const nama = namaFileEcs2(tahun);
  const r = await dataBersama.simpanAcuan('ecs2', String(tahun), nama, buffer, {
    fitur: 'ECS-3', aksi: `Upload acuan ECS2 ${tahun}`,
    detail: `${nama}: ${items.length} item, ${terjadwal} terjadwal`,
  });
  return {
    sumber: r.sumber === 'bersama' ? 'drive' : 'lokal', sumberDetail: r.sumber,
    peringatan: r.peringatan, akses: r.akses,
    tahun, nama, totalItem: items.length, terjadwal, namaSheet,
  };
}

/** Hapus acuan ECS2 satu tahun (Drive: ke Trash, bisa dipulihkan ~30 hari). */
export async function hapusEcs2(tahun) {
  const r = await dataBersama.hapusAcuan('ecs2', String(tahun), namaFileEcs2(tahun), {
    fitur: 'ECS-3', aksi: `Hapus acuan ECS2 ${tahun}`, detail: namaFileEcs2(tahun),
  });
  return { sumber: r.sumber === 'bersama' ? 'drive' : r.sumber };
}

/** Buffer acuan ECS2 tahun itu (Drive bersama, folder lama, lalu lokal). */
export async function ambilEcs2(tahun) {
  const r = await dataBersama.ambilAcuan('ecs2', String(tahun), namaFileEcs2(tahun));
  return r.buffer;
}

// ---------------------------------------------------------------- generate

/**
 * Susun ECS-3 satu bulan berbasis ECS2 tahun itu.
 * `templateBuffer` / `ecs2Buffer` boleh diberikan (file pilihan perangkat);
 * kalau kosong, template diambil dari Drive dan ECS2 dari acuan tersimpan
 * tahun tersebut. Bila acuan ECS2 tahun itu belum ada, error jelas —
 * tidak diam-diam memakai item template lama.
 * Return { berkas: { prepared, completed }, ringkasan }
 */
export async function buatEcs3({ bulan, tahun, templateBuffer = null, ecs2Buffer = null }) {
  const peringatanJadwal = [];
  const [rows, buffer, bufferEcs2] = await Promise.all([
    // Jadwal bulan itu belum ada (folder bulanan belum dibuat) bukan error:
    // ECS3 tetap digenerate dengan semua item B-G dan H s.d. Total kosong.
    bacaJadwalEcs3(bulan, tahun).catch((e) => {
      if (/Belum ada folder bulanan/.test(String(e?.message || e))) {
        peringatanJadwal.push({
          jenis: 'jadwal-kosong',
          pesan: `Jadwal Kunjungan MR ${BULAN_ECS3[bulan]} ${tahun} belum ada, jadi ECS3 dibuat tanpa angka Scheduled/Completed (semua item tetap tampil, kolom H sampai Total kosong).`,
        });
        return [];
      }
      throw e;
    }),
    templateBuffer ? Promise.resolve(templateBuffer) : ambilTemplateEcs3(),
    ecs2Buffer ? Promise.resolve(ecs2Buffer) : ambilEcs2(tahun),
  ]);
  if (!bufferEcs2) {
    throw new Error(
      `Acuan ECS2 tahun ${tahun} belum ada. Upload dulu ECS2 ${tahun} di menu "Acuan ECS2 per Tahun" ` +
      `di halaman ini, baru ECS3 ${BULAN_ECS3[bulan]} ${tahun} bisa digenerate dari item ECS2 tahun itu.`
    );
  }

  const { items, peringatan: pEcs2 } = await bacaEcs2Buffer(bufferEcs2);
  // Semua item ECS2 tahun itu tampil; yang tidak terjadwal bulan ini
  // tampil B-G dengan H s.d. Total kosong (aturan user 31 Des 2026).
  const itemsBulan = itemEcs2SemuaBulan(items, bulan);
  const itemTerjadwal = itemsBulan.filter((i) => i.terjadwal).length;

  const { pekerjaan, peringatan: pBaca, tanpaTag } = bacaPekerjaan(rows, { bulan, tahun });
  if (pekerjaan.length === 0 && peringatanJadwal.length === 0) {
    peringatanJadwal.push({
      jenis: 'jadwal-kosong',
      pesan: `Tidak ada pekerjaan bertag periode (1M/3M/6M/1Y) di Jadwal Kunjungan MR ${BULAN_ECS3[bulan]} ${tahun}, jadi ECS3 dibuat tanpa angka Scheduled/Completed (semua item tetap tampil, kolom H sampai Total kosong).`,
    });
  }

  const tpl = await muatTemplateEcs3(buffer);
  const { itemRows, bulanan } = siapkanBarisEcs2(tpl, itemsBulan);
  const plan = susunIsianEcs2(pekerjaan, itemRows, bulanan, new Set(tpl.kolomHari.keys()));
  // Dua berkas dari satu penyusunan. Ditulis berurutan karena memakai workbook yang sama.
  const prepared = await tulisEcs3(tpl, plan, { sertakanCompleted: false });
  const completed = await tulisEcs3(tpl, plan, { sertakanCompleted: true });

  const kunjungan = Object.entries(plan.kunjungan)
    .map(([kat, v]) => ({ kat, label: KATEGORI_LABEL[kat] || kat, ...v }))
    .sort((a, b) => b.jadwal - a.jadwal);

  const peringatanRencana = plan.rencanaTidakSama.slice(0, 30).map(({ item, totalScheduled, qtyBulan }) => ({
    jenis: 'rencana',
    pesan: `Item "${item.description} — ${item.workContent.split('\n')[0].slice(0, 70)}" (${item.location.split('\n')[0]}, ${item.frequency}): rencana ECS2 bulan ini ${qtyBulan}, total Scheduled dari Jadwal Kunjungan MR ${totalScheduled}. Kolom H tetap memakai rencana ECS2, silakan dicek.`,
  }));
  if (plan.rencanaTidakSama.length > peringatanRencana.length) {
    peringatanRencana.push({
      jenis: 'rencana',
      pesan: `…dan ${plan.rencanaTidakSama.length - peringatanRencana.length} item lain yang total Scheduled-nya tidak sama dengan rencana ECS2 bulan ini.`,
    });
  }

  await catatLogReports('ECS-3', `Generate ECS3 ${BULAN_ECS3[bulan]} ${tahun}`,
    `${namaFileEcs3(bulan, tahun, 'prepared')} + ${namaFileEcs3(bulan, tahun, 'completed')}; ` +
    `${itemTerjadwal}/${items.length} item ECS2 terjadwal bulan ini, ${pekerjaan.length} pekerjaan jadwal MR`);
  return {
    berkas: {
      prepared: { buffer: prepared, nama: namaFileEcs3(bulan, tahun, 'prepared') },
      completed: { buffer: completed, nama: namaFileEcs3(bulan, tahun, 'completed') },
    },
    ringkasan: {
      total: pekerjaan.length,
      selesai: pekerjaan.filter((p) => p.selesai).length,
      belum: pekerjaan.filter((p) => !p.selesai).length,
      tanpaTag,
      kunjungan,
      ecs2: { tahun, totalItem: items.length, itemBulan: itemTerjadwal, rencanaTidakSama: plan.rencanaTidakSama.length },
      peringatan: [...peringatanJadwal, ...pEcs2, ...pBaca, ...plan.peringatan, ...peringatanRencana],
    },
  };
}
