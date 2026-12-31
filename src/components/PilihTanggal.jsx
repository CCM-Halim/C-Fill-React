import React from 'react';
import { jumlahHari } from '../lib/jadwalShift';
import { isoTanggal, hariDariIso } from '../lib/pilihTanggal';

/**
 * Isian tanggal kalender native: diketuk langsung membuka kalender HP,
 * dibatasi bulan+tahun tujuan. Nilai yang dipertukarkan tetap nomor hari
 * dalam bulan itu, sama seperti isian angka sebelumnya.
 */
export default function PilihTanggal({ bulan, tahun, hari, onChange, disabled, id, label }) {
  const min = isoTanggal(bulan, tahun, 1);
  const max = isoTanggal(bulan, tahun, jumlahHari(bulan, tahun));
  return (
    <input
      id={id}
      className="input"
      type="date"
      min={min}
      max={max}
      value={hari ? isoTanggal(bulan, tahun, hari) : ''}
      disabled={disabled}
      aria-label={label || 'Pilih tanggal'}
      style={{ minHeight: 48, minWidth: 150, fontSize: 16, padding: '10px 12px' }}
      onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* kalender bawaan tetap terbuka */ } }}
      onChange={(e) => {
        const h = hariDariIso(e.target.value, bulan, tahun);
        if (h) onChange(h);
      }}
    />
  );
}
