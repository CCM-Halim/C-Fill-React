/**
 * ecs3Service.js — sambungan jaringan untuk fitur ECS-3 otomatis (khusus admin).
 *
 *   jadwal   : file "Jadwal Kunjungan MR" bulan itu, sama persis dengan yang dipakai
 *              Dashboard (override link admin / folder bulanan), dibaca lewat Sheets API.
 *   template : file master ECS-3 (.xlsx atau Google Sheets) di Drive, ID-nya di
 *              VITE_ECS3_TEMPLATE_FILE_ID. Sengaja TIDAK ditaruh di repo/public karena
 *              berisi nama pejabat dan bisa diunduh siapa saja bila ikut ter-deploy.
 */
import { getValidAccessToken } from './googleAuth';
import { fetchUlang } from './fetchUlang';
import { cariSpreadsheetJadwalBulan } from './cfillService';
import { resolveTabName, readRawRange } from './sheetsApi';
import { bacaPekerjaan, susunIsian, namaFileEcs3, KATEGORI_LABEL } from './ecs3';
import { muatTemplateEcs3, tulisEcs3 } from './ecs3Excel';

export const ECS3_TEMPLATE_FILE_ID = import.meta.env.VITE_ECS3_TEMPLATE_FILE_ID || '';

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

/**
 * Susun ECS-3 satu bulan. `templateBuffer` boleh diberikan (mis. file pilihan
 * dari perangkat); kalau kosong, template diambil dari Drive.
 * Return { berkas: { prepared: {buffer, nama}, completed: {buffer, nama} },
 *          ringkasan: { total, selesai, belum, tanpaTag, kunjungan[], peringatan[] } }
 *   prepared  = hanya baris Scheduled terisi
 *   completed = Scheduled + Completed
 */
export async function buatEcs3({ bulan, tahun, templateBuffer = null }) {
  const [rows, buffer] = await Promise.all([
    bacaJadwalEcs3(bulan, tahun),
    templateBuffer ? Promise.resolve(templateBuffer) : ambilTemplateEcs3(),
  ]);

  const { pekerjaan, peringatan: pBaca, tanpaTag } = bacaPekerjaan(rows, { bulan, tahun });
  if (pekerjaan.length === 0) {
    throw new Error('Tidak ada pekerjaan bertag periode (1M/3M/6M/1Y) di jadwal bulan ini, jadi tidak ada yang bisa diisi.');
  }

  const tpl = await muatTemplateEcs3(buffer);
  const plan = susunIsian(pekerjaan, tpl.skema, new Set(tpl.kolomHari.keys()));
  // Dua berkas dari satu penyusunan. Ditulis berurutan karena memakai workbook yang sama.
  const prepared = await tulisEcs3(tpl, plan, { sertakanCompleted: false });
  const completed = await tulisEcs3(tpl, plan, { sertakanCompleted: true });

  const kunjungan = Object.entries(plan.kunjungan)
    .map(([kat, v]) => ({ kat, label: KATEGORI_LABEL[kat] || kat, ...v }))
    .sort((a, b) => b.jadwal - a.jadwal);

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
      peringatan: [...pBaca, ...plan.peringatan],
    },
  };
}
