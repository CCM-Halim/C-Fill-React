import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buatLayananDataBersama, buatEntriLog, filterLog, gabungDaftarAcuan, LABEL_LOKAL,
} from '../src/lib/dataBersama.js';

// Mock Drive bersama: satu "Drive" yang sama, dua akun dengan akses berbeda.
// Folder bersama hanya terlihat akun yang sudah dibagikan (aksesEditor),
// meniru pencarian nama global + share otomatis di dataBersamaService.
function buatMockDrive() {
  const folders = new Map(); // id -> {id, nama, aksesEditor:Set}
  const files = new Map(); // id -> {id, folderId, name, buffer, modifiedTime}
  let seq = 0;
  const folderLama = { ecs2: 'lama-ecs2', shift: 'lama-shift' };
  folders.set(folderLama.ecs2, { id: folderLama.ecs2, nama: 'ECS2', aksesEditor: new Set(['admin@contoh.id']) });
  folders.set(folderLama.shift, { id: folderLama.shift, nama: 'Shift', aksesEditor: new Set(['admin@contoh.id']) });
  return {
    folders, files, folderLama,
    adapterUntuk(email, { bisaBuatFolder = true } = {}) {
      const terlihat = (f) => f && f.aksesEditor.has(email);
      return {
        async folderBersama({ buat }) {
          let root = [...folders.values()].find((f) => f.nama === 'C-Fill Data Bersama Reports' && terlihat(f));
          if (!root && buat) {
            if (!bisaBuatFolder) return null;
            root = { id: `root-${++seq}`, nama: 'C-Fill Data Bersama Reports', aksesEditor: new Set([email]) };
            folders.set(root.id, root);
            // Share otomatis ke akun Reports lain (seperti service asli).
            root.aksesEditor.add('admin@contoh.id');
            root.aksesEditor.add('deputy@contoh.id');
            for (const nama of ['ECS2', 'Shift', 'Log Aktivitas']) {
              const sub = { id: `sub-${nama}-${++seq}`, nama, rootId: root.id, aksesEditor: root.aksesEditor };
              folders.set(sub.id, sub);
            }
          }
          if (!root) return null;
          const sub = {};
          for (const [jenis, nama] of Object.entries({ ecs2: 'ECS2', shift: 'Shift', log: 'Log Aktivitas' })) {
            sub[jenis] = [...folders.values()].find((f) => f.rootId === root.id && f.nama === nama)?.id || null;
          }
          return {
            rootId: root.id, sub,
            akses: [...root.aksesEditor].map((e) => ({ email: e, akses: 'editor' })),
          };
        },
        async folderLama(jenis) {
          const f = folders.get(folderLama[jenis]);
          return terlihat(f) ? f.id : null;
        },
        async listFiles(folderId) {
          return [...files.values()].filter((f) => f.folderId === folderId)
            .map(({ id, name, modifiedTime }) => ({ id, name, modifiedTime }));
        },
        async upload(folderId, nama, buffer) {
          const id = `file-${++seq}`;
          files.set(id, { id, folderId, name: nama, buffer, modifiedTime: '2026-12-31T16:00:00Z' });
          return { id };
        },
        async replace(id, nama, buffer) { files.get(id).buffer = buffer; },
        async download(id) { return files.get(id).buffer; },
        async downloadTeks(id) { return String(files.get(id).buffer); },
        async trash(id) { files.delete(id); },
      };
    },
  };
}

function buatMockLokal() {
  const data = new Map(); // jenis:kunci -> {kunci,nama,buffer,diperbarui}
  let pending = [];
  return {
    async list(jenis) {
      return [...data.entries()].filter(([k]) => k.startsWith(`${jenis}:`))
        .map(([, v]) => ({ kunci: v.kunci, nama: v.nama, diperbarui: v.diperbarui }));
    },
    async get(jenis, kunci) { return data.get(`${jenis}:${kunci}`)?.buffer || null; },
    async put(jenis, kunci, nama, buffer) {
      data.set(`${jenis}:${kunci}`, { kunci, nama, buffer, diperbarui: '2026-12-31T16:00:00Z' });
    },
    async delete(jenis, kunci) { data.delete(`${jenis}:${kunci}`); },
    async logPending() { return pending; },
    async simpanLogPending(e) { pending.push(e); },
    async bersihkanLogPending() { pending = []; },
  };
}

