/**
 * dataBersama.js — inti penyimpanan bersama Reports + log aktivitas.
 *
 * Latar masalah (31 Des 2026): ECS2 2026/2027 yang diupload akun admin tidak
 * muncul di akun Reports lain (azizfuadtri@gmail.com). Penyebab di kode lama:
 * acuan dicari hanya lewat folder induk file template ECS3 (subfolder
 * "ECS2"/"Shift" di dalamnya). Akun yang hanya dibagikan FILE template-nya
 * (bukan folder induknya) tidak bisa mendaftar isi folder induk, jadi
 * pencarian gagal diam-diam dan aplikasi jatuh ke IndexedDB browser itu
 * sendiri — yang tentu kosong di akun/perangkat lain. Daftar acuan juga
 * tidak pernah menggabungkan Drive + lokal, jadi data lokal yang belum
 * bersama tidak terlihat sebagai masalah.
 *
 * Perbaikan: satu folder Drive bernama khas "C-Fill Data Bersama Reports"
 * (subfolder ECS2, Shift, Log Aktivitas) yang DICARI GLOBAL berdasarkan nama
 * (termasuk yang dibagikan ke akun ini), bukan hanya lewat folder induk
 * template, dan otomatis dibagikan sebagai Editor ke semua akun Reports.
 * IndexedDB hanya cadangan lokal berlabel jelas. Setiap pergerakan data
 * dicatat sebagai satu file log per entri (append-only dari sisi aplikasi).
 *
 * Modul ini murni logika + adapter suntikan supaya bisa diuji dengan mock
 * Drive dua akun. Adapter Drive/lokal aslinya di dataBersamaService.js.
 */

export const NAMA_FOLDER_BERSAMA = 'C-Fill Data Bersama Reports';
export const SUBFOLDER_BERSAMA = { ecs2: 'ECS2', shift: 'Shift', log: 'Log Aktivitas' };
export const LABEL_LOKAL = 'hanya di browser ini, tidak terlihat akun lain';

let urutanLog = 0;

/** Satu entri log aktivitas. `waktu` ISO, email akun login yang beraksi. */
export function buatEntriLog({ email, fitur, aksi, detail = '', waktu = new Date() }) {
  const iso = waktu instanceof Date ? waktu.toISOString() : String(waktu);
  urutanLog += 1;
  return {
    id: `${iso.replace(/[:.]/g, '-')}-${urutanLog}-${Math.random().toString(36).slice(2, 8)}`,
    waktu: iso,
    email: String(email || 'tidak diketahui').toLowerCase(),
    fitur: String(fitur || 'Reports'),
    aksi: String(aksi || ''),
    detail: String(detail || ''),
  };
}

export function namaFileLog(entri) {
  return `log-${entri.id}.json`;
}

export function parseEntriLog(teks) {
  try {
    const e = JSON.parse(teks);
    if (!e || !e.waktu || !e.aksi) return null;
    return {
      id: e.id || '', waktu: e.waktu, email: e.email || '',
      fitur: e.fitur || '', aksi: e.aksi, detail: e.detail || '',
    };
  } catch {
    return null;
  }
}

/** Filter log per fitur dan/atau akun; hasil terbaru dulu. */
export function filterLog(entri, { fitur = '', email = '' } = {}) {
  return [...(entri || [])]
    .filter((e) => (!fitur || e.fitur === fitur) && (!email || e.email === String(email).toLowerCase()))
    .sort((a, b) => String(b.waktu).localeCompare(String(a.waktu)));
}

/**
 * Gabungkan daftar acuan Drive bersama + Drive lama + lokal per kunci.
 * Item lokal yang kuncinya belum ada di Drive bersama ditandai
 * `belumBersama: true` — inilah yang harus dimigrasikan.
 */
