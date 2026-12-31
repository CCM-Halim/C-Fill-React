import test from 'node:test';
import assert from 'node:assert/strict';
import { isoTanggal, hariDariIso } from '../src/lib/pilihTanggal.js';

test('isoTanggal membentuk nilai date picker dalam bulan tujuan', () => {
  assert.equal(isoTanggal(0, 2027, 1), '2027-01-01');
  assert.equal(isoTanggal(0, 2027, 31), '2027-01-31');
  assert.equal(isoTanggal(1, 2027, 31), '2027-02-28');
  assert.equal(isoTanggal(1, 2028, 31), '2028-02-29');
});

test('hariDariIso hanya menerima tanggal bulan/tahun tujuan', () => {
  assert.equal(hariDariIso('2027-01-15', 0, 2027), 15);
  assert.equal(hariDariIso('2027-02-15', 0, 2027), null);
  assert.equal(hariDariIso('2026-01-15', 0, 2027), null);
  assert.equal(hariDariIso('', 0, 2027), null);
  assert.equal(hariDariIso('2027-02-30', 1, 2027), null);
});
