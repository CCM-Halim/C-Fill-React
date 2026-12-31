import { jumlahHari } from './jadwalShift.js';

/** Nilai ISO yyyy-mm-dd untuk hari dalam bulan/tahun tujuan. */
export function isoTanggal(bulan, tahun, hari) {
  const h = Math.max(1, Math.min(jumlahHari(bulan, tahun), Number(hari) || 1));
  return `${tahun}-${String(bulan + 1).padStart(2, '0')}-${String(h).padStart(2, '0')}`;
}

/** Hari dari nilai date picker, hanya bila bulan/tahunnya sama dengan tujuan. */
export function hariDariIso(nilai, bulan, tahun) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(nilai || ''));
  if (!m) return null;
  if (Number(m[1]) !== tahun || Number(m[2]) !== bulan + 1) return null;
  const hari = Number(m[3]);
  return hari >= 1 && hari <= jumlahHari(bulan, tahun) ? hari : null;
}