const kunciEcs2 = (nama) => (nama.match(/^ECS2-(\d{4})\.xlsx$/) || [])[1] || null;
const kunciShift = (nama) => (nama === 'Shift Januari 2027.xlsx' ? '2027-01' : null);

test('simpan acuan oleh admin, akun Reports lain membaca daftar yang sama', async () => {
  const drive = buatMockDrive();
  const admin = buatLayananDataBersama({
    drive: drive.adapterUntuk('admin@contoh.id'), lokal: buatMockLokal(), email: () => 'admin@contoh.id',
  });
  const deputy = buatLayananDataBersama({
    drive: drive.adapterUntuk('deputy@contoh.id'), lokal: buatMockLokal(), email: () => 'deputy@contoh.id',
  });
  const r = await admin.simpanAcuan('ecs2', '2027', 'ECS2-2027.xlsx', 'isi-ecs2-2027', {
    fitur: 'ECS-3', aksi: 'Upload acuan ECS2 2027', detail: 'ECS2-2027.xlsx',
  });
  assert.equal(r.sumber, 'bersama');
  const daftarDeputy = await deputy.daftarAcuan('ecs2', kunciEcs2);
  assert.equal(daftarDeputy.sumber, 'bersama');
  assert.deepEqual(daftarDeputy.daftar.map((d) => d.kunci), ['2027']);
  assert.equal(daftarDeputy.belumBersama.length, 0);
  const ambil = await deputy.ambilAcuan('ecs2', '2027', 'ECS2-2027.xlsx');
  assert.equal(ambil.buffer, 'isi-ecs2-2027');
  assert.equal(ambil.sumber, 'bersama');
});

test('log tercatat per aksi dengan email akun yang beraksi, terlihat akun lain', async () => {
  const drive = buatMockDrive();
  const admin = buatLayananDataBersama({
    drive: drive.adapterUntuk('admin@contoh.id'), lokal: buatMockLokal(), email: () => 'admin@contoh.id',
  });
  const deputy = buatLayananDataBersama({
    drive: drive.adapterUntuk('deputy@contoh.id'), lokal: buatMockLokal(), email: () => 'deputy@contoh.id',
  });
  await admin.simpanAcuan('ecs2', '2026', 'ECS2-2026.xlsx', 'x', {
    fitur: 'ECS-3', aksi: 'Upload acuan ECS2 2026', detail: 'ECS2-2026.xlsx',
  });
  await deputy.catatLog({ fitur: 'ECS-3', aksi: 'Generate ECS3 Januari 2027', detail: 'ECS_3 Januari' });
  const log = await admin.daftarLog({});
  assert.equal(log.sumber, 'bersama');
  assert.equal(log.daftar.length, 2);
  assert.ok(log.daftar.some((e) => e.email === 'admin@contoh.id' && e.aksi.includes('Upload acuan ECS2 2026')));
  assert.ok(log.daftar.some((e) => e.email === 'deputy@contoh.id' && e.aksi.includes('Generate ECS3')));
  const saring = await admin.daftarLog({ email: 'deputy@contoh.id' });
  assert.equal(saring.daftar.length, 1);
});

