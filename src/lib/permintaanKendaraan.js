/**
 * Permintaan Kendaraan: fungsi murni untuk teks chat permintaan kendaraan
 * dan data formulir PDF "Formulir Permohonan Kendaraan Operasional".
 * Format mengikuti contoh pengguna (chat + PDF 21 Desember 2026).
 */

export const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/** Pilihan keberangkatan (dropdown): hanya dua stasiun ini. */
export const PILIHAN_KEBERANGKATAN = ['Stasiun Halim', 'Stasiun Karawang'];

/** Normalisasi nilai keberangkatan lama ('Halim') ke pilihan dropdown. */
export function normalisasiKeberangkatan(nilai) {
  const v = String(nilai || '').trim().toLowerCase();
  if (v.includes('karawang')) return 'Stasiun Karawang';
  return 'Stasiun Halim';
}

/** Isian bawaan dari contoh pengguna; semua bisa diubah di halaman. */
export const ISIAN_BAWAAN = {
  nomorUrut: '06',
  kendaraan: [
    { jenis: 'elf', jumlah: 1 },
    { jenis: 'suv', jumlah: 1 },
  ],
  tanggal: '2026-12-21',
  jamMulai: '08:00',
  sampaiSelesai: true,
  jamSelesai: '',
  agenda: [
    'Perawatan Peralatan Telekomunikasi',
    'Training Peserta Batch 5 Telekomunikasi',
  ],
  tujuan: 'K4',
  peserta: 20,
  berangkatDari: 'Stasiun Halim',
  picNama: 'Dandy Puji S.',
  picTelepon: '+6283851703239',
  kotaSurat: 'Jakarta',
  tanggalSurat: '2026-12-21',
  departemen: 'Departemen Fixed Assets',
  penandatangan: 'Ahmad Ramali D.',
  jabatan: 'Manager Communication Technology',
  sertakanTandaTangan: true,
};

const SATUAN = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan'];

/** Terbilang bahasa Indonesia untuk bilangan bulat 0..999.999.999. */
export function terbilang(n) {
  const x = Math.trunc(Number(n));
  if (!Number.isFinite(x) || x < 0) return '';
  if (x === 0) return 'nol';
  const bawah1000 = (v) => {
    const bagian = [];
    const ratus = Math.floor(v / 100);
    const sisa = v % 100;
    if (ratus === 1) bagian.push('seratus');
    else if (ratus > 1) bagian.push(`${SATUAN[ratus]} ratus`);
    if (sisa > 0) {
      if (sisa < 10) bagian.push(SATUAN[sisa]);
      else if (sisa === 10) bagian.push('sepuluh');
      else if (sisa === 11) bagian.push('sebelas');
      else if (sisa < 20) bagian.push(`${SATUAN[sisa - 10]} belas`);
      else {
        const puluh = Math.floor(sisa / 10);
        const satu = sisa % 10;
        bagian.push(`${SATUAN[puluh]} puluh${satu ? ` ${SATUAN[satu]}` : ''}`);
      }
    }
    return bagian.join(' ');
  };
  const skala = [[1_000_000, 'juta'], [1_000, 'ribu']];
  const bagian = [];
  let sisa = x;
  for (const [nilai, nama] of skala) {
    const v = Math.floor(sisa / nilai);
    if (v > 0) {
      bagian.push(v === 1 && nama === 'ribu' ? 'seribu' : `${bawah1000(v)} ${nama}`);
      sisa %= nilai;
    }
  }
  if (sisa > 0) bagian.push(bawah1000(sisa));
  return bagian.join(' ');
}

/** '2026-12-21' -> Date lokal (tanpa geser zona waktu). */
export function parseTanggalIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** '2026-12-21' -> 'Senin, 21 Desember 2026' */
export function formatHariTanggal(iso) {
  const d = parseTanggalIso(iso);
  if (!d) return '';
  return `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`;
}

/** '2026-12-21' -> '21 Desember 2026' */
export function formatTanggal(iso) {
  const d = parseTanggalIso(iso);
  if (!d) return '';
  return `${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`;
}

/** '08:00' -> '08.00' (gaya chat); PDF memakai '08:00'. */
export const jamTitik = (jam) => String(jam || '').trim().replace(':', '.');

