/**
 * Generator PDF Formulir Permohonan Kendaraan Operasional (1 halaman A4),
 * meniru tata letak contoh pengguna: logo KCIC, judul serif, kotak isi
 * dwibahasa huruf mono, tabel label:nilai, tanda tangan kanan bawah.
 * Ditulis manual tanpa dependensi baru (font standar PDF: Times & Courier,
 * gambar JPEG logo/tanda tangan disematkan apa adanya).
 */
import { buatBarisPdf, formatTanggal } from './permintaanKendaraan.js';

const LEBAR = 595.28; // A4 pt
const TINGGI = 841.89;

const esc = (s) => String(s ?? '')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

// Lebar Courier: 0.6em per karakter. Times didekati untuk judul terpusat.
const lebarMono = (s, ukuran) => s.length * ukuran * 0.6;
const lebarTimes = (s, ukuran) => s.length * ukuran * 0.5;

function bungkus(teks, maksKarakter) {
  const kata = String(teks || '').split(/\s+/).filter(Boolean);
  const baris = [];
  let kini = '';
  for (const k of kata) {
    if (kini && (kini.length + 1 + k.length) > maksKarakter) { baris.push(kini); kini = k; }
    else kini = kini ? `${kini} ${k}` : k;
    while (kini.length > maksKarakter) { baris.push(kini.slice(0, maksKarakter)); kini = kini.slice(maksKarakter); }
  }
  if (kini) baris.push(kini);
  return baris.length ? baris : [''];
}

/**
 * @param {object} isian isian formulir (lihat ISIAN_BAWAAN)
 * @param {{logo?: Uint8Array, tandaTangan?: Uint8Array}} gambar JPEG mentah
 * @returns {Uint8Array} byte PDF
 */
export function buatPdfKendaraan(isian, gambar = {}) {
  const ops = [];
  const teks = (x, yDariAtas, font, ukuran, s) => {
    ops.push(`BT /${font} ${ukuran} Tf ${x.toFixed(1)} ${(TINGGI - yDariAtas).toFixed(1)} Td (${esc(s)}) Tj ET`);
  };
  const teksTengah = (yDariAtas, font, ukuran, s, lebarFn) => {
    teks((LEBAR - lebarFn(s, ukuran)) / 2, yDariAtas, font, ukuran, s);
  };
  const garis = (x1, y1, x2, y2) => {
    ops.push(`${x1} ${(TINGGI - y1).toFixed(1)} m ${x2} ${(TINGGI - y2).toFixed(1)} l S`);
  };
  const kotak = (x, y, w, h) => {
    ops.push(`${x} ${(TINGGI - y - h).toFixed(1)} ${w} ${h} re S`);
  };
  const gambarDi = (nama, x, yDariAtas, w, h) => {
    ops.push(`q ${w} 0 0 ${h} ${x} ${(TINGGI - yDariAtas - h).toFixed(1)} cm /${nama} Do Q`);
  };

  ops.push('0.7 w 0 G');

  // Kepala: logo terpusat agak kiri + www.kcic.co.id kanan.
  if (gambar.logo) gambarDi('Logo', 205, 52, 185, 86);
  teks(497, 118, 'F4', 9, 'www.kcic.co.id');

  // Judul.
  teksTengah(152, 'F1', 13.5, 'FORMULIR PERMOHONAN KENDARAAN OPERASIONAL', lebarTimes);
  teksTengah(168, 'F2', 11.5, 'OPERATIONAL VEHICLE APPLICATION FORM', lebarTimes);

  // Kotak isi.
  const KIRI = 49; const KANAN = 548; const ATAS = 182;
  const isiX = KIRI + 8;
  let y = ATAS + 20;
  const barisMono = (s, miring = false) => { teks(isiX, y, miring ? 'F5' : 'F3', 10, s); y += 14; };

  barisMono('Kepada GM General Affair');
  barisMono('To General Manager of General Affair', true);
  y += 14;
  barisMono('Dengan Hormat.');
  barisMono('With Respect,', true);
  y += 14;
  barisMono('Bersama dengan ini kami mengajukan permohonan Kendaraan Operasional untuk');
  barisMono('kebutuhan sebagai berikut:');
  barisMono('We hereby submit Operational Vehicle Application for the following purpose:', true);
  y += 8;

  // Tabel.
  const T_KIRI = 62; const T_KANAN = 535; const T_LABEL = 176; const T_NILAI = 195;
  const maksNilai = Math.floor((T_KANAN - T_NILAI - 8) / (10 * 0.6));
  const maksLabel = Math.floor((T_LABEL - T_KIRI - 8) / (10 * 0.6));
  let tabelY = y;
  for (const baris of buatBarisPdf(isian)) {
    const labelBaris = baris.label.flatMap((l, i) => bungkus(l, maksLabel).map((t) => ({ t, miring: i > 0 })));
    const nilaiBaris = baris.nilai.flatMap((n) => bungkus(n, maksNilai));
    const tinggi = Math.max(38, Math.max(labelBaris.length, nilaiBaris.length) * 14 + 16);
    kotak(T_KIRI, tabelY, T_KANAN - T_KIRI, tinggi);
    garis(T_LABEL, tabelY, T_LABEL, tabelY + tinggi);
    garis(T_NILAI, tabelY, T_NILAI, tabelY + tinggi);
    labelBaris.forEach((l, i) => teks(T_KIRI + 6, tabelY + 17 + i * 14, l.miring ? 'F5' : 'F3', 10, l.t));
    teks(T_LABEL + 6, tabelY + 17, 'F3', 10, ':');
    nilaiBaris.forEach((n, i) => teks(T_NILAI + 6, tabelY + 17 + i * 14, 'F3', 10, n));
    tabelY += tinggi;
  }
  const bawahKotak = tabelY + 12;
  kotak(KIRI, ATAS, KANAN - KIRI, bawahKotak - ATAS);

  // Tanda tangan kanan bawah.
  const kananX = 548;
  const kanan = (yy, s) => teks(kananX - lebarMono(s, 10), yy, 'F3', 10, s);
  let sy = bawahKotak + 30;
  kanan(sy, `${isian.kotaSurat || 'Jakarta'}, ${formatTanggal(isian.tanggalSurat || isian.tanggal)}`);
  sy += 14;
  kanan(sy, isian.departemen || '');
  if (isian.sertakanTandaTangan && gambar.tandaTangan) {
    gambarDi('Ttd', 452, sy + 8, 82, 53);
    sy += 72;
  } else {
    sy += 62;
  }
  kanan(sy, isian.penandatangan || '');
  sy += 14;
  kanan(sy, isian.jabatan || '');

  return rakitPdf(ops.join('\n'), gambar);
}

