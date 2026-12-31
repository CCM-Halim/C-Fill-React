import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from './Toast';
import { statusDataBersama } from '../lib/dataBersamaService';
import { pindahkanAcuanKeBersama } from '../lib/ecs3Service';

/**
 * Panel status Drive bersama Reports + tombol migrasi sekali klik.
 * Ditampilkan di halaman ECS-3 dan Jadwal Shift. `belumBersama` = jumlah
 * acuan yang masih lokal/folder lama; `onSelesai` dipanggil sesudah migrasi
 * supaya halaman memuat ulang daftar acuannya.
 */
export default function StatusDataBersama({ belumBersama = 0, onSelesai }) {
  const showToast = useToast();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const muat = useCallback(async () => {
    try { setStatus(await statusDataBersama()); } catch (e) { setError(e.message || String(e)); }
  }, []);
  useEffect(() => { muat(); }, [muat]);

  async function migrasi() {
    setBusy(true); setError(null);
    try {
      const r = await pindahkanAcuanKeBersama();
      showToast(`Acuan dipindahkan ke Drive Bersama: ECS2 ${r.ecs2} file, Shift ${r.shift} file. Akun Reports lain sekarang bisa melihatnya.`);
      await muat();
      if (onSelesai) await onSelesai();
    } catch (e) {
      setError(e.message || String(e));
      showToast('Gagal memindahkan acuan ke Drive Bersama', true);
    } finally {
      setBusy(false);
    }
  }

  const perluMigrasi = belumBersama > 0 || (status && !status.tersedia);
  return (
    <div
      role={perluMigrasi ? 'alert' : undefined}
      style={{
        marginBottom: 14, padding: '10px 12px', borderRadius: 8,
        border: `1px solid ${perluMigrasi ? '#B4302F' : 'var(--border-soft)'}`,
        background: perluMigrasi ? 'rgba(180,48,47,0.07)' : 'transparent',
      }}
    >
      <strong>Data bersama Reports (Drive)</strong>
      <div className="muted" style={{ marginTop: 4 }}>
        {status ? status.pesan : 'Memeriksa folder Drive bersama...'}
        {status?.linkFolder && (
          <> <a href={status.linkFolder} target="_blank" rel="noreferrer">Buka folder bersama di Drive</a>.</>
        )}
      </div>
      {status?.akses?.length > 0 && (
        <ul className="muted" style={{ margin: '6px 0 0 18px' }}>
          {status.akses.map((a) => (
            <li key={a.email}>
              {a.email}: {a.akses === 'editor' ? 'Editor' : a.akses === 'reader' ? 'hanya lihat' : a.akses === 'belum' ? 'BELUM punya akses' : 'tidak diketahui'}
              {a.catatan ? ` (${a.catatan})` : ''}
            </li>
          ))}
        </ul>
      )}
      {belumBersama > 0 && (
        <div style={{ marginTop: 8, color: '#B4302F' }}>
          {belumBersama} acuan masih hanya di browser ini/folder lama dan TIDAK terlihat akun Reports lain.
        </div>
      )}
      {error && <div style={{ marginTop: 8, color: '#B4302F', whiteSpace: 'pre-wrap' }}>{error}</div>}
      <div style={{ marginTop: 10 }}>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={migrasi}>
          {busy ? 'Memindahkan...' : 'Pindahkan Acuan Lokal ke Drive Bersama'}
        </button>
      </div>
    </div>
  );
}