export function gabungDaftarAcuan({ bersama = [], lama = [], lokal = [] }, kunciDari) {
  const peta = new Map();
  const masuk = (item, sumber) => {
    const kunci = kunciDari(item);
    if (!kunci) return;
    const ada = peta.get(kunci) || { ...item, kunci, sumber: [] };
    ada.sumber = [...new Set([...ada.sumber, sumber])];
    if (sumber === 'bersama') { ada.id = item.id; ada.nama = item.nama; ada.diperbarui = item.diperbarui; }
    if (sumber === 'lama' && !ada.idLama) ada.idLama = item.id;
    peta.set(kunci, ada);
  };
  bersama.forEach((i) => masuk(i, 'bersama'));
  lama.forEach((i) => masuk(i, 'lama'));
  lokal.forEach((i) => masuk(i, 'lokal'));
  const daftar = [...peta.values()].map((i) => ({
    ...i,
    belumBersama: !i.sumber.includes('bersama'),
  }));
  daftar.sort((a, b) => String(a.kunci).localeCompare(String(b.kunci)));
  return daftar;
}

/**
 * Layanan data bersama di atas adapter:
 *   drive.folderBersama({buat}) -> { rootId, sub:{ecs2,shift,log}, akses:[{email,akses}] } | null
 *   drive.folderLama(jenis)     -> folderId subfolder lama (ECS2/Shift di folder template) | null
 *   drive.listFiles(folderId)   -> [{id,name,modifiedTime}]
 *   drive.upload(folderId, nama, buffer, mime) -> {id}
 *   drive.replace(id, nama, buffer, mime)
 *   drive.download(id) -> buffer ; drive.downloadTeks(id) -> string
 *   drive.trash(id)
 *   lokal.list(jenis) -> [{kunci,nama,diperbarui}] ; lokal.get(jenis,kunci) -> buffer|null
 *   lokal.put(jenis,kunci,nama,buffer) ; lokal.delete(jenis,kunci)
 *   lokal.logPending() -> [entri] ; lokal.simpanLogPending(entri) ; lokal.bersihkanLogPending()
 */
