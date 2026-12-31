/**
 * ecs3.js — logika murni (tanpa jaringan, tanpa library Excel) untuk mengisi
 * ECS-3 otomatis dari sheet "Jadwal Kunjungan MR".
 *
 * ALUR
 *   1. bacaPekerjaan(rows, {bulan, tahun})  -> daftar pekerjaan dari jadwal
 *   2. petaTemplate(baris)                  -> peta baris ECS-3 (dibaca dari template)
 *   3. susunIsian(pekerjaan, skema, hari)   -> angka per (baris, tanggal)
 *   Penulisan ke file .xlsx ada di ecs3Excel.js.
 *
 * ATURAN PENGISIAN (sudah divalidasi dengan jadwal Desember 2026)
 *   - Hanya baris jadwal yang kolom E (Kegiatan) berisi tag periode yang dihitung.
 *   - Tanggal kolom ECS-3 = tanggal di kolom B jadwal.
 *   - Scheduled = SEMUA pekerjaan di tanggal itu (Finish + Not Yet).
 *     Completed = hanya yang Status Kegiatan (kolom J) = Finish.
 *   - Tag menentukan baris ECS-3 yang terisi:
 *       1M -> baris "Maintenance bulanan" sesuai jenis lokasi
 *       3M -> semua item "Triwulan" di blok lokasi itu
 *       6M -> semua item "Half Year"
 *       1Y -> semua item "Year"
 *     Item berfrekuensi lain (2 Years, 3 Years, kosong) tidak diisi otomatis.
 *   - Tiap kunjungan dihitung 1 (Set/Point/Tower) per item.
 *
 * PETA KOLOM sheet jadwal (range dibaca mulai kolom B, sama dengan Dashboard):
 *   idx 0 B tanggal   idx 2 D lokasi   idx 3 E kegiatan (tag periode)
 *   idx 7 I realisasi idx 8 J status (Finish / Not Yet)
 */
import { parseTanggalJadwal } from './rencanaKerja.js';
import { parsePeriodTags, isFinished } from './jadwalProgress.js';

export const BULAN_ECS3 = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/**
 * Nama file hasil.
 *   completed (Scheduled + Completed): "ECS 3-CCM Halim Desember 2026.xlsx"
 *   prepared  (hanya Scheduled):       "ECS 3-CCM Halim Desember 2026 Prepared.xlsx"
 */
export function namaFileEcs3(bulanIdx, tahun, jenis = 'completed') {
  const akhiran = jenis === 'prepared' ? ' Prepared' : '';
  return `ECS 3-CCM Halim ${BULAN_ECS3[bulanIdx]} ${tahun}${akhiran}.xlsx`;
}

/** Label jenis lokasi untuk tampilan ringkasan. */
export const KATEGORI_LABEL = {
  signal: 'Station signal tower',
  building: 'Station building',
  bts: 'BTS (base station)',
  relay: 'Relay station',
  power: 'Power station booth',
  repeater: 'Repeater (tunnel)',
  cctv: 'CCTV tunnel (in-tube)',
};

/**
 * Jenis lokasi dari teks kolom D jadwal.
 * Return { kat, blok, bulanan } atau null kalau tak dikenali.
 *   blok    = blok lokasi di ECS-3 (tempat item 3M/6M/1Y)
 *   bulanan = kunci baris "Maintenance bulanan" (null kalau blok itu tak punya)
 */
export function kategoriLokasi(teks) {
  const t = String(teks || '').toLowerCase();
  if (!t.trim()) return null;
  if (t.includes('cctv')) return { kat: 'cctv', blok: 'intube', bulanan: null };
  if (t.includes('tunnel')) return { kat: 'repeater', blok: 'repeater', bulanan: 'repeater' };
  if (t.includes('relay station')) return { kat: 'relay', blok: 'base_relay', bulanan: 'relay' };
  if (t.includes('base station')) return { kat: 'bts', blok: 'base_relay', bulanan: 'bts' };
  // Gedung pemeliharaan Karawang: di template ECS-3 terdaftar di blok base/relay station.
  if (t.includes('maintenance complex')) return { kat: 'bts', blok: 'base_relay', bulanan: 'bts' };
  if (/substation|traction|distribution station|\bat station|20\s?kv/.test(t)) return { kat: 'power', blok: 'power', bulanan: 'power' };
  if (t.includes('signal')) return { kat: 'signal', blok: 'signal', bulanan: 'signal' };
  if (t.includes('station building')) return { kat: 'building', blok: 'building', bulanan: 'building' };
  return null;
}

