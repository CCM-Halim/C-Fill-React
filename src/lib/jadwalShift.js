/**
 * jadwalShift.js — logika murni generate jadwal shift bulan berikutnya.
 *
 * Aturan user (31 Des 2026):
 * - Jam: Pagi 8, Siang 6, Malam 10, Cuti (C) 8, PM 18, Rest (R) = libur.
 * - Target jam sebulan = hari kerja (Senin-Jumat di luar libur nasional &
 *   cuti bersama) x 8. Weekend/libur nasional/cuti bersama dihitung libur,
 *   tetapi libur personil digeser supaya tiap hari tiap shift minimal 2 orang.
 * - Pola: maksimal 5 hari kerja, minimal 2 hari libur, boleh diputar asalkan
 *   tidak jumping (dilarang S->P, M->P, M->S; khusus Gilang jumping hanya
 *   P->S, jadi P->M juga dilarang untuknya). Transisi antarbulan sama.
 * - Request libur per personil+tanggal (L atau C) wajib dipenuhi; bila
 *   mustahil, generate gagal dengan daftar konflik (tidak melanggar diam-diam).
 * - PIC dipilih dari yang masuk shift itu, bergiliran merata.
 * - Klasemen pengganti libur menumpuk: sisa jam bertambah sebesar
 *   (total jam bulan itu - target) + penyesuaian long shift/geser manual;
 *   tanggal masuk di hari libur (weekend/libur nasional/cuti bersama)
 *   dicatat sebatas kelebihan jamnya, berwarna per shift.
 */

export const BULAN_SHIFT = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
export const HARI_SHIFT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
export const JAM_KODE = { P: 8, S: 6, M: 10, C: 8, PM: 18, L: 0, R: 0 };
const URUTAN = { P: 0, S: 1, M: 2 };

/**
 * Daftar tetap libur nasional + cuti bersama Indonesia.
 * 2026: SKB 3 Menteri No. 1497/2/5 Tahun 2025.
 * 2027: SKB 3 Menteri No. 1205/3/2 Tahun 2026 (tanggal hari raya Islam
 *       masih menunggu Keputusan Menteri Agama, bisa bergeser).
 * 2028: PERKIRAAN kalender, SKB belum terbit saat fitur dibuat — wajib
 *       dicek user terhadap SKB terbaru; halaman menyediakan koreksi tanggal.
 * Format: { 'YYYY-MM-DD': 'nama (jenis)' }
 */
