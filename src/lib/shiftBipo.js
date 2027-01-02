/**
 * shiftBipo.js — logika murni (tanpa jaringan) untuk sheet "Shift BIPO":
 * siapa yang bertugas pada shift tertentu di tanggal tertentu.
 *
 * Tata letak sheet: baris header berisi tanggal "01/11", "02/11", ... ; di bawahnya
 * satu baris per orang dengan kode shift per tanggal. Kolom nama dicari dari
 * header "Nama" karena dua layout sama-sama dipakai: contoh September 2026
 * nama di kolom B (NIP C, kontak D, tanggal mulai E), sedangkan hasil
 * generate Jadwal Shift nama di kolom C (NIP D, kontak E, tanggal mulai F).
 *   P = Pagi (08:00-16:00)   S = Siang (16:00-22:00)   M = Malam (22:00-08:00)
 *   L = Libur, C = Cuti, kosong/lainnya = tidak bertugas.
 *   "PM" (muncul di baris sebagian orang) dianggap Pagi + Malam.
 * Barisnya tidak dihitung tetap: header dicari, daftar nama berhenti di baris
 * tanpa nama (ringkasan "Shift Malam/Siang/Pagi/Libur" ada di kolom C, kolom B kosong).
 */

export const SHIFT_LIST = [
  { kode: 'pagi',  label: 'Pagi',  jam: '08:00–16:00' },
  { kode: 'siang', label: 'Siang', jam: '16:00–22:00' },
  { kode: 'malam', label: 'Malam', jam: '22:00–08:00' },
];

/**
 * Shift yang sedang berjalan di waktu `now`, dan tanggal (kolom sheet) yang
 * dipakai tiap shift. Shift malam yang dimulai 22:00 kemarin masih berjalan
 * sampai 08:00, jadi pukul 00:00–07:59 shift malam memakai kolom KEMARIN.
 */
export function shiftSekarang(now) {
  const jam = now.getHours();
  const kemarin = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const hariIni = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const aktif = jam >= 8 && jam < 16 ? 'pagi' : jam >= 16 && jam < 22 ? 'siang' : 'malam';
  return {
    aktif,
    tanggal: { pagi: hariIni, siang: hariIni, malam: jam < 8 ? kemarin : hariIni },
  };
}

/** Kode sel -> daftar shift yang dikerjakan. */
export function kodeKeShift(kode) {
  const k = String(kode || '').trim().toUpperCase();
  if (k === 'PM') return ['pagi', 'malam'];
  if (k === 'P') return ['pagi'];
  if (k === 'S') return ['siang'];
  if (k === 'M') return ['malam'];
  return [];
}

function cocokTanggal(sel, hari, bulan) {
  const teks = String(sel || '').trim();
  const m = teks.match(/^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\D|$)/);
  if (m) return Number(m[1]) === hari && Number(m[2]) === bulan;
  const iso = teks.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})/);
  return !!iso && Number(iso[3]) === hari && Number(iso[2]) === bulan;
}

function selTanggal(sel) {
  const teks = String(sel || '').trim();
  return /^\d{1,2}\s*[\/\-.]\s*\d{1,2}(?:\D|$)/.test(teks)
    || /^20\d{2}-\d{1,2}-\d{1,2}/.test(teks);
}

/**
 * Peta layout Shift BIPO dari rows mentah: baris header tanggal + kolom nama.
 * Diekspor supaya hitungKehadiran laporan bulanan memakai aturan yang sama.
 */
export function petaShiftBipoRows(rows) {
  let hdr = -1;
  let kolomNama = 1;
  for (let r = 0; r < (rows || []).length && hdr < 0; r++) {
    const row = rows[r] || [];
    const adaTanggal = row.filter(selTanggal).length;
    if (adaTanggal >= 10) {
      hdr = r;
      const k = row.findIndex((c) => /^nama$/i.test(String(c || '').trim()));
      if (k >= 0) kolomNama = k;
    }
  }
  return { hdr, kolomNama };
}

export function labelTotalShiftBipo(nama) {
  return /^(shift\s+(malam|siang|pagi)|libur)\b/i.test(String(nama || '').trim());
}

/**
 * rows: hasil baca range (array of array, mulai kolom A).
 * Return { nama: string[], orang: [{nama, nip, kontak}] } untuk shift & tanggal itu, atau { error } kalau tata letak tak dikenali.
 */
export function personilPadaShift(rows, tanggal, shift) {
  const hari = tanggal.getDate();
  const bulan = tanggal.getMonth() + 1;

  const { hdr, kolomNama } = petaShiftBipoRows(rows);
  const kol = hdr < 0 ? -1 : (rows[hdr] || []).findIndex((c) => cocokTanggal(c, hari, bulan));
  if (hdr < 0) return { error: 'Baris tanggal tidak ditemukan di sheet Shift BIPO.' };
  if (kol < 0) return { error: `Tanggal ${String(hari).padStart(2, '0')}/${String(bulan).padStart(2, '0')} tidak ada di sheet Shift BIPO.` };

  const nama = [];
  const orang = [];
  for (let r = hdr + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const n = String(row[kolomNama] || '').trim();
    if (!n || labelTotalShiftBipo(n)) break;
    if (kodeKeShift(row[kol]).includes(shift)) {
      nama.push(n);
      // NIP dan kontak selalu dua kolom sesudah nama pada kedua layout.
      orang.push({
        nama: n,
        nip: String(row[kolomNama + 1] || '').trim(),
        kontak: String(row[kolomNama + 2] || '').trim(),
      });
    }
  }
  return { nama, orang };
}

/** Normalisasi nama untuk mencocokkan dengan nama file: huruf kecil, tanpa ekstensi/spasi/tanda baca. */
export function normNama(s) {
  return String(s || '').toLowerCase().replace(/\.(pdf|jpe?g|png|webp|heic)$/i, '').replace(/[^a-z0-9]+/g, '');
}

/** Cocokkan nama di sheet dengan daftar file smartcard. Persis dulu, lalu awalan unik. */
export function cocokkanFoto(nama, files) {
  const n = normNama(nama);
  if (!n) return null;
  const persis = files.find((f) => normNama(f.name) === n);
  if (persis) return persis;
  const awalan = files.filter((f) => {
    const fn = normNama(f.name);
    return fn.startsWith(n) || n.startsWith(fn);
  });
  return awalan.length === 1 ? awalan[0] : null;
}