export function totalUnit(kendaraan) {
  return (kendaraan || []).reduce((s, k) => s + (Math.max(0, Math.trunc(Number(k.jumlah) || 0))), 0);
}

/** 'elf dan suv' / '2 elf dan 1 suv' bila jumlah per jenis > 1. */
export function ringkasanJenis(kendaraan) {
  const daftar = (kendaraan || [])
    .map((k) => ({ jenis: String(k.jenis || '').trim(), jumlah: Math.max(0, Math.trunc(Number(k.jumlah) || 0)) }))
    .filter((k) => k.jenis && k.jumlah > 0);
  const teks = daftar.map((k) => (k.jumlah > 1 ? `${k.jumlah} ${k.jenis}` : k.jenis));
  if (teks.length <= 1) return teks[0] || '';
  return `${teks.slice(0, -1).join(', ')} dan ${teks[teks.length - 1]}`;
}

export function teksPeserta(peserta) {
  const n = Math.max(0, Math.trunc(Number(peserta) || 0));
  return `${n} (${terbilang(n)}) orang personil`;
}

export function teksDurasiChat(isian) {
  const mulai = jamTitik(isian.jamMulai);
  const selesai = isian.sampaiSelesai || !isian.jamSelesai ? 'selesai' : jamTitik(isian.jamSelesai);
  return `Pukul ${mulai} WIB - ${selesai}`;
}

export function teksJamPdf(isian) {
  const mulai = String(isian.jamMulai || '').trim();
  const selesai = isian.sampaiSelesai || !isian.jamSelesai ? 'Selesai' : String(isian.jamSelesai).trim();
  return `${mulai} - ${selesai}`;
}

/** Teks chat permintaan kendaraan, format persis contoh pengguna. */
export function buatTeksChat(isian) {
  const agenda = (isian.agenda || []).map((a) => String(a || '').trim()).filter(Boolean);
  const baris = [
    `Jumlah: ${totalUnit(isian.kendaraan)} unit kendaraan (${ringkasanJenis(isian.kendaraan)})`,
    '',
    `Hari/Tanggal: ${formatHariTanggal(isian.tanggal)}`,
    `Durasi: ${teksDurasiChat(isian)}`,
    'Agenda:',
    ...agenda.map((a, i) => `${i + 1}. ${a}`),
    '',
    `Tujuan: ${String(isian.tujuan || '').trim()}`,
    `Peserta: ${teksPeserta(isian.peserta)}`,
    `Berangkat dari: ${normalisasiKeberangkatan(isian.berangkatDari)}`,
  ];
  return baris.join('\n');
}

/** Baris tabel formulir PDF: label dwibahasa + nilai. */
export function buatBarisPdf(isian) {
  const agenda = (isian.agenda || []).map((a) => String(a || '').trim()).filter(Boolean);
  const telepon = String(isian.picTelepon || '').trim();
  return [
    { label: ['Hari/Tanggal', 'Day /Date'], nilai: [formatHariTanggal(isian.tanggal)] },
    { label: ['Jam Mulai-Selesai', 'Start-Finish Time'], nilai: [teksJamPdf(isian)] },
    { label: ['Tujuan', 'Destination'], nilai: [String(isian.tujuan || '').trim()] },
    { label: ['Berangkat dari', 'Departure from'], nilai: [normalisasiKeberangkatan(isian.berangkatDari)] },
    { label: ['Agenda'], nilai: agenda.map((a, i) => `${i + 1}. ${a}`) },
    { label: ['Daftar Penumpang', 'List of passanger'], nilai: [teksPeserta(isian.peserta)] },
    {
      label: ['Nama dan Nomor', 'Telepon PIC', 'PIC Name and Phone', 'number'],
      nilai: [`${String(isian.picNama || '').trim()}${telepon ? ` (wa.me/${telepon})` : ''}`],
    },
  ];
}

/** '06_Formulir_Kendaraan_Senin_21_Desember_2026.pdf' */
export function namaFilePdf(isian) {
  const d = parseTanggalIso(isian.tanggal);
  const nomor = String(isian.nomorUrut || '').trim().padStart(2, '0');
  if (!d) return `${nomor}_Formulir_Kendaraan.pdf`;
  return `${nomor}_Formulir_Kendaraan_${HARI_ID[d.getDay()]}_${d.getDate()}_${BULAN_ID[d.getMonth()]}_${d.getFullYear()}.pdf`;
}