const TAG_FREKUENSI = { '3M': '3M', '6M': '6M', '1Y': '1Y' };

function frekuensiTemplate(g) {
  const t = String(g || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (t === 'triwulan') return '3M';
  if (t === 'half year') return '6M';
  if (t === 'year') return '1Y';
  return null; // 2 Years, 3 Years, kosong: tidak diisi otomatis
}

const BULANAN_KUNCI = {
  'station signal tower': 'signal',
  'station building': 'building',
  'bts': 'bts',
  'relay station': 'relay',
  'power station booth': 'power',
  'repeater': 'repeater',
};

function kunciBlok(c) {
  const t = String(c || '').split('\n')[0].trim().toLowerCase();
  if (/^station signal tower/.test(t)) return 'signal';
  if (/^station building/.test(t)) return 'building';
  if (/^base station/.test(t)) return 'base_relay';
  if (/^repeater/.test(t)) return 'repeater';
  if (/^power station booth/.test(t)) return 'power';
  if (/^in-tube/.test(t)) return 'intube';
  return null;
}

/**
 * Peta baris template ECS-3. `baris` = [{ row, c, e, g, i }] urut dari baris
 * pertama data sampai sebelum "Prepare by" (c/g boleh kosong di baris lanjutan
 * sel gabungan - lokasi dibawa dari baris di atasnya).
 *
 * Return {
 *   blok:    { signal: {'3M':[row..],'6M':[..],'1Y':[..]}, building, base_relay, repeater, power, intube },
 *   bulanan: { signal: row, building: row, bts: row, relay: row, power: row, repeater: row },
 *   semuaBaris: [row ...]   // seluruh baris "Scheduled" (untuk total kolom H & Total)
 * }
 */
export function petaTemplate(baris) {
  const blok = {};
  const bulanan = {};
  const semuaBaris = [];
  let cTerakhir = '';
  for (const b of baris) {
    if (String(b.c || '').trim()) cTerakhir = b.c;
    if (String(b.i || '').trim() !== 'Scheduled') continue;
    semuaBaris.push(b.row);
    const c = String(b.c || '').trim() ? b.c : cTerakhir;

    if (/maintenance bulanan/i.test(String(b.e || ''))) {
      const kunci = BULANAN_KUNCI[String(c).split('\n')[0].trim().toLowerCase()];
      if (kunci) bulanan[kunci] = b.row;
      continue;
    }
    const k = kunciBlok(c);
    const f = frekuensiTemplate(b.g);
    if (!k || !f) continue;
    if (!blok[k]) blok[k] = { '3M': [], '6M': [], '1Y': [] };
    blok[k][f].push(b.row);
  }
  return { blok, bulanan, semuaBaris };
}

/**
 * Baca pekerjaan dari baris mentah jadwal (range B3:O120 seperti Dashboard).
 * Return { pekerjaan, peringatan, tanpaTag }.
 *   pekerjaan: [{ baris, hari, lokasi, tag:[...], kat, blok, bulanan, selesai }]
 */
export function bacaPekerjaan(rows, { bulan, tahun }) {
  const pekerjaan = [];
  const peringatan = [];
  let tanpaTag = 0;
  const sel = (r, i) => String((r && r[i]) ?? '').trim();

  rows.forEach((r, idx) => {
    const lokasi = sel(r, 2);
    if (!lokasi) return;
    const barisSheet = idx + 3; // range mulai baris 3
    const tag = parsePeriodTags(sel(r, 3));
    if (tag.length === 0) { tanpaTag += 1; return; }

    const tgl = parseTanggalJadwal(sel(r, 0));
    if (!tgl) {
      peringatan.push({ jenis: 'tanggal', baris: barisSheet, pesan: `Baris ${barisSheet} ("${lokasi}"): tanggal di kolom B tidak terbaca, dilewati.` });
      return;
    }
    if (tgl.getMonth() !== bulan || tgl.getFullYear() !== tahun) {
      peringatan.push({ jenis: 'bulan', baris: barisSheet, pesan: `Baris ${barisSheet} ("${lokasi}"): tanggalnya bukan ${BULAN_ECS3[bulan]} ${tahun}, dilewati.` });
      return;
    }
    const kat = kategoriLokasi(lokasi);
    if (!kat) {
      peringatan.push({ jenis: 'lokasi', baris: barisSheet, pesan: `Baris ${barisSheet} ("${lokasi}"): jenis lokasi tidak dikenali, dilewati.` });
      return;
    }
    const status = sel(r, 8);
    const realisasi = sel(r, 7);
    if (!status) {
      peringatan.push({ jenis: 'status', baris: barisSheet, pesan: `Baris ${barisSheet} ("${lokasi}"): Status Kegiatan (kolom J) kosong, dihitung Not Yet.` });
    }
    if (/batal|belum dilakukan/i.test(realisasi)) {
      peringatan.push({ jenis: 'realisasi', baris: barisSheet, pesan: `Baris ${barisSheet} ("${lokasi}"): kolom Realisasi berisi "${realisasi}" tapi punya tag periode. Penentu tetap kolom J (${status || 'kosong'}).` });
    }
    pekerjaan.push({ baris: barisSheet, hari: tgl.getDate(), lokasi, tag, ...kat, selesai: isFinished(status) });
  });
  return { pekerjaan, peringatan, tanpaTag };
}

/**
 * Susun angka isian ECS-3.
 *   skema        = hasil petaTemplate
 *   hariTersedia = Set nomor tanggal yang punya kolom di template (mis. 1..30)
 * Return {
 *   sel: [{ row, hari, jadwal, selesai }],       // row = baris "Scheduled"; "Completed" = row + 1
 *   kunjungan: { [kat]: { jadwal, selesai } },   // jumlah pekerjaan per jenis lokasi
 *   peringatan: [...]
 * }
 */
export function susunIsian(pekerjaan, skema, hariTersedia) {
  const peta = new Map();
  const kunjungan = {};
  const peringatan = [];

  for (const p of pekerjaan) {
    if (!hariTersedia.has(p.hari)) {
      peringatan.push({
        jenis: 'hari',
        baris: p.baris,
        pesan: `Baris ${p.baris} ("${p.lokasi}"): template ECS-3 belum punya kolom tanggal ${p.hari}, tidak terisi. Tambahkan kolom tanggal ${p.hari} di file template.`,
      });
      continue;
    }
    const target = [];
    if (p.tag.includes('1M') && p.bulanan && skema.bulanan[p.bulanan]) target.push(skema.bulanan[p.bulanan]);
    for (const t of p.tag) {
      const f = TAG_FREKUENSI[t];
      if (f && skema.blok[p.blok]) target.push(...skema.blok[p.blok][f]);
    }
    if (target.length === 0) {
      peringatan.push({
        jenis: 'kosong',
        baris: p.baris,
        pesan: `Baris ${p.baris} ("${p.lokasi}", ${p.tag.join(', ')}): tidak ada baris ECS-3 yang cocok, dilewati.`,
      });
      continue;
    }
    for (const row of target) {
      const kunci = `${row}|${p.hari}`;
      const sel = peta.get(kunci) || { row, hari: p.hari, jadwal: 0, selesai: 0 };
      sel.jadwal += 1;
      if (p.selesai) sel.selesai += 1;
      peta.set(kunci, sel);
    }
    const k = kunjungan[p.kat] || (kunjungan[p.kat] = { jadwal: 0, selesai: 0 });
    k.jadwal += 1;
    if (p.selesai) k.selesai += 1;
  }
  return { sel: [...peta.values()], kunjungan, peringatan };
}

/**
 * Susun angka isian ECS-3 berbasis ECS2.
 *   itemRows = [{ item, row }] SEMUA item ECS2 tahun itu beserta baris
 *              "Scheduled"-nya di ECS3 hasil pembangunan ulang. Item yang
 *              tidak terjadwal bulan itu (qtyBulan 0) tetap tampil B-G tapi
 *              tidak pernah terisi angka (H sampai Total kosong).
 *   bulanan  = { kunci: row } baris Maintenance bulanan dari template.
 * Tag jadwal 3M/6M/1Y mengisi semua item ECS2 berfrekuensi sama di blok
 * lokasi itu; 1M mengisi baris Maintenance bulanan. Item 2/3 Years (dan
 * frekuensi tak dikenal) tampil di ECS3 tapi tidak terisi otomatis karena
 * Jadwal Kunjungan MR tidak punya tag-nya.
 * Return { sel, kunjungan, peringatan, rencanaTidakSama }.
 * rencanaTidakSama = item yang total Scheduled dari jadwal != kuantitas
 * rencana bulan itu di ECS2 (kolom H), untuk dicek user, tidak memblokir.
 */
export function susunIsianEcs2(pekerjaan, itemRows, bulanan, hariTersedia) {
  const peta = new Map();
  const kunjungan = {};
  const peringatan = [];

  const perBlokFreq = new Map(); // `${blok}|${freqKey}` -> [row]
  for (const { item, row } of itemRows) {
    if (!(item.qtyBulan > 0)) continue; // tidak terjadwal bulan ini: tampil kosong, tidak diisi tag
    if (!item.blok || !item.freqKey) continue;
    const kunci = `${item.blok}|${item.freqKey}`;
    if (!perBlokFreq.has(kunci)) perBlokFreq.set(kunci, []);
    perBlokFreq.get(kunci).push(row);
  }

  for (const p of pekerjaan) {
    if (!hariTersedia.has(p.hari)) {
      peringatan.push({
        jenis: 'hari',
        baris: p.baris,
        pesan: `Baris ${p.baris} ("${p.lokasi}"): template ECS-3 belum punya kolom tanggal ${p.hari}, tidak terisi. Tambahkan kolom tanggal ${p.hari} di file template.`,
      });
      continue;
    }
    const target = [];
    if (p.tag.includes('1M')) {
      if (p.bulanan && bulanan[p.bulanan]) target.push(bulanan[p.bulanan]);
      else if (p.bulanan) {
        peringatan.push({
          jenis: 'bulanan-kosong',
          baris: p.baris,
          pesan: `Baris ${p.baris} ("${p.lokasi}", 1M): template ECS-3 tidak punya baris Maintenance bulanan untuk lokasi ini, tidak terisi.`,
        });
      }
    }
    for (const t of p.tag) {
      const f = TAG_FREKUENSI[t];
      if (!f) continue;
      const rows = perBlokFreq.get(`${p.blok}|${f}`) || [];
      if (rows.length === 0) {
        peringatan.push({
          jenis: 'ecs2-kosong',
          baris: p.baris,
          pesan: `Baris ${p.baris} ("${p.lokasi}", ${t}): tidak ada item ECS2 berfrekuensi ${t} yang terjadwal bulan ini di blok lokasi itu, jadi tidak ada baris ECS3 yang terisi untuk tag ini.`,
        });
      }
      target.push(...rows);
    }
    if (target.length === 0) continue;
    for (const row of target) {
      const kunci = `${row}|${p.hari}`;
      const sel = peta.get(kunci) || { row, hari: p.hari, jadwal: 0, selesai: 0 };
      sel.jadwal += 1;
      if (p.selesai) sel.selesai += 1;
      peta.set(kunci, sel);
    }
    const k = kunjungan[p.kat] || (kunjungan[p.kat] = { jadwal: 0, selesai: 0 });
    k.jadwal += 1;
    if (p.selesai) k.selesai += 1;
  }

  const sel = [...peta.values()];
  const total = totalPerBaris(sel);
  const rencanaTidakSama = itemRows
    .filter(({ item }) => item.qtyBulan > 0)
    .map(({ item, row }) => ({ item, row, totalScheduled: total.get(row)?.jadwal || 0, qtyBulan: item.qtyBulan }))
    .filter((x) => x.totalScheduled !== x.qtyBulan);

  return { sel, kunjungan, peringatan, rencanaTidakSama };
}

/** Total per baris dari hasil susunIsian: Map(row -> { jadwal, selesai }). */
export function totalPerBaris(sel) {
  const total = new Map();
  for (const s of sel) {
    const t = total.get(s.row) || { jadwal: 0, selesai: 0 };
    t.jadwal += s.jadwal;
    t.selesai += s.selesai;
    total.set(s.row, t);
  }
  return total;
}

/**
 * Pilih folder tahun dari daftar isi folder Drive: folder yang namanya persis
 * tahun tujuan (mis. "2027"). Return entri foldernya, atau null kalau belum ada
 * (pemanggil yang membuat foldernya). Entri non-folder dengan nama tahun
 * (mis. file bernama "2027") tidak ikut terpilih.
 */
export function pilihFolderTahunEcs3(entries, tahun) {
  const MIME_FOLDER = 'application/vnd.google-apps.folder';
  return (entries || []).find((f) =>
    String(f?.name || '').trim() === String(tahun) &&
    (!f.mimeType || f.mimeType === MIME_FOLDER)) || null;
}
