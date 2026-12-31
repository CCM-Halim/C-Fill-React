import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import { BULAN_ECS3 } from '../lib/ecs3';
import { buatEcs3, daftarEcs2, simpanEcs2, hapusEcs2, ECS3_TEMPLATE_FILE_ID } from '../lib/ecs3Service';
import StatusDataBersama from '../components/StatusDataBersama';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * ECS-3 otomatis (khusus Reports).
 * ECS2 = rencana pekerjaan tahunan, diupload sekali per tahun sebagai acuan.
 * ECS3 = rencana + realisasi bulanan: daftar item kolom C-H diturunkan dari
 * ECS2 tahun itu (hanya item yang terjadwal bulan tersebut), angka
 * Scheduled/Completed per tanggal dari Jadwal Kunjungan MR, baris
 * Maintenance bulanan dipertahankan dari template master.
 */
export default function Ecs3Page() {
  const { user } = useAuth();
  const showToast = useToast();
  const now = new Date();
  const [bulan, setBulan] = useState(now.getMonth());
  const [tahun, setTahun] = useState(now.getFullYear());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [hasil, setHasil] = useState(null);
  const urlRef = useRef([]);
  const [fileTemplate, setFileTemplate] = useState(null);

  const [acuan, setAcuan] = useState(null); // { sumber, daftar, catatan }
  const [acuanError, setAcuanError] = useState(null);
  const [tahunUpload, setTahunUpload] = useState(now.getFullYear());
  const [fileEcs2, setFileEcs2] = useState(null);
  const [busyAcuan, setBusyAcuan] = useState(false);
  const fileEcs2Ref = useRef(null);

  useEffect(() => () => { urlRef.current.forEach((u) => URL.revokeObjectURL(u)); }, []);

  const muatAcuan = useCallback(async () => {
    try {
      setAcuan(await daftarEcs2());
      setAcuanError(null);
    } catch (e) {
      setAcuanError(e.message || String(e));
    }
  }, []);
  useEffect(() => { if (isReportsEmail(user?.email)) muatAcuan(); }, [user?.email, muatAcuan]);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const butuhFile = !ECS3_TEMPLATE_FILE_ID;
  const tahunTersedia = acuan?.daftar?.map((d) => d.tahun) || [];
  const tahunList = [...new Set([
    now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(),
    now.getFullYear() + 1, now.getFullYear() + 2, ...tahunTersedia,
  ])].sort((a, b) => a - b);
  const acuanTahunIni = tahunTersedia.includes(tahun);

  async function uploadEcs2() {
    if (!fileEcs2) return;
    setBusyAcuan(true); setAcuanError(null);
    try {
      const r = await simpanEcs2(tahunUpload, fileEcs2);
      showToast(r.peringatan || `ECS2 ${r.tahun} tersimpan di Drive Bersama: ${r.totalItem} item, ${r.terjadwal} terjadwal dalam setahun. Akun Reports lain bisa melihatnya.`, Boolean(r.peringatan));
      setFileEcs2(null);
      if (fileEcs2Ref.current) fileEcs2Ref.current.value = '';
      setTahun(tahunUpload);
      await muatAcuan();
    } catch (e) {
      setAcuanError(e.message || String(e));
      showToast('Gagal menyimpan ECS2', true);
    } finally {
      setBusyAcuan(false);
    }
  }

  async function hapusAcuan(t) {
    if (!window.confirm(`Hapus acuan ECS2 tahun ${t}? ECS3 bulan-bulan ${t} tidak bisa digenerate sampai ECS2 ${t} diupload lagi.`)) return;
    setBusyAcuan(true); setAcuanError(null);
    try {
      await hapusEcs2(t);
      showToast(`Acuan ECS2 ${t} dihapus`);
      await muatAcuan();
    } catch (e) {
      setAcuanError(e.message || String(e));
      showToast('Gagal menghapus acuan ECS2', true);
    } finally {
      setBusyAcuan(false);
    }
  }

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
        <div className="card-title">Acuan ECS2 per Tahun</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          ECS2 adalah rencana pekerjaan tahunan. Upload sekali untuk tiap tahun: ECS2 2027 menjadi acuan
          item ECS3 bulan-bulan 2027, ECS2 2028 untuk 2028, dan seterusnya. Item tambahan di ECS2 tahun
          itu otomatis ikut ke ECS3, hanya item yang terjadwal pada bulan tersebut yang tampil.
          {acuan?.sumber === 'bersama' && ' Acuan tersimpan di Drive Bersama Reports, jadi dipakai semua bulan dan akun Reports.'}
          {acuan?.catatan && ` ${acuan.catatan}`}
        </div>

        <StatusDataBersama belumBersama={acuan?.belumBersama?.length || 0} onSelesai={muatAcuan} />

        {acuanError && (
          <div className="muted" role="alert" style={{ marginBottom: 12, color: '#B4302F', whiteSpace: 'pre-wrap' }}>{acuanError}</div>
        )}

        {acuan && acuan.daftar.length > 0 ? (
          <div style={{ overflowX: 'auto', marginBottom: 14 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-soft)' }}>
                  <th style={{ padding: '6px 8px 6px 0' }}>Tahun acuan</th>
                  <th style={{ padding: '6px 8px' }}>File</th>
                  <th style={{ padding: '6px 8px' }}>Terakhir diubah</th>
                  <th style={{ padding: '6px 0 6px 8px', textAlign: 'right' }} />
                </tr>
              </thead>
              <tbody>
                {acuan.daftar.map((d) => (
                  <tr key={d.tahun} style={{ borderTop: '1px solid var(--border-soft)' }}>
                    <td style={{ padding: '6px 8px 6px 0' }}><strong>ECS2 {d.tahun}</strong></td>
                    <td style={{ padding: '6px 8px' }}>{d.nama}{d.belumBersama ? ' — BELUM BERSAMA (hanya di browser ini/folder lama)' : ''}</td>
                    <td style={{ padding: '6px 8px' }}>{d.diperbarui ? new Date(d.diperbarui).toLocaleString('id-ID') : '-'}</td>
                    <td style={{ padding: '6px 0 6px 8px', textAlign: 'right' }}>
                      <button type="button" className="btn btn-secondary" disabled={busyAcuan} onClick={() => hapusAcuan(d.tahun)}>
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted" style={{ marginBottom: 14 }}>
            {acuan ? 'Belum ada acuan ECS2 yang tersimpan. Upload ECS2 tahun berjalan dulu di bawah ini.' : 'Memuat daftar acuan ECS2...'}
          </p>
        )}

        <div className="field-grid">
          <div className="field">
            <label htmlFor="ecs2-tahun">Tahun ECS2</label>
            <select id="ecs2-tahun" className="input" value={tahunUpload} onChange={(e) => setTahunUpload(Number(e.target.value))} disabled={busyAcuan}>
              {tahunList.map((t) => <option key={t} value={t}>{t}{tahunTersedia.includes(t) ? ' (sudah ada, akan diganti)' : ''}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ecs2-file">File ECS2 (.xlsx)</label>
            <input
              id="ecs2-file"
              ref={fileEcs2Ref}
              type="file"
              accept=".xlsx"
              className="input"
              disabled={busyAcuan}
              onChange={(e) => setFileEcs2(e.target.files?.[0] || null)}
            />
          </div>
        </div>
        <button type="button" className="btn btn-primary" onClick={uploadEcs2} disabled={busyAcuan || !fileEcs2}>
          {busyAcuan ? 'Menyimpan...' : `Simpan ECS2 ${tahunUpload} sebagai acuan`}
        </button>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-title">ECS-3 Otomatis</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Daftar item ECS3 (kolom C-H) dibuat dari ECS2 tahun yang dipilih, hanya item yang terjadwal
          bulan itu, termasuk item 2 Years dan 3 Years pada bulan terjadwalnya. Baris Maintenance
          bulanan tetap dari template master. Scheduled dihitung dari semua pekerjaan bertag periode
          di Jadwal Kunjungan MR, Completed hanya yang Status Kegiatan-nya Finish. Tersedia dua versi:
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

        {acuan && !acuanTahunIni && (
          <p className="muted" role="alert" style={{ marginBottom: 14, color: '#B4302F' }}>
            Acuan ECS2 tahun {tahun} belum ada. Upload dulu ECS2 {tahun} di menu di atas, baru ECS3 {BULAN_ECS3[bulan]} {tahun} bisa digenerate.
          </p>
        )}

        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="ecs3-template">{butuhFile ? 'File template ECS-3 (.xlsx)' : 'Template lain (opsional)'}</label>
          <input
            id="ecs3-template"
            type="file"
            accept=".xlsx"
            className="input"
            disabled={busy}
            onChange={(e) => setFileTemplate(e.target.files?.[0] || null)}
          />
          <span className="muted">
            {butuhFile
              ? 'VITE_ECS3_TEMPLATE_FILE_ID belum diatur, jadi pilih file master ECS-3 dari perangkat. Template hanya menentukan format kolom I ke kanan, header, tanda tangan, dan baris Maintenance bulanan.'
              : 'Kosongkan untuk memakai template master di Drive. Template hanya menentukan format kolom I ke kanan, header, tanda tangan, dan baris Maintenance bulanan; daftar itemnya dari ECS2.'}
          </span>
        </div>

        <button type="button" className="btn btn-primary" onClick={susun} disabled={busy || (butuhFile && !fileTemplate) || (acuan && !acuanTahunIni)}>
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
        Item dari <strong>ECS2 {r.ecs2.tahun}</strong>: semua <strong>{r.ecs2.totalItem}</strong> item tampil,
        {' '}<strong>{r.ecs2.itemBulan}</strong> di antaranya terjadwal bulan ini; yang tidak terjadwal tampil
        dengan kolom H sampai Total kosong. Jadwal Kunjungan MR terbaca <strong>{r.total}</strong> pekerjaan:
        {' '}<strong>{r.selesai}</strong> Finish, <strong>{r.belum}</strong> Not Yet.
        {r.ecs2.rencanaTidakSama > 0 && (
          <> Ada <strong>{r.ecs2.rencanaTidakSama}</strong> item yang total Scheduled-nya tidak sama dengan rencana ECS2 bulan ini, lihat catatan di bawah.</>
        )}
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