export const LIBUR_TETAP = {
  2026: {
    '2026-01-01': 'Tahun Baru Masehi', '2026-01-16': 'Isra Mikraj',
    '2026-02-16': 'Cuti bersama Imlek', '2026-02-17': 'Tahun Baru Imlek',
    '2026-03-18': 'Cuti bersama Nyepi', '2026-03-19': 'Hari Suci Nyepi',
    '2026-03-20': 'Cuti bersama Idul Fitri', '2026-03-21': 'Idul Fitri',
    '2026-03-22': 'Idul Fitri', '2026-03-23': 'Cuti bersama Idul Fitri',
    '2026-03-24': 'Cuti bersama Idul Fitri', '2026-04-03': 'Wafat Yesus Kristus',
    '2026-04-05': 'Kebangkitan Yesus Kristus (Paskah)', '2026-05-01': 'Hari Buruh',
    '2026-05-14': 'Kenaikan Yesus Kristus', '2026-05-15': 'Cuti bersama Kenaikan Yesus Kristus',
    '2026-05-27': 'Idul Adha', '2026-05-28': 'Cuti bersama Idul Adha',
    '2026-05-31': 'Hari Raya Waisak', '2026-06-01': 'Hari Lahir Pancasila',
    '2026-06-16': '1 Muharam Tahun Baru Islam', '2026-08-17': 'Proklamasi Kemerdekaan',
    '2026-08-25': 'Maulid Nabi Muhammad SAW', '2026-12-24': 'Cuti bersama Natal',
    '2026-12-25': 'Kelahiran Yesus Kristus (Natal)',
  },
  2027: {
    '2027-01-01': 'Tahun Baru Masehi', '2027-01-05': 'Isra Mikraj',
    '2027-02-05': 'Cuti bersama Imlek', '2027-02-06': 'Tahun Baru Imlek',
    '2027-03-08': 'Hari Suci Nyepi', '2027-03-09': 'Cuti bersama Idul Fitri',
    '2027-03-10': 'Idul Fitri', '2027-03-11': 'Idul Fitri',
    '2027-03-12': 'Cuti bersama Idul Fitri', '2027-03-15': 'Cuti bersama Idul Fitri',
    '2027-03-25': 'Cuti bersama Wafat Yesus Kristus', '2027-03-26': 'Wafat Yesus Kristus',
    '2027-03-28': 'Kebangkitan Yesus Kristus (Paskah)', '2027-05-01': 'Hari Buruh',
    '2027-05-06': 'Kenaikan Yesus Kristus', '2027-05-17': 'Idul Adha',
    '2027-05-18': 'Cuti bersama Idul Adha', '2027-05-19': 'Cuti bersama Waisak',
    '2027-05-20': 'Hari Raya Waisak', '2027-06-01': 'Hari Lahir Pancasila',
    '2027-06-06': '1 Muharam Tahun Baru Islam', '2027-08-15': 'Maulid Nabi Muhammad SAW',
    '2027-08-17': 'Proklamasi Kemerdekaan', '2027-12-24': 'Cuti bersama Natal',
    '2027-12-25': 'Kelahiran Yesus Kristus (Natal)', '2027-12-26': 'Isra Mikraj',
  },
  // 2028 perkiraan — cek SKB terbaru sebelum dipakai.
  2028: {
    '2028-01-01': 'Tahun Baru Masehi (perkiraan)', '2028-01-26': 'Tahun Baru Imlek (perkiraan)',
    '2028-02-28': 'Idul Fitri (perkiraan)', '2028-02-29': 'Idul Fitri (perkiraan)',
    '2028-03-27': 'Hari Suci Nyepi (perkiraan)', '2028-04-14': 'Wafat Yesus Kristus (perkiraan)',
    '2028-04-16': 'Kebangkitan Yesus Kristus (Paskah) (perkiraan)', '2028-05-01': 'Hari Buruh',
    '2028-05-05': 'Idul Adha (perkiraan)', '2028-05-09': 'Hari Raya Waisak (perkiraan)',
    '2028-05-25': 'Kenaikan Yesus Kristus (perkiraan)', '2028-05-25b': '',
    '2028-06-01': 'Hari Lahir Pancasila', '2028-08-03': 'Maulid Nabi Muhammad SAW (perkiraan)',
    '2028-08-17': 'Proklamasi Kemerdekaan', '2028-12-15': 'Isra Mikraj (perkiraan)',
    '2028-12-25': 'Kelahiran Yesus Kristus (Natal)',
  },
};
delete LIBUR_TETAP[2028]['2028-05-25b'];

/** Libur tetap satu bulan: [{ tanggal: 'YYYY-MM-DD', hari: 1..31, nama }] */
export function liburBulan(bulan, tahun) {
  const peta = LIBUR_TETAP[tahun] || {};
  return Object.entries(peta)
    .filter(([tgl]) => Number(tgl.slice(5, 7)) === bulan + 1)
    .map(([tgl, nama]) => ({ tanggal: tgl, hari: Number(tgl.slice(8, 10)), nama }))
    .sort((a, b) => a.hari - b.hari);
}

export function jumlahHari(bulan, tahun) {
  return new Date(tahun, bulan + 1, 0).getDate();
}

export function kunciTanggal(tahun, bulan, hari) {
  return `${tahun}-${String(bulan + 1).padStart(2, '0')}-${String(hari).padStart(2, '0')}`;
}

/** Hari libur kalender (weekend atau libur nasional/cuti bersama). */
export function hariLiburKalender(bulan, tahun, liburSet) {
  const set = new Set();
  for (let d = 1; d <= jumlahHari(bulan, tahun); d++) {
    const dow = new Date(tahun, bulan, d).getDay();
    if (dow === 0 || dow === 6 || liburSet.has(kunciTanggal(tahun, bulan, d))) set.add(d);
  }
  return set;
}

/** Target jam sebulan: hari Senin-Jumat di luar libur nasional/cuti bersama, x8. */
export function targetJamBulan(bulan, tahun, liburSet) {
  let hari = 0;
  for (let d = 1; d <= jumlahHari(bulan, tahun); d++) {
    const dow = new Date(tahun, bulan, d).getDay();
    if (dow >= 1 && dow <= 5 && !liburSet.has(kunciTanggal(tahun, bulan, d))) hari++;
  }
  return { hariKerja: hari, jam: hari * 8 };
}

