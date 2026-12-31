import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { isReportsEmail, REPORTS_EMAILS } from '../config/access';
import { daftarLogReports } from '../lib/dataBersamaService';
import StatusDataBersama from '../components/StatusDataBersama';

/**
 * Log Aktivitas Reports: setiap pergerakan data (upload/ganti/hapus acuan
 * ECS2 & Shift, generate ECS3/Shift/Jadwal MR, simpan laporan/quality,
 * migrasi) tercatat di folder Drive bersama, satu file per entri,
 * append-only dari sisi aplikasi (tidak bisa diedit dari UI ini).
 */
export default function LogAktivitasPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fitur, setFitur] = useState('');
  const [email, setEmail] = useState('');

  const muat = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      setData(await daftarLogReports({ fitur, email }));
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  }, [fitur, email]);

  useEffect(() => { if (isReportsEmail(user?.email)) muat(); }, [user?.email, muat]);

  const fiturList = useMemo(
    () => [...new Set((data?.daftar || []).map((d) => d.fitur))].sort(),
    [data],
  );

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  return (
    <section>
      <div className="card">
        <div className="card-title">Log Aktivitas Reports</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Setiap pergerakan data di menu Reports tercatat di sini: siapa, kapan, dan aksi apa.
          Log tersimpan di folder Drive bersama dan hanya bisa ditambah dari aplikasi, tidak bisa
          diedit atau dihapus dari halaman ini.
          {data?.sumber === 'lokal' && ' Folder bersama belum ditemukan untuk akun ini, yang tampil hanya antrean log lokal browser ini.'}
        </div>

        <StatusDataBersama onSelesai={muat} />

        <div className="field-grid">
          <div className="field">
            <label htmlFor="log-fitur">Fitur</label>
            <select id="log-fitur" className="input" value={fitur} onChange={(e) => setFitur(e.target.value)} disabled={busy}>
              <option value="">Semua fitur</option>
              {fiturList.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="log-akun">Akun</label>
            <select id="log-akun" className="input" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy}>
              <option value="">Semua akun</option>
              {REPORTS_EMAILS.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
        </div>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={muat} style={{ marginBottom: 14 }}>
          {busy ? 'Memuat...' : 'Muat Ulang'}
        </button>

        {error && (
          <div className="muted" role="alert" style={{ marginBottom: 12, color: '#B4302F', whiteSpace: 'pre-wrap' }}>{error}</div>
        )}

        {data && data.daftar.length > 0 ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-soft)' }}>
                  <th style={{ padding: '6px 8px 6px 0' }}>Waktu</th>
                  <th style={{ padding: '6px 8px' }}>Akun</th>
                  <th style={{ padding: '6px 8px' }}>Fitur</th>
                  <th style={{ padding: '6px 8px' }}>Aksi</th>
                  <th style={{ padding: '6px 0 6px 8px' }}>Detail</th>
                </tr>
              </thead>
              <tbody>
                {data.daftar.map((d) => (
                  <tr key={d.id || `${d.waktu}-${d.aksi}`} style={{ borderTop: '1px solid var(--border-soft)' }}>
                    <td style={{ padding: '6px 8px 6px 0', whiteSpace: 'nowrap' }}>
                      {new Date(d.waktu).toLocaleString('id-ID')}
                      {d.pending ? ' (antre lokal)' : ''}
                    </td>
                    <td style={{ padding: '6px 8px' }}>{d.email}</td>
                    <td style={{ padding: '6px 8px' }}>{d.fitur}</td>
                    <td style={{ padding: '6px 8px' }}>{d.aksi}</td>
                    <td style={{ padding: '6px 0 6px 8px' }}>{d.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">{data ? 'Belum ada log aktivitas yang cocok.' : 'Memuat log aktivitas...'}</p>
        )}
      </div>
    </section>
  );
}