test('fallback lokal berlabel jelas dan terdeteksi belum bersama', async () => {
  const drive = buatMockDrive();
  const layanan = buatLayananDataBersama({
    drive: drive.adapterUntuk('admin@contoh.id', { bisaBuatFolder: false }),
    lokal: buatMockLokal(), email: () => 'admin@contoh.id',
  });
  const r = await layanan.simpanAcuan('ecs2', '2027', 'ECS2-2027.xlsx', 'x', {
    fitur: 'ECS-3', aksi: 'Upload acuan ECS2 2027', detail: 'ECS2-2027.xlsx',
  });
  assert.equal(r.sumber, 'lokal');
  assert.ok(r.peringatan.includes(LABEL_LOKAL));
  assert.ok(r.peringatan.includes('TIDAK akan'));
  const daftar = await layanan.daftarAcuan('ecs2', kunciEcs2);
  assert.equal(daftar.belumBersama.length, 1);
  assert.ok(daftar.catatan.includes('Pindahkan ke Drive Bersama'));
});

test('migrasi lokal + folder lama ke Drive bersama, akun lain langsung melihat', async () => {
  const drive = buatMockDrive();
  const lokalAdmin = buatMockLokal();
  await lokalAdmin.put('ecs2', '2026', 'ECS2-2026.xlsx', 'ecs2-2026-lokal');
  await lokalAdmin.put('ecs2', '2027', 'ECS2-2027.xlsx', 'ecs2-2027-lokal');
  // Satu file shift tertinggal di folder lama Drive.
  const adapterAdmin = drive.adapterUntuk('admin@contoh.id');
  await adapterAdmin.upload(drive.folderLama.shift, 'Shift Januari 2027.xlsx', 'shift-jan');
  const admin = buatLayananDataBersama({
    drive: adapterAdmin, lokal: lokalAdmin, email: () => 'admin@contoh.id',
  });
  const deputy = buatLayananDataBersama({
    drive: drive.adapterUntuk('deputy@contoh.id'), lokal: buatMockLokal(), email: () => 'deputy@contoh.id',
  });
  // Sebelum migrasi deputy tidak melihat apa-apa (persis keluhan user).
  assert.equal((await deputy.daftarAcuan('ecs2', kunciEcs2)).daftar.length, 0);
  const hasil = await admin.migrasiKeBersama({ ecs2: kunciEcs2, shift: kunciShift });
  assert.equal(hasil.ecs2, 2);
  assert.equal(hasil.shift, 1);
  const daftarDeputy = await deputy.daftarAcuan('ecs2', kunciEcs2);
  assert.deepEqual(daftarDeputy.daftar.map((d) => d.kunci), ['2026', '2027']);
  assert.equal(daftarDeputy.belumBersama.length, 0);
  assert.equal((await deputy.ambilAcuan('shift', '2027-01', 'Shift Januari 2027.xlsx')).buffer, 'shift-jan');
  // Lokal admin bersih sesudah migrasi, log migrasi tercatat.
  assert.equal((await lokalAdmin.list('ecs2')).length, 0);
  const log = await deputy.daftarLog({ fitur: 'Data Bersama' });
  assert.ok(log.daftar.some((e) => e.aksi.includes('Pindahkan acuan')));
});

test('gabung daftar + filter log murni', () => {
  const daftar = gabungDaftarAcuan({
    bersama: [{ kunci: '2027', nama: 'ECS2-2027.xlsx', id: 'a' }],
    lama: [{ kunci: '2026', nama: 'ECS2-2026.xlsx', id: 'b' }],
    lokal: [{ kunci: '2027', nama: 'ECS2-2027.xlsx' }, { kunci: '2028', nama: 'ECS2-2028.xlsx' }],
  }, (i) => i.kunci);
  assert.deepEqual(daftar.map((d) => [d.kunci, d.belumBersama]),
    [['2026', true], ['2027', false], ['2028', true]]);
  const entri = [
    buatEntriLog({ email: 'A@Contoh.id', fitur: 'ECS-3', aksi: 'x', waktu: new Date('2026-12-31T10:00:00Z') }),
    buatEntriLog({ email: 'b@contoh.id', fitur: 'Jadwal Shift', aksi: 'y', waktu: new Date('2026-12-31T11:00:00Z') }),
  ];
  assert.equal(filterLog(entri, { fitur: 'ECS-3' }).length, 1);
  assert.equal(filterLog(entri, {})[0].aksi, 'y');
});