export function isKodeKerja(kode) { return kode === 'P' || kode === 'S' || kode === 'M' || kode === 'PM'; }
export function isKodeLibur(kode) { return kode === 'L' || kode === 'R' || kode === 'C'; }

/** Boleh pindah dari kode kerja `dari` ke `ke` dalam satu blok kerja? */
export function bolehPindah(dari, ke, nama) {
  if (!isKodeKerja(dari) || !isKodeKerja(ke)) return true;
  const a = dari === 'PM' ? 'M' : dari;
  const b = ke === 'PM' ? 'M' : ke;
  if (/gilang/i.test(String(nama || '')) && a === 'P' && b === 'M') return false;
  return URUTAN[b] >= URUTAN[a];
}

/** Keadaan akhir pola bulan sebelumnya: kode terakhir + panjang rentetan. */
export function keadaanAkhir(pola) {
  const kode = (pola || []).map((k) => String(k || '').trim().toUpperCase()).filter(Boolean);
  if (!kode.length) return { terakhir: null, rentetKerja: 0, rentetLibur: 0 };
  const terakhir = kode[kode.length - 1];
  let rentetKerja = 0; let rentetLibur = 0;
  for (let i = kode.length - 1; i >= 0; i--) {
    if (isKodeKerja(kode[i]) && rentetLibur === 0) rentetKerja++;
    else if (isKodeLibur(kode[i]) && rentetKerja === 0) rentetLibur++;
    else break;
  }
  return { terakhir, rentetKerja, rentetLibur };
}

