import React, { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import { BULAN_ECS3 } from '../lib/ecs3';
import { buatEcs3, ECS3_TEMPLATE_FILE_ID } from '../lib/ecs3Service';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * ECS-3 otomatis (khusus admin): membaca "Jadwal Kunjungan MR" bulan yang dipilih
 * (file yang sama dengan Dashboard) lalu mengisi template ECS-3.
 * Aturan pengisian ada di lib/ecs3.js.
 */
export default function Ecs3Page() {
  const { user } = useAuth();
  const showToast = useToast();
  const now = new Date();
  const [bulan, setBulan] = useState(now.getMonth());
  const [tahun, setTahun] = useState(now.getFullYear());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [hasil, setHasil] = useState(null); // { nama, ringkasan, url }
  const urlRef = useRef([]);
  const fileRef = useRef(null);
  const [fileTemplate, setFileTemplate] = useState(null);

  // Bebaskan memori file hasil saat halaman ditutup / hasil diganti.
  useEffect(() => () => { urlRef.current.forEach((u) => URL.revokeObjectURL(u)); }, []);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const butuhFile = !ECS3_TEMPLATE_FILE_ID;
  const tahunList = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];

  async function susun() {
    setBusy(true); setError(null); setHasil(null);
    urlRef.current.forEach((u) => URL.revokeObjectURL(u)); urlRef.current = [];
    try {
      const templateBuffer = fileTemplate ? await fileTemplate.arrayBuffer() : null;
      const r = await buatEcs3({ bulan, tahun, templateBuffer });
      const buatUrl = (b) => URL.createObjectURL(new Blob([b.buffer], { type: MIME_XLSX }));
      const prepared = { nama: r.berkas.prepared.nama, url: buatUrl(r.berkas.prepared) };
      const completed = { nama: r.berkas.completed.nama, url: buatUrl(r.berkas.completed) };
      urlRef.current = [prepared.url, completed.url];
      setHasil({ ringkasan: r.ringkasan, prepared, completed });
    } catch (e) {
      setError(e.message || String(e));
      showToast('Gagal menyusun ECS-3', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="card">
        <div className="card-title">ECS-3 Otomatis</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Mengisi ECS-3 dari sheet Jadwal Kunjungan MR bulan yang dipilih. Scheduled dihitung dari semua
          pekerjaan bertag periode, Completed hanya yang Status Kegiatan-nya Finish. Tersedia dua versi:
          Completed (lengkap) dan Prepared (hanya Scheduled).
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="ecs3-bulan">Bulan</label>
            <select id="ecs3-bulan" className="input" value={bulan} onChange={(e) => setBulan(Number(e.target.value))} disabled={busy}>
              {BULAN_ECS3.map((b, i) => <option key={b} value={i}>{b}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ecs3-tahun">Tahun</label>
            <select id="ecs3-tahun" className="input" value={tahun} onChange={(e) => setTahun(Number(e.target.value))} disabled={busy}>
              {tahunList.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>

        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="ecs3-template">{butuhFile ? 'File template ECS-3 (.xlsx)' : 'Template lain (opsional)'}</label>
          <input
            id="ecs3-template"
            ref={fileRef}
            type="file"
            accept=".xlsx"
            className="input"
            disabled={busy}
            onChange={(e) => setFileTemplate(e.target.files?.[0] || null)}
          />
          <span className="muted">
            {butuhFile
              ? 'VITE_ECS3_TEMPLATE_FILE_ID belum diatur, jadi pilih file master ECS-3 dari perangkat.'
              : 'Kosongkan untuk memakai template master di Drive.'}
          </span>
        </div>

        <button type="button" className="btn btn-primary" onClick={susun} disabled={busy || (butuhFile && !fileTemplate)}>
          {busy ? 'Menyusun...' : 'Susun ECS-3'}
        </button>
      </div>

      {error && (
        <div className="card" role="alert" style={{ marginTop: 14, borderColor: '#F1B5B4' }}>
          <div className="card-title-sm" style={{ color: '#B4302F' }}>Tidak bisa menyusun ECS-3</div>
          <div className="muted" style={{ whiteSpace: 'pre-wrap' }}>{error}</div>
        </div>
      )}

      {hasil && <HasilEcs3 hasil={hasil} bulan={bulan} tahun={tahun} />}
    </section>
  );
}

function HasilEcs3({ hasil, bulan, tahun }) {
  const { ringkasan: r } = hasil;
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-title">ECS-3 {BULAN_ECS3[bulan]} {tahun} siap</div>
      <p style={{ marginBottom: 10 }}>
        <strong>{r.total}</strong> pekerjaan terbaca: <strong>{r.selesai}</strong> Finish, <strong>{r.belum}</strong> Not Yet.
      </p>

      <div style={{ overflowX: 'auto', marginBottom: 12 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--ink-soft)' }}>
              <th style={{ padding: '6px 8px 6px 0' }}>Jenis lokasi</th>
              <th style={{ padding: '6px 8px', textAlign: 'right' }}>Scheduled</th>
              <th style={{ padding: '6px 0 6px 8px', textAlign: 'right' }}>Completed</th>
            </tr>
          </thead>
          <tbody>
            {r.kunjungan.map((k) => (
              <tr key={k.kat} style={{ borderTop: '1px solid var(--border-soft)' }}>
                <td style={{ padding: '6px 8px 6px 0' }}>{k.label}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right' }}>{k.jadwal}</td>
                <td style={{ padding: '6px 0 6px 8px', textAlign: 'right' }}>{k.selesai}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {r.tanpaTag > 0 && (
        <p className="muted" style={{ marginBottom: 10 }}>
          {r.tanpaTag} baris jadwal tanpa tag periode (mis. pendampingan) tidak ikut diisi.
        </p>
      )}

      {r.peringatan.length > 0 && (
        <details style={{ marginBottom: 12 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            {'\u26A0\uFE0F'} {r.peringatan.length} catatan perlu dicek
          </summary>
          <ul style={{ margin: '8px 0 0 18px' }}>
            {r.peringatan.map((p, i) => <li key={i} className="muted">{p.pesan}</li>)}
          </ul>
        </details>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <a className="btn btn-primary" href={hasil.completed.url} download={hasil.completed.nama}>
          Unduh Completed (Scheduled + Completed)
        </a>
        <a className="btn btn-secondary" href={hasil.prepared.url} download={hasil.prepared.nama}>
          Unduh Prepared (hanya Scheduled)
        </a>
        <span className="muted">{hasil.completed.nama}<br />{hasil.prepared.nama}</span>
      </div>
    </div>
  );
}