export function buatLayananDataBersama({ drive, lokal, email = () => '', sekarang = () => new Date() }) {
  async function catatLog({ fitur, aksi, detail }) {
    const entri = buatEntriLog({ email: email(), fitur, aksi, detail, waktu: sekarang() });
    try {
      const folder = await drive.folderBersama({ buat: true });
      if (folder?.sub?.log) {
        // Flush antrean log lokal dulu supaya urutan riwayat utuh.
        const pending = await lokal.logPending().catch(() => []);
        for (const p of pending) {
          await drive.upload(folder.sub.log, namaFileLog(p), JSON.stringify(p), 'application/json');
        }
        if (pending.length) await lokal.bersihkanLogPending().catch(() => {});
        await drive.upload(folder.sub.log, namaFileLog(entri), JSON.stringify(entri), 'application/json');
        return { entri, tersimpan: 'bersama' };
      }
    } catch { /* jatuh ke antrean lokal di bawah */ }
    await lokal.simpanLogPending(entri).catch(() => {});
    return { entri, tersimpan: 'lokal' };
  }

  async function daftarLog({ fitur = '', email: emailFilter = '', batas = 200 } = {}) {
    const folder = await drive.folderBersama({ buat: false }).catch(() => null);
    let entri = [];
    if (folder?.sub?.log) {
      const files = (await drive.listFiles(folder.sub.log))
        .filter((f) => /^log-.*\.json$/i.test(f.name))
        .sort((a, b) => String(b.name).localeCompare(String(a.name)))
        .slice(0, batas);
      const teks = await Promise.all(files.map((f) => drive.downloadTeks(f.id).catch(() => null)));
      entri = teks.map(parseEntriLog).filter(Boolean);
    }
    const pending = await lokal.logPending().catch(() => []);
    return {
      sumber: folder?.sub?.log ? 'bersama' : 'lokal',
      akses: folder?.akses || [],
      daftar: filterLog([...entri, ...pending.map((p) => ({ ...p, pending: true }))], { fitur, email: emailFilter }),
    };
  }

  /** Daftar acuan satu jenis ('ecs2'|'shift') gabungan bersama+lama+lokal. */
  async function daftarAcuan(jenis, kunciDariNama) {
    const folder = await drive.folderBersama({ buat: false }).catch(() => null);
    const bersama = folder?.sub?.[jenis]
      ? (await drive.listFiles(folder.sub[jenis]).catch(() => []))
        .map((f) => ({ kunci: kunciDariNama(f.name), nama: f.name, diperbarui: f.modifiedTime || null, id: f.id }))
        .filter((f) => f.kunci)
      : [];
    let lama = [];
    const folderLamaId = await drive.folderLama(jenis).catch(() => null);
    if (folderLamaId && folderLamaId !== folder?.sub?.[jenis]) {
      lama = (await drive.listFiles(folderLamaId).catch(() => []))
        .map((f) => ({ kunci: kunciDariNama(f.name), nama: f.name, diperbarui: f.modifiedTime || null, id: f.id }))
        .filter((f) => f.kunci);
    }
    const lokalDaftar = await lokal.list(jenis).catch(() => []);
    const daftar = gabungDaftarAcuan({ bersama, lama, lokal: lokalDaftar }, (i) => i.kunci);
    const belumBersama = daftar.filter((d) => d.belumBersama);
    return {
      sumber: folder ? 'bersama' : (lama.length ? 'lama' : 'lokal'),
      folderBersamaAda: Boolean(folder),
      akses: folder?.akses || [],
      daftar,
      belumBersama,
      catatan: !folder
        ? `Folder Drive bersama "${NAMA_FOLDER_BERSAMA}" belum ditemukan/dibagikan ke akun ini. ` +
          `Data yang tampil ${LABEL_LOKAL} atau dari folder lama. Klik "Pindahkan ke Drive Bersama" ` +
          '(akun yang punya data) supaya akun Reports lain bisa melihatnya.'
        : belumBersama.length
          ? `${belumBersama.length} acuan belum ada di Drive bersama (${LABEL_LOKAL}/folder lama). ` +
            'Klik "Pindahkan ke Drive Bersama" supaya akun Reports lain bisa melihatnya.'
          : null,
    };
  }

  /**
   * Simpan acuan. Jalur utama Drive bersama (dibuat + dibagikan otomatis).
   * Bila Drive bersama benar-benar tidak bisa dibuat/diakses, simpan lokal
   * DENGAN peringatan besar — tidak diam-diam.
   */
  async function simpanAcuan(jenis, kunci, nama, buffer, { fitur, aksi, detail }) {
    const folder = await drive.folderBersama({ buat: true }).catch(() => null);
    if (folder?.sub?.[jenis]) {
      const isi = await drive.listFiles(folder.sub[jenis]).catch(() => []);
      const ada = isi.find((f) => f.name === nama);
      if (ada) await drive.replace(ada.id, nama, buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      else await drive.upload(folder.sub[jenis], nama, buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      await lokal.delete(jenis, kunci).catch(() => {});
      const log = await catatLog({ fitur, aksi: ada ? `${aksi} (diganti)` : aksi, detail });
      return { sumber: 'bersama', akses: folder.akses, logTersimpan: log.tersimpan, peringatan: null };
    }
    await lokal.put(jenis, kunci, nama, buffer);
    await catatLog({ fitur, aksi: `${aksi} (LOKAL, belum bersama)`, detail });
    return {
      sumber: 'lokal',
      akses: [],
      peringatan:
        `PERINGATAN: ${nama} hanya tersimpan ${LABEL_LOKAL}, karena folder Drive bersama ` +
        `"${NAMA_FOLDER_BERSAMA}" tidak bisa dibuat/diakses akun ini. Akun Reports lain TIDAK akan ` +
        'melihatnya. Periksa izin Google Drive saat login, lalu klik "Pindahkan ke Drive Bersama".',
    };
  }

  async function ambilAcuan(jenis, kunci, nama) {
    const folder = await drive.folderBersama({ buat: false }).catch(() => null);
    if (folder?.sub?.[jenis]) {
      const isi = await drive.listFiles(folder.sub[jenis]).catch(() => []);
      const target = isi.find((f) => f.name === nama);
      if (target) return { buffer: await drive.download(target.id), sumber: 'bersama' };
    }
    const folderLamaId = await drive.folderLama(jenis).catch(() => null);
    if (folderLamaId) {
      const isi = await drive.listFiles(folderLamaId).catch(() => []);
      const target = isi.find((f) => f.name === nama);
      if (target) return { buffer: await drive.download(target.id), sumber: 'lama' };
    }
    const buffer = await lokal.get(jenis, kunci).catch(() => null);
    return buffer ? { buffer, sumber: 'lokal' } : { buffer: null, sumber: null };
  }

  async function hapusAcuan(jenis, kunci, nama, { fitur, aksi, detail }) {
    let sumber = null;
    const folder = await drive.folderBersama({ buat: false }).catch(() => null);
    if (folder?.sub?.[jenis]) {
      const isi = await drive.listFiles(folder.sub[jenis]).catch(() => []);
      const target = isi.find((f) => f.name === nama);
      if (target) { await drive.trash(target.id); sumber = 'bersama'; }
    }
    const folderLamaId = await drive.folderLama(jenis).catch(() => null);
    if (folderLamaId) {
      const isi = await drive.listFiles(folderLamaId).catch(() => []);
      const target = isi.find((f) => f.name === nama);
      if (target) { await drive.trash(target.id); sumber = sumber || 'lama'; }
    }
    const lokalAda = await lokal.get(jenis, kunci).catch(() => null);
    if (lokalAda) { await lokal.delete(jenis, kunci); sumber = sumber || 'lokal'; }
    await catatLog({ fitur, aksi, detail });
    return { sumber: sumber || 'lokal' };
  }

  /**
   * Pindahkan semua acuan lokal + folder lama (ECS2 & Shift) ke Drive
   * bersama, buat foldernya bila belum ada, bagikan ke akun Reports.
   * Sekali klik oleh akun yang punya data; sesudahnya akun lain melihatnya.
   */
  async function migrasiKeBersama(kunciDariNamaPerJenis) {
    const folder = await drive.folderBersama({ buat: true });
    if (!folder) {
      throw new Error(
        `Folder Drive bersama "${NAMA_FOLDER_BERSAMA}" tidak bisa dibuat akun ini. ` +
        'Periksa izin Google Drive saat login (centang semua izin), lalu coba lagi.'
      );
    }
    const hasil = { ecs2: 0, shift: 0, akses: folder.akses, rootId: folder.rootId };
    for (const jenis of ['ecs2', 'shift']) {
      const kunciDariNama = kunciDariNamaPerJenis[jenis];
      const isiBersama = await drive.listFiles(folder.sub[jenis]).catch(() => []);
      const namaBersama = new Set(isiBersama.map((f) => f.name));
      // Dari folder lama di Drive.
      const folderLamaId = await drive.folderLama(jenis).catch(() => null);
      if (folderLamaId && folderLamaId !== folder.sub[jenis]) {
        for (const f of await drive.listFiles(folderLamaId).catch(() => [])) {
          if (!kunciDariNama(f.name) || namaBersama.has(f.name)) continue;
          const buffer = await drive.download(f.id);
          await drive.upload(folder.sub[jenis], f.name, buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          namaBersama.add(f.name);
          hasil[jenis] += 1;
        }
      }
      // Dari IndexedDB browser ini.
      for (const item of await lokal.list(jenis).catch(() => [])) {
        if (namaBersama.has(item.nama)) { await lokal.delete(jenis, item.kunci).catch(() => {}); continue; }
        const buffer = await lokal.get(jenis, item.kunci);
        if (!buffer) continue;
        await drive.upload(folder.sub[jenis], item.nama, buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        await lokal.delete(jenis, item.kunci).catch(() => {});
        hasil[jenis] += 1;
      }
    }
    await catatLog({
      fitur: 'Data Bersama',
      aksi: 'Pindahkan acuan ke Drive Bersama',
      detail: `ECS2: ${hasil.ecs2} file, Shift: ${hasil.shift} file dipindahkan ke folder "${NAMA_FOLDER_BERSAMA}"`,
    });
    return hasil;
  }

  return { catatLog, daftarLog, daftarAcuan, simpanAcuan, ambilAcuan, hapusAcuan, migrasiKeBersama };
}