// PRNG deterministik (mulberry32) — hasil sama untuk masukan sama.
function rngDari(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Solver pola shift satu bulan (beam search deterministik).
 * personil: [{ nama, polaSebelumnya: [kode...], sisaJamLama?: number }]
 * request: [{ nama, hari, kode: 'L'|'C' }]
 * Return { pola: {nama: [kode per hari]}, ringkasan, pelanggaran: [] }
 * Bila aturan keras mustahil dipenuhi, throw Error berisi daftar konflik.
 */
export function generatePolaShift({ personil, bulan, tahun, liburSet, request = [] }) {
  const hariTotal = jumlahHari(bulan, tahun);
  const liburKal = hariLiburKalender(bulan, tahun, liburSet);
  const target = targetJamBulan(bulan, tahun, liburSet);
  const namaList = personil.map((p) => p.nama);
  const idxNama = new Map(namaList.map((n, i) => [n.toLowerCase(), i]));

  const paksa = personil.map(() => new Map());
  const konflik = [];
  for (const r of request) {
    const i = idxNama.get(String(r.nama || '').toLowerCase());
    if (i === undefined) { konflik.push(`Request libur untuk "${r.nama}" tidak dikenal (bukan personil reguler).`); continue; }
    if (!(r.hari >= 1 && r.hari <= hariTotal)) { konflik.push(`Request ${r.nama} tanggal ${r.hari} di luar bulan tujuan.`); continue; }
    const kode = r.kode === 'C' ? 'C' : 'L';
    const ada = paksa[i].get(r.hari);
    if (ada && ada !== kode) konflik.push(`Request ${r.nama} tanggal ${r.hari} bentrok (${ada} vs ${kode}).`);
    paksa[i].set(r.hari, kode);
  }
  if (konflik.length) throw new Error(konflik.join('\n'));

  const awal = personil.map((p) => {
    const k = keadaanAkhir(p.polaSebelumnya);
    return {
      terakhir: k.terakhir, rentetKerja: k.rentetKerja, rentetLibur: k.rentetLibur,
      jam: 0, hitung: { P: 0, S: 0, M: 0, L: 0, C: 0 },
    };
  });
  const rng = rngDari(tahun * 100 + bulan + 1);
  const targetPerHari = target.jam / hariTotal;

  // Satu keadaan beam: { orang: [...], pola: [[kode..] per orang], skor }
  let beam = [{ orang: awal, pola: personil.map(() => []), skor: 0 }];
  const LEBAR = 260;
  const KANDIDAT = 14;

  for (let hari = 1; hari <= hariTotal; hari++) {
    const semua = [];
    for (const st of beam) {
      for (let percobaan = 0; percobaan < KANDIDAT; percobaan++) {
        const hasil = susunSehari(st, hari);
        if (hasil) semua.push(hasil);
      }
    }
    if (!semua.length) {
      throw new Error(`Tidak ada pola yang memenuhi aturan pada tanggal ${hari} ${BULAN_SHIFT[bulan]} ${tahun}. Periksa request libur di sekitar tanggal itu.`);
    }
    semua.sort((a, b) => a.skor - b.skor);
    // Jaga keragaman keadaan supaya beam tidak runtuh ke satu pola.
    const terlihat = new Map();
    beam = [];
    for (const st of semua) {
      const kunci = st.orang.map((o) => `${o.terakhir || '-'}${o.rentetKerja}${Math.min(o.rentetLibur, 3)}`).join('|')
        + '#' + st.orang.map((o) => Math.round(o.jam / 16)).join(',');
      const n = terlihat.get(kunci) || 0;
      if (n >= 3) continue;
      terlihat.set(kunci, n + 1);
      beam.push(st);
      if (beam.length >= LEBAR) break;
    }
  }

  beam.sort((a, b) => skorAkhir(a) - skorAkhir(b));
  const terbaik = beam[0];
  const pola = {};
  personil.forEach((p, i) => { pola[p.nama] = terbaik.pola[i]; });
  const ringkasan = ringkasPola({ personil, pola, bulan, tahun, liburSet, request });
  if (ringkasan.pelanggaran.length) {
    throw new Error(
      'Jadwal tidak bisa memenuhi semua aturan dengan request yang ada:\n'
      + ringkasan.pelanggaran.slice(0, 20).join('\n')
      + (ringkasan.pelanggaran.length > 20 ? `\n…dan ${ringkasan.pelanggaran.length - 20} pelanggaran lain.` : '')
    );
  }
  return { pola, ringkasan };

  function skorAkhir(st) {
    let s = st.skor;
    for (const o of st.orang) s += Math.abs(o.jam - target.jam) * 3;
    return s;
  }

  function susunSehari(st, hari) {
    const n = personil.length;
    const wajibLibur = new Array(n).fill(null); // kode L/C
    const bisaKerja = [];
    for (let i = 0; i < n; i++) {
      const o = st.orang[i];
      const req = paksa[i].get(hari);
      if (req) { wajibLibur[i] = req; continue; }
      if (o.rentetKerja >= 5) { wajibLibur[i] = 'L'; continue; }
      if (o.rentetLibur === 1) { wajibLibur[i] = 'L'; continue; }
      bisaKerja.push(i);
    }
    // Kuota shift hari ini: minimal 2, total pekerja mengikuti kebutuhan jam.
    const jamRata = st.orang.reduce((s, o) => s + o.jam, 0) / n;
    const jamSeharusnya = targetPerHari * (hari - 1);
    let pekerja = Math.round((target.jam / 8) * n / hariTotal);
    if (jamRata < jamSeharusnya - 4) pekerja++;
    if (jamRata > jamSeharusnya + 4) pekerja--;
    pekerja = Math.max(6, Math.min(bisaKerja.length, pekerja + (rng() < 0.35 ? 1 : 0) - (rng() < 0.2 ? 1 : 0)));
    if (bisaKerja.length < 6) pekerja = bisaKerja.length;

    // Urutkan kandidat kerja: yang jamnya tertinggal & rentetan libur panjang didahulukan.
    const urut = [...bisaKerja].sort((a, b) => {
      const oa = st.orang[a]; const ob = st.orang[b];
      const sa = oa.jam - oa.rentetLibur * 6 - (oa.rentetKerja > 0 ? 5 : 0) + rng() * 14;
      const sb = ob.jam - ob.rentetLibur * 6 - (ob.rentetKerja > 0 ? 5 : 0) + rng() * 14;
      return sa - sb;
    });
    const pekerjaSet = new Set(urut.slice(0, pekerja));

    // Bagi pekerja ke P/S/M menghormati jumping; yang tidak bisa masuk
    // shift mana pun yang masih butuh orang dijadikan libur.
    const kuota = { P: 2, S: 2, M: 2 };
    let sisaKuota = pekerja - 6;
    const urutanShift = ['P', 'S', 'M'].sort(() => rng() - 0.5);
    for (const s of urutanShift) { if (sisaKuota > 0) { kuota[s]++; sisaKuota--; } }
    if (sisaKuota > 0) kuota[urutanShift[0]]++;

    const kodeHari = new Array(n).fill(null);
    for (let i = 0; i < n; i++) if (wajibLibur[i]) kodeHari[i] = wajibLibur[i];
    const belum = [...pekerjaSet].sort(() => rng() - 0.5);
    // Isi P dulu: yang boleh P (sebelumnya libur/P) adalah subset yang boleh
    // S/M, jadi mengisi M/S dulu bisa menghabiskan calon P.
    for (const shift of ['P', 'S', 'M']) {
      const cocok = belum.filter((i) => kodeHari[i] === null
        && (st.orang[i].rentetKerja === 0 || bolehPindah(st.orang[i].terakhir, shift, personil[i].nama)));
      cocok.sort((a, b) => (st.orang[a].hitung[shift] - st.orang[b].hitung[shift]) + (rng() - 0.5) * 2);
      for (const i of cocok.slice(0, kuota[shift])) kodeHari[i] = shift;
    }
    for (let i = 0; i < n; i++) if (kodeHari[i] === null) kodeHari[i] = 'L';

    // Skor hari ini.
    const hitung = { P: 0, S: 0, M: 0, L: 0, C: 0 };
    kodeHari.forEach((k) => { hitung[k]++; });
    let skor = st.skor;
    for (const s of ['P', 'S', 'M']) if (hitung[s] < 2) skor += (2 - hitung[s]) * 1000;
    const orangBaru = st.orang.map((o, i) => {
      const k = kodeHari[i];
      const baru = { ...o, hitung: { ...o.hitung } };
      baru.hitung[k]++;
      baru.jam += JAM_KODE[k];
      if (isKodeKerja(k)) { baru.rentetKerja = o.rentetKerja + 1; baru.rentetLibur = 0; }
      else { baru.rentetLibur = o.rentetLibur + 1; baru.rentetKerja = 0; }
      baru.terakhir = k;
      // Hukuman lunak: libur terlalu panjang, blok kerja 1 hari lalu libur
      // lagi, kerja di hari libur kalender untuk yang sisa jamnya besar.
      if (baru.rentetLibur > 3 && !paksa[i].has(hari)) skor += (baru.rentetLibur - 3) * 6;
      if (isKodeLibur(k) && o.rentetKerja === 1) skor += 3;
      if (isKodeKerja(k) && liburKal.has(hari)) skor += 1 + Math.max(0, (personil[i].sisaJamLama || 0)) / 8;
      // Proyeksi jam akhir bulan.
      const proyeksi = baru.jam + targetPerHari * (hariTotal - hari);
      skor += Math.abs(proyeksi - target.jam) * 0.35;
      return baru;
    });
    return {
      orang: orangBaru,
      pola: st.pola.map((p, i) => [...p, kodeHari[i]]),
      skor,
    };
  }
}

/** Validasi + ringkasan pola hasil (dipakai halaman dan test). */
export function ringkasPola({ personil, pola, bulan, tahun, liburSet, request = [] }) {
  const hariTotal = jumlahHari(bulan, tahun);
  const target = targetJamBulan(bulan, tahun, liburSet);
  const pelanggaran = [];
  const perHari = [];
  for (let d = 1; d <= hariTotal; d++) {
    const h = { hari: d, P: 0, S: 0, M: 0, L: 0, C: 0 };
    for (const p of personil) h[pola[p.nama][d - 1]]++;
    perHari.push(h);
    for (const s of ['P', 'S', 'M']) {
      if (h[s] < 2) pelanggaran.push(`Tanggal ${d}: shift ${s} hanya ${h[s]} orang (minimal 2).`);
    }
  }
  const perOrang = personil.map((p) => {
    const kode = pola[p.nama];
    const gabung = [...(p.polaSebelumnya || []), ...kode];
    const offset = (p.polaSebelumnya || []).length;
    let rentetKerja = 0; let rentetLibur = 0; let prev = null;
    gabung.forEach((k, idx) => {
      const dalamBulan = idx >= offset;
      if (isKodeKerja(k)) {
        if (prev && isKodeLibur(prev) && rentetLibur === 1 && dalamBulan) {
          pelanggaran.push(`${p.nama}: libur hanya 1 hari sebelum tanggal ${idx - offset + 1} (minimal 2).`);
        }
        if (prev && isKodeKerja(prev) && !bolehPindah(prev, k, p.nama) && dalamBulan) {
          pelanggaran.push(`${p.nama}: jumping ${prev}->${k} pada tanggal ${idx - offset + 1}.`);
        }
        rentetKerja++; rentetLibur = 0;
        if (rentetKerja > 5 && dalamBulan) pelanggaran.push(`${p.nama}: kerja ${rentetKerja} hari berturut-turut sampai tanggal ${idx - offset + 1} (maksimal 5).`);
      } else {
        rentetLibur++; rentetKerja = 0;
      }
      prev = k;
    });
    const hitung = { P: 0, S: 0, M: 0, L: 0, C: 0 };
    kode.forEach((k) => { hitung[k]++; });
    const jam = kode.reduce((s, k) => s + JAM_KODE[k], 0);
    return { nama: p.nama, hitung, jam, target: target.jam, selisih: jam - target.jam };
  });
  for (const r of request) {
    const p = personil.find((x) => x.nama.toLowerCase() === String(r.nama).toLowerCase());
    if (p && pola[p.nama][r.hari - 1] !== (r.kode === 'C' ? 'C' : 'L')) {
      pelanggaran.push(`Request ${r.nama} tanggal ${r.hari} (${r.kode}) tidak terpenuhi.`);
    }
  }
  return { perHari, perOrang, target, pelanggaran };
}

/**
 * PIC per tanggal/shift: dari yang masuk shift itu, total PIC paling
 * sedikit didahulukan (merata), seri diputus urutan personil bergeser hari.
 * Return { pic: [{hari,P,S,M}], total: {nama: n} }
 */
export function pilihPic({ personil, pola, bulan, tahun }) {
  const hariTotal = jumlahHari(bulan, tahun);
  const total = Object.fromEntries(personil.map((p) => [p.nama, 0]));
  const pic = [];
  for (let d = 1; d <= hariTotal; d++) {
    const baris = { hari: d };
    for (const shift of ['P', 'S', 'M']) {
      const kandidat = personil
        .map((p, i) => ({ nama: p.nama, i }))
        .filter(({ nama }) => pola[nama][d - 1] === shift);
      kandidat.sort((a, b) => (total[a.nama] - total[b.nama])
        || (((a.i - d) % personil.length + personil.length) % personil.length)
        - (((b.i - d) % personil.length + personil.length) % personil.length));
      baris[shift] = kandidat[0]?.nama || '';
      if (baris[shift]) total[baris[shift]]++;
    }
    pic.push(baris);
  }
  return { pic, total };
}

/**
 * Tambahan klasemen bulan ini per orang.
 * penyesuaian: [{ nama, hari, jenis: 'long'|'geser', shift: 'P'|'S'|'M',
 *                 dari?: 'P'|'S'|'M' }] — long = shift tambahan di luar
 * jadwal (jam shift itu penuh), geser = selisih jam shift tujuan - asal.
 * Return { nama: { deltaJam, tanggal: [{hari, shift, jam}] } }
 */
export function hitungKlasemenBulan({ personil, pola, bulan, tahun, liburSet, penyesuaian = [] }) {
  const liburKal = hariLiburKalender(bulan, tahun, liburSet);
  const target = targetJamBulan(bulan, tahun, liburSet);
  const hasil = {};
  for (const p of personil) {
    const kode = pola[p.nama];
    const jam = kode.reduce((s, k) => s + JAM_KODE[k], 0);
    let delta = jam - target.jam;
    const tanggal = [];
    // Tanggal masuk di hari libur kalender dicatat sebatas kelebihan jam,
    // dari yang terakhir, supaya klasemen tidak membengkak oleh weekend
    // yang sudah terkompensasi libur di hari kerja.
    if (delta > 0) {
      let sisa = delta;
      for (let d = kode.length; d >= 1 && sisa > 0; d--) {
        const k = kode[d - 1];
        if (liburKal.has(d) && isKodeKerja(k)) {
          tanggal.unshift({ hari: d, shift: k, jam: Math.min(JAM_KODE[k], sisa) });
          sisa -= JAM_KODE[k];
        }
      }
    }
    for (const adj of penyesuaian.filter((a) => a.nama.toLowerCase() === p.nama.toLowerCase())) {
      const jamAdj = adj.jenis === 'geser'
        ? JAM_KODE[adj.shift] - JAM_KODE[adj.dari || 'P']
        : JAM_KODE[adj.shift];
      delta += jamAdj;
      if (jamAdj > 0) tanggal.push({ hari: adj.hari, shift: adj.shift, jam: jamAdj, manual: true });
    }
    tanggal.sort((a, b) => a.hari - b.hari);
    hasil[p.nama] = { deltaJam: delta, tanggal, jam, target: target.jam };
  }
  return hasil;
}

export function namaFileShift(bulan, tahun) {
  return `Shift ${BULAN_SHIFT[bulan]} ${tahun}.xlsx`;
}
