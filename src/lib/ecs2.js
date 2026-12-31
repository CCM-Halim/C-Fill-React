/**
 * ecs2.js — logika murni membaca ECS2 (rencana pekerjaan tahunan) dan
 * menurunkan daftar item ECS3 (rencana + realisasi bulanan) darinya.
 *
 * ECS2 mengatur pekerjaan triwulan ke atas. Baris "Maintenance bulanan"
 * di ECS3 TIDAK berasal dari ECS2 dan dipertahankan terpisah dari template.
 *
 * Pemetaan kolom ECS2 -> ECS3 (dikonfirmasi user 31 Des 2026):
 *   C ECS3 = Equipment Location ECS2
 *   D ECS3 = Description ECS2
 *   E ECS3 = Work Content ECS2   (item utama pekerjaan suatu sistem)
 *   F ECS3 = Unit ECS2
 *   G ECS3 = Annual Frequency ECS2
 *   H ECS3 = kuantitas rencana bulan itu (kolom bulan 1-12 di ECS2)
 * Kolom I dan seterusnya tetap format ECS3 (Scheduled/Completed, tanggal, Total).
 *
 * Item dibaca sebagai kesatuan lokasi + description + work content:
 * work content yang sama di lokasi berbeda adalah item berbeda, dan tidak
 * semua lokasi punya description/work content yang sama.
 *
 * Parser umum: kolom dideteksi dari teks header, nilai sel gabungan
 * (location/description) dibawa ke baris lanjutan, baris tanda tangan
 * dilewati. Nomor baris item tidak di-hardcode.
 */

const norm = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Frekuensi ECS2 -> kunci tag jadwal kunjungan. 2/3 Years tidak punya tag. */
export function kunciFrekuensiEcs2(teks) {
  const t = norm(teks);
  if (t === 'triwulan' || t === 'quarterly' || t === '3m') return '3M';
  if (t === 'half year' || t === 'half-year' || t === '6m') return '6M';
  if (t === 'year' || t === 'yearly' || t === 'annual' || t === '1y') return '1Y';
  if (/^2\s*years?$/.test(t)) return '2Y';
  if (/^3\s*years?$/.test(t)) return '3Y';
  if (t === 'monthly' || t === 'bulanan' || t === '1m') return '1M';
  return null;
}

/**
 * Blok lokasi ECS3 dari teks Equipment Location ECS2 (baris pertama).
 * Sama dengan blok yang dipakai kategoriLokasi() untuk Jadwal Kunjungan MR,
 * supaya tag 3M/6M/1Y di jadwal mengisi item ECS2 di blok yang sama.
 */
export function blokLokasiEcs2(lokasi) {
  const t = String(lokasi || '').split('\n')[0].trim().toLowerCase();
  if (/^station signal tower/.test(t)) return 'signal';
  if (/^station building/.test(t)) return 'building';
  if (/^base station/.test(t)) return 'base_relay';
  if (/^repeater/.test(t)) return 'repeater';
  if (/^power station booth/.test(t)) return 'power';
  if (/^in-tube/.test(t)) return 'intube';
  return null;
}

const LABEL_KOLOM = [
  ['category', /^category$/],
  ['sn', /^s\/?n$|^no\.?$/],
  ['location', /equipment location|^location$/],
  ['description', /^description$/],
  ['workContent', /work content/],
  ['unit', /^unit$/],
  ['totalNumber', /total number/],
  ['annualQty', /annual schedule quantity/],
  ['frequency', /annual frequency|^frequency$/],
];