function rakitPdf(isi, gambar) {
  const enc = new TextEncoder();
  const objek = []; // {isi: string|Uint8Array}
  const tambah = (v) => { objek.push(v); return objek.length; };

  // Nomor objek disiapkan dulu: 1 katalog, 2 halaman, 3 isi, 4-8 font, 9-10 gambar.
  const font = {
    F1: 'Times-Bold', F2: 'Times-Italic', F3: 'Courier', F4: 'Times-Roman', F5: 'Courier-Oblique',
  };
  const sumberFont = Object.keys(font).map((k, i) => `/${k} ${4 + i} 0 R`).join(' ');
  let sumberGambar = '';
  if (gambar.logo) sumberGambar += '/Logo 9 0 R ';
  if (gambar.tandaTangan) sumberGambar += '/Ttd 10 0 R ';

  tambah('<< /Type /Catalog /Pages 2 0 R >>');
  tambah('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  // Halaman sebenarnya objek 3 diganti di bawah; isi jadi objek 11.
  objek[2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${LEBAR} ${TINGGI}] `
    + `/Resources << /Font << ${sumberFont} >> /XObject << ${sumberGambar}>> >> /Contents 11 0 R >>`;
  for (const nama of Object.values(font)) {
    tambah(`<< /Type /Font /Subtype /Type1 /BaseFont /${nama} /Encoding /WinAnsiEncoding >>`);
  }
  // Objek 9 & 10: gambar (atau kosong bila tidak ada).
  const objekGambar = (data, w, h) => (data
    ? { kamus: `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>`, data }
    : '<< >>');
  tambah(objekGambar(gambar.logo, 340, 159));
  tambah(objekGambar(gambar.tandaTangan, 245, 159));
  tambah({ kamus: `<< /Length ${enc.encode(isi).length} >>`, data: enc.encode(isi) });

  const bagian = [enc.encode('%PDF-1.4\n')];
  const offset = [];
  let posisi = bagian[0].length;
  objek.forEach((o, i) => {
    offset.push(posisi);
    const kepala = enc.encode(`${i + 1} 0 obj\n`);
    bagian.push(kepala); posisi += kepala.length;
    if (typeof o === 'string') {
      const b = enc.encode(`${o}\nendobj\n`);
      bagian.push(b); posisi += b.length;
    } else {
      const a = enc.encode(`${o.kamus}\nstream\n`);
      const b = enc.encode('\nendstream\nendobj\n');
      bagian.push(a, o.data, b);
      posisi += a.length + o.data.length + b.length;
    }
  });
  const xrefPos = posisi;
  let xref = `xref\n0 ${objek.length + 1}\n0000000000 65535 f \n`;
  for (const o of offset) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objek.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  bagian.push(enc.encode(xref));

  const total = bagian.reduce((s, b) => s + b.length, 0);
  const hasil = new Uint8Array(total);
  let p = 0;
  for (const b of bagian) { hasil.set(b, p); p += b.length; }
  return hasil;
}
