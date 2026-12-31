/**
 * jadwalShiftStore.js — penyimpanan lokal (IndexedDB) file acuan shift
 * per periode. Dipakai bila folder Drive untuk acuan shift tidak bisa
 * ditentukan. Keterbatasan: hanya di browser + perangkat ini.
 */
const DB_NAMA = 'cfill-jadwal-shift';
const STORE = 'acuan-shift';

function bukaDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(DB_NAMA, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'kunci' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan lokal acuan shift.'));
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

export function kunciPeriode(bulan, tahun) {
  return `${tahun}-${String(bulan + 1).padStart(2, '0')}`;
}

export async function daftarAcuanShiftLokal() {
  const semua = await transaksi('readonly', (store) => store.getAll());
  return (semua || [])
    .map(({ kunci, nama, diperbarui }) => ({ kunci, nama, diperbarui }))
    .sort((a, b) => a.kunci.localeCompare(b.kunci));
}

export async function simpanAcuanShiftLokal(bulan, tahun, nama, buffer) {
  await transaksi('readwrite', (store) => store.put({
    kunci: kunciPeriode(bulan, tahun), nama, buffer, diperbarui: new Date().toISOString(),
  }));
}

export async function ambilAcuanShiftLokal(bulan, tahun) {
  const rec = await transaksi('readonly', (store) => store.get(kunciPeriode(bulan, tahun)));
  return rec?.buffer || null;
}

export async function hapusAcuanShiftLokal(bulan, tahun) {
  await transaksi('readwrite', (store) => store.delete(kunciPeriode(bulan, tahun)));
}