function angka(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(String(v ?? '').replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
}

const TANDA_TANGAN = /^(reviewer|prepare by|prepared by|acknowledge|approval|approved by)\b/;

/**
 * Baca item ECS2 dari grid nilai sheet (array baris, tiap baris array nilai
 * sel; indeks 0 = kolom A). Return { items, peringatan, barisHeader }.
 * Item: { baris, category, sn, location, description, workContent, unit,
 *         totalNumber, annualQty, frequency, freqKey, blok, months[12] }
 * months[0] = kuantitas rencana Januari, dst.
 */
export function bacaEcs2(grid) {
  const rows = Array.isArray(grid) ? grid : [];
  let headerRow = -1;
  let kolom = null;
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const peta = {};
    (rows[r] || []).forEach((v, c) => {
      const t = norm(v);
      if (!t) return;
      for (const [nama, pola] of LABEL_KOLOM) {
        if (peta[nama] === undefined && pola.test(t)) peta[nama] = c;
      }
    });
    if (peta.location !== undefined && peta.workContent !== undefined) {
      headerRow = r;
      kolom = peta;
      break;
    }
  }
  if (headerRow < 0) {
    throw new Error(
      'File ECS2 tidak dikenali: header "Equipment Location" dan "Work Content" tidak ditemukan ' +
      'di 25 baris pertama sheet. Pastikan file yang diupload adalah ECS2 (Annual Schedule).'
    );
  }

  // Kolom bulan 1-12: baris di sekitar header yang berisi angka 1..12 berurutan.
  let kolomBulan = null;
  let barisBulan = headerRow;
  for (let r = headerRow; r <= Math.min(rows.length - 1, headerRow + 4); r++) {
    const peta = new Map();
    (rows[r] || []).forEach((v, c) => {
      const n = angka(v);
      if (Number.isInteger(n) && n >= 1 && n <= 12 && String(v).trim() !== '' && !peta.has(n)) peta.set(n, c);
    });
    if (peta.size >= 12) { kolomBulan = peta; barisBulan = r; break; }
    if (!kolomBulan || peta.size > kolomBulan.size) { kolomBulan = peta; barisBulan = r; }
  }
  if (!kolomBulan || kolomBulan.size < 12) {
    throw new Error('File ECS2 tidak dikenali: kolom bulan 1-12 (Monthly maintenance schedule) tidak ditemukan di dekat header.');
  }

  const sel = (r, nama) => (kolom[nama] === undefined ? '' : rows[r]?.[kolom[nama]] ?? '');
  const teks = (r, nama) => String(sel(r, nama) ?? '').trim();

  const items = [];
  const peringatan = [];
  let category = '';
  let location = '';
  let description = '';

  for (let r = barisBulan + 1; r < rows.length; r++) {
    const workContent = teks(r, 'workContent');
    const cat = teks(r, 'category');
    if (TANDA_TANGAN.test(norm(cat)) || TANDA_TANGAN.test(norm(workContent))) {
      if (/^reviewer\b/.test(norm(cat))) break; // blok tanda tangan: selesai
      continue;
    }
    // Header ECS2 digabung vertikal beberapa baris; pembaca Excel mengulang
    // nilai master merge ke baris di bawahnya, jadi baris header berulang
    // ("Work Content" / "Equipment Location") bukan item pekerjaan.
    if (norm(workContent) === 'work content' || norm(teks(r, 'location')) === 'equipment location') continue;
    if (cat) category = cat;
    const locBaru = teks(r, 'location');
    const descBaru = teks(r, 'description');
    if (locBaru && locBaru !== location) {
      location = locBaru;
      description = descBaru; // lokasi baru: description tidak diwarisi dari lokasi lama
    } else if (descBaru) {
      description = descBaru;
    }
    if (!workContent || norm(workContent) === 'quantity') continue;

    const months = Array.from({ length: 12 }, (_, m) => angka(rows[r]?.[kolomBulan.get(m + 1)]));
    const frequency = teks(r, 'frequency');
    const item = {
      baris: r + 1,
      category,
      sn: sel(r, 'sn') === '' ? null : sel(r, 'sn'),
      location,
      description,
      workContent,
      unit: teks(r, 'unit'),
      totalNumber: angka(sel(r, 'totalNumber')),
      annualQty: angka(sel(r, 'annualQty')),
      frequency,
      freqKey: kunciFrekuensiEcs2(frequency),
      blok: blokLokasiEcs2(location),
      months,
    };
    if (!item.location) {
      peringatan.push({ jenis: 'ecs2-lokasi', baris: item.baris, pesan: `ECS2 baris ${item.baris}: Equipment Location kosong, item "${workContent.slice(0, 60)}" tetap dimasukkan tapi blok lokasinya tidak dikenal.` });
    } else if (!item.blok) {
      peringatan.push({ jenis: 'ecs2-blok', baris: item.baris, pesan: `ECS2 baris ${item.baris}: lokasi "${item.location.split('\n')[0]}" tidak dikenal bloknya, item tampil di ECS3 tapi tidak terisi otomatis dari Jadwal Kunjungan MR.` });
    }
    if (!item.freqKey) {
      peringatan.push({ jenis: 'ecs2-frekuensi', baris: item.baris, pesan: `ECS2 baris ${item.baris} (${item.description || '-'}): Annual Frequency "${frequency || '(kosong)'}" tidak dikenal, item tampil di bulan terjadwalnya tapi tidak terisi otomatis dari tag jadwal.` });
    }
    items.push(item);
  }

  if (items.length === 0) {
    throw new Error('File ECS2 terbaca headernya, tapi tidak ada item pekerjaan (Work Content) di bawahnya.');
  }
  return { items, peringatan, barisHeader: headerRow + 1 };
}

/**
 * Item ECS2 yang terjadwal pada bulan itu (kuantitas bulan itu > 0),
 * urut sesuai urutan ECS2. bulan = 0 (Januari) .. 11 (Desember).
 * Tiap item ditambah qtyBulan = kuantitas rencana bulan itu (kolom H ECS3).
 */
export function itemEcs2Bulan(items, bulan) {
  return (items || [])
    .filter((i) => (i.months?.[bulan] || 0) > 0)
    .map((i) => ({ ...i, qtyBulan: i.months[bulan], terjadwal: true }));
}

/**
 * SEMUA item ECS2 tahun itu untuk ECS3 bulan tersebut, urut ECS2.
 * Aturan user 31 Des 2026: lokasi/item yang tidak ada pekerjaan bulan itu
 * tetap tampil di hasil generate (kolom B-G terisi), hanya kolom H sampai
 * terakhir yang dikosongi. Item terjadwal (qtyBulan > 0) seperti sebelumnya.
 * Tiap item ditambah qtyBulan dan terjadwal (qtyBulan > 0).
 */
export function itemEcs2SemuaBulan(items, bulan) {
  return (items || []).map((i) => {
    const qtyBulan = i.months?.[bulan] || 0;
    return { ...i, qtyBulan, terjadwal: qtyBulan > 0 };
  });
}

/** Nama file acuan ECS2 per tahun di penyimpanan. */
export function namaFileEcs2(tahun) {
  return `ECS2-${tahun}.xlsx`;
}

/** Tahun dari nama file acuan ECS2-2027.xlsx, atau null. */
export function tahunDariNamaEcs2(nama) {
  const m = /^ECS2-(\d{4})\.xlsx$/i.exec(String(nama || '').trim());
  return m ? Number(m[1]) : null;
}
