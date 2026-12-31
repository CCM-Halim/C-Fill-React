/**
 * ecs2Store.js — penyimpanan lokal (IndexedDB) acuan ECS2 per tahun.
 * Dipakai bila folder Drive untuk ECS2 tidak bisa ditentukan (template
 * ECS3 tidak di Drive / folder induknya tidak bisa diakses akun ini).
 * Keterbatasan: hanya tersimpan di browser + perangkat ini, tidak ikut
 * ke akun Reports lain. Jalur utama tetap Drive (lihat ecs3Service.js).
 */

const DB_NAMA = 'cfill-ecs2';
const STORE = 'ecs2-per-tahun';

function bukaDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(DB_NAMA, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'tahun' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan lokal ECS2.'));
  });
}

async function transaksi(mode, jalan) {
  const db = await bukaDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let hasil;
      const req = jalan(store, (v) => { hasil = v; });
      if (req) {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }
      tx.oncomplete = () => resolve(hasil);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Daftar acuan lokal: [{ tahun, nama, diperbarui }] urut tahun. */
export async function daftarEcs2Lokal() {
  const semua = await transaksi('readonly', (store) => store.getAll());
  return (semua || [])
    .map(({ tahun, nama, diperbarui }) => ({ tahun, nama, diperbarui }))
    .sort((a, b) => a.tahun - b.tahun);
}

export async function simpanEcs2Lokal(tahun, nama, buffer) {
  await transaksi('readwrite', (store) => store.put({
    tahun, nama, buffer, diperbarui: new Date().toISOString(),
  }));
}

/** Buffer acuan tahun itu, atau null bila belum ada. */
export async function ambilEcs2Lokal(tahun) {
  const rec = await transaksi('readonly', (store) => store.get(tahun));
  return rec?.buffer || null;
}

export async function hapusEcs2Lokal(tahun) {
  await transaksi('readwrite', (store) => store.delete(tahun));
}
