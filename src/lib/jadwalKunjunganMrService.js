/**
 * jadwalKunjunganMrService.js — konteks + generate Jadwal Kunjungan MR.
 * Sumber data sama persis fitur lain: ECS2 acuan tersimpan per tahun
 * (ecs3Service.ambilEcs2), acuan jadwal shift bulan tujuan
 * (jadwalShiftService.ambilAcuanShift), Log Gangguan yang sama dengan
 * Dashboard/Laporan Bulanan (cfillService.getAllLogGangguan).
 */
import { ambilEcs2 } from './ecs3Service';
import { catatLogReports } from './dataBersamaService';
import { bacaEcs2Buffer } from './ecs2Excel';
import { ambilAcuanShift } from './jadwalShiftService';
import { bacaAcuanShift } from './jadwalShiftExcel';
import { getAllLogGangguan } from './cfillService';
import { STATUS } from './gangguanLog';
import {
  BULAN_MR, daftarLokasiMr, susunJadwalMr, namaFileJadwalMr,
} from './jadwalKunjunganMr';
import { tulisJadwalMr } from './jadwalKunjunganMrExcel';

/**
 * Muat konteks bulan tujuan. ECS2/shift yang belum ada dilaporkan sebagai
 * status (bukan error) supaya halaman menampilkan pesan jelas; log
 * gangguan gagal dibaca dicatat peringatan, H bisa diisi manual.
 */
export async function muatKonteksJadwalMr(bulan, tahun) {
  const peringatan = [];
  const [ecs2Buffer, shiftBuffer, log] = await Promise.all([
    ambilEcs2(tahun).catch(() => null),
    ambilAcuanShift(bulan, tahun).catch(() => null),
    getAllLogGangguan().catch((e) => ({ available: false, reason: e.message || String(e) })),
  ]);

  let ecs2Items = [];
  if (ecs2Buffer) {
    const hasil = await bacaEcs2Buffer(ecs2Buffer);
    ecs2Items = hasil.items;
  }
  let personilShift = [];
  if (shiftBuffer) {
    const acuan = await bacaAcuanShift(shiftBuffer);
    personilShift = acuan.personilReguler.map((p) => ({ nama: p.nama, pola: p.polaSebelumnya }));
  }
  let gangguan = [];
  if (log?.available) {
    gangguan = log.items || [];
    if (log.gagalDibaca?.length) peringatan.push(`Tab Log Gangguan gagal dibaca: ${log.gagalDibaca.join('; ')}`);
  } else {
    peringatan.push(`Log Gangguan tidak tersedia (${log?.reason || 'tidak diketahui'}), kolom H Temuan hanya dari isian manual.`);
  }

  return {
    bulan, tahun,
    ecs2Ada: Boolean(ecs2Buffer),
    shiftAda: Boolean(shiftBuffer),
    ecs2Items, personilShift, gangguan, shiftBuffer,
    lokasi: daftarLokasiMr(ecs2Items),
    gangguanOpen: gangguan.filter((g) => g.status === STATUS.OPEN).length,
    peringatan,
  };
}

/** Generate workbook dari baris B-D susunan admin + konteks termuat. */
export async function buatJadwalKunjunganMr({ bulan, tahun, masukan, konteks }) {
  if (!konteks?.ecs2Ada) {
    throw new Error(
      `Acuan ECS2 tahun ${tahun} belum ada. Upload dulu ECS2 ${tahun} di halaman ECS-3 `
      + `(menu "Acuan ECS2 per Tahun"), baru Jadwal Kunjungan MR ${BULAN_MR[bulan]} ${tahun} bisa digenerate.`
    );
  }
  if (!konteks?.shiftAda) {
    throw new Error(
      `Acuan Shift ${BULAN_MR[bulan]} ${tahun} belum ada. Generate dulu jadwal shift `
      + `${BULAN_MR[bulan]} ${tahun} di menu Jadwal Shift, baru PIC Checksheet bisa diisi dari acuan itu.`
    );
  }
  const { baris, ringkasan, peringatan } = susunJadwalMr(masukan, {
    bulan,
    ecs2Items: konteks.ecs2Items,
    personilShift: konteks.personilShift,
    gangguan: konteks.gangguan,
  });
  if (!baris.length) throw new Error('Belum ada baris jadwal. Susun dulu tanggal, jam, dan lokasinya.');
  const buffer = await tulisJadwalMr({ bulan, tahun, baris, shiftBuffer: konteks.shiftBuffer });
  await catatLogReports('Jadwal Kunjungan MR', `Generate Jadwal Kunjungan MR ${BULAN_MR[bulan]} ${tahun}`,
    `${namaFileJadwalMr(bulan, tahun)}: ${baris.length} baris kunjungan`);
  return {
    berkas: { buffer, nama: namaFileJadwalMr(bulan, tahun) },
    baris, ringkasan,
    peringatan: [...(konteks.peringatan || []), ...peringatan],
  };
}
