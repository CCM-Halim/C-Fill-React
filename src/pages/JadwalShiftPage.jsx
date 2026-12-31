import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import { BULAN_SHIFT, liburBulan, kunciTanggal, jumlahHari } from '../lib/jadwalShift';
import {
  daftarAcuanShift, simpanAcuanShift, hapusAcuanShift,
  infoAcuanUntuk, buatJadwalShift, periodeSebelumnya,
} from '../lib/jadwalShiftService';
import StatusDataBersama from '../components/StatusDataBersama';
import PilihTanggal from '../components/PilihTanggal';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Generate jadwal shift bulan berikutnya (khusus Reports).
 * Acuan = file shift bulan sebelumnya (pola akhir + klasemen menumpuk).
 * Aturan: maks 5 kerja min 2 libur, tidak jumping (Gilang hanya P->S),
 * tiap hari tiap shift minimal 2 orang reguler, target jam = hari kerja x8.
 * Personil khusus (di luar rentang total contoh, mis. Dandy/Aziz) barisnya
 * dikosongkan untuk diisi manual dan tidak ikut hitungan minimal 2.
 */
export default function JadwalShiftPage() {
  const { user } = useAuth();
  const showToast = useToast();
  const now = new Date();
  const berikut = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const [bulan, setBulan] = useState(berikut.getMonth());
  const [tahun, setTahun] = useState(berikut.getFullYear());
  const [acuan, setAcuan] = useState(null);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [hasil, setHasil] = useState(null);
  const urlRef = useRef(null);
  const fileRef = useRef(null);
  const [fileAcuan, setFileAcuan] = useState(null);
  const [libur, setLibur] = useState([]); // [{hari, nama}]
  const [liburBaru, setLiburBaru] = useState('');
  const [request, setRequest] = useState([]); // [{nama, hari, kode}]
  const [reqBaru, setReqBaru] = useState({ nama: '', hari: 1, kode: 'L' });
  const [penyesuaian, setPenyesuaian] = useState([]);
  const [adjBaru, setAdjBaru] = useState({ nama: '', hari: 1, jenis: 'long', shift: 'M', dari: 'P' });

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const muatAcuan = useCallback(async () => {
    try { setAcuan(await daftarAcuanShift()); } catch (e) { setError(e.message || String(e)); }
  }, []);
  const muatInfo = useCallback(async () => {
    try { setInfo(await infoAcuanUntuk(bulan, tahun)); } catch (e) { setInfo({ ada: false, prev: periodeSebelumnya(bulan, tahun), error: e.message }); }
  }, [bulan, tahun]);

  useEffect(() => { if (isReportsEmail(user?.email)) muatAcuan(); }, [user?.email, muatAcuan]);
  useEffect(() => { if (isReportsEmail(user?.email)) muatInfo(); }, [user?.email, muatInfo]);
  useEffect(() => { setLibur(liburBulan(bulan, tahun)); setHasil(null); }, [bulan, tahun]);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const prev = periodeSebelumnya(bulan, tahun);
  const tahunList = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2];
  const reguler = info?.reguler || [];

  async function uploadAcuan() {
    if (!fileAcuan) return;
    setBusy(true); setError(null);
    try {
      const r = await simpanAcuanShift(fileAcuan);
      showToast(r.peringatan || `Acuan Shift ${BULAN_SHIFT[r.bulan]} ${r.tahun} tersimpan di Drive Bersama: ${r.reguler.length} personil reguler`, Boolean(r.peringatan));
      setFileAcuan(null);
      if (fileRef.current) fileRef.current.value = '';
      await muatAcuan(); await muatInfo();
    } catch (e) {
      setError(e.message || String(e));
      showToast('Gagal menyimpan acuan shift', true);
    } finally { setBusy(false); }
  }

  async function hapusAcuan(b, t) {
    if (!window.confirm(`Hapus acuan Shift ${BULAN_SHIFT[b]} ${t}?`)) return;
    setBusy(true);
    try { await hapusAcuanShift(b, t); await muatAcuan(); await muatInfo(); }
    catch (e) { setError(e.message || String(e)); }
    finally { setBusy(false); }
  }

  async function generate() {
    setBusy(true); setError(null); setHasil(null);
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    try {
      const liburSet = new Set(libur.map((l) => kunciTanggal(tahun, bulan, l.hari)));
      const r = await buatJadwalShift({ bulan, tahun, liburSet, request, penyesuaian });
      const url = URL.createObjectURL(new Blob([r.berkas.buffer], { type: MIME_XLSX }));
      urlRef.current = url;
      setHasil({ ...r, url });
      showToast(`Shift ${BULAN_SHIFT[bulan]} ${tahun} jadi`);
      await muatAcuan();
    } catch (e) {
      setError(e.message || String(e));
      showToast('Gagal generate jadwal shift', true);
    } finally { setBusy(false); }
  }

  const selNama = (nilai, ubah) => (
    <select className="input" value={nilai} onChange={(e) => ubah(e.target.value)} disabled={busy || !reguler.length}>
      <option value="">Pilih personil</option>
      {reguler.map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  );

  return (
    <section>
      <div className="card">
        <div className="card-title">Acuan Shift Bulan Sebelumnya</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Upload file shift bulan sebelumnya sekali; pola akhir bulan itu dan klasemen pengganti liburnya
          jadi acuan generate bulan berikutnya. Hasil generate tersimpan otomatis sebagai acuan bulan
          berikutnya, jadi bulan depan tinggal generate lagi.
          {acuan?.sumber === 'bersama' && ' Acuan tersimpan di Drive Bersama Reports.'}
          {acuan?.catatan && ` ${acuan.catatan}`}
        </div>
        <StatusDataBersama belumBersama={acuan?.belumBersama?.length || 0}
          onSelesai={async () => { await muatAcuan(); await muatInfo(); }} />
        {acuan?.daftar?.length > 0 && (
          <div style={{ overflowX: 'auto', marginBottom: 14 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead><tr style={{ textAlign: 'left', color: 'var(--ink-soft)' }}>
                <th style={{ padding: '6px 8px 6px 0' }}>Periode acuan</th>
                <th style={{ padding: '6px 8px' }}>File</th>
                <th style={{ padding: '6px 0 6px 8px', textAlign: 'right' }} />
              </tr></thead>
              <tbody>
                {acuan.daftar.map((d) => (
                  <tr key={`${d.tahun}-${d.bulan}`} style={{ borderTop: '1px solid var(--border-soft)' }}>
                    <td style={{ padding: '6px 8px 6px 0' }}>{BULAN_SHIFT[d.bulan]} {d.tahun}</td>
                    <td style={{ padding: '6px 8px' }}>{d.nama}{d.belumBersama ? ' — BELUM BERSAMA (hanya di browser ini/folder lama)' : ''}</td>
                    <td style={{ padding: '6px 0 6px 8px', textAlign: 'right' }}>
                      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => hapusAcuan(d.bulan, d.tahun)}>Hapus</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="shift-acuan">File shift bulan sebelumnya (.xlsx)</label>
          <input id="shift-acuan" ref={fileRef} type="file" accept=".xlsx" className="input" disabled={busy}
            onChange={(e) => setFileAcuan(e.target.files?.[0] || null)} />
        </div>
        <button type="button" className="btn btn-primary" onClick={uploadAcuan} disabled={busy || !fileAcuan}>
          {busy ? 'Menyimpan...' : 'Simpan Acuan'}
        </button>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-title">Generate Jadwal Shift</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Maksimal 5 hari kerja, minimal 2 hari libur, tidak jumping (Gilang hanya boleh pagi ke siang),
          tiap hari tiap shift minimal 2 personil reguler. Personil khusus
          {info?.khusus?.length ? ` (${info.khusus.join(', ')})` : ''} barisnya dikosongkan untuk diisi manual.
          Sheet Shift Lebaran dihapus dari hasil.
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="shift-bulan">Bulan tujuan</label>
            <select id="shift-bulan" className="input" value={bulan} onChange={(e) => setBulan(Number(e.target.value))} disabled={busy}>
              {BULAN_SHIFT.map((b, i) => <option key={b} value={i}>{b}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="shift-tahun">Tahun</label>
            <select id="shift-tahun" className="input" value={tahun} onChange={(e) => setTahun(Number(e.target.value))} disabled={busy}>
              {tahunList.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        {info && !info.ada && (
          <p className="muted" role="alert" style={{ color: '#B4302F' }}>
            Acuan Shift {BULAN_SHIFT[prev.bulan]} {prev.tahun} belum ada. Upload dulu file shift bulan itu di atas.
            {info.error ? ` (${info.error})` : ''}
          </p>
        )}

        <div className="card-title-sm" style={{ marginTop: 16 }}>Libur nasional &amp; cuti bersama {BULAN_SHIFT[bulan]} {tahun}</div>
        <p className="muted">Dari daftar tetap di aplikasi; koreksi bila SKB terbaru berbeda. Weekend otomatis libur kalender.</p>
        {libur.length === 0 && <p className="muted">Tidak ada libur nasional/cuti bersama bulan ini di daftar tetap.</p>}
        <ul style={{ margin: '8px 0 8px 18px' }}>
          {libur.map((l) => (
            <li key={l.hari}>
              {l.hari} {BULAN_SHIFT[bulan]} — {l.nama}{' '}
              <button type="button" className="btn btn-secondary" disabled={busy}
                onClick={() => setLibur(libur.filter((x) => x.hari !== l.hari))}>Hapus</button>
            </li>
          ))}
        </ul>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="libur-baru">Tambah tanggal libur</label>
            <PilihTanggal id="libur-baru" bulan={bulan} tahun={tahun} hari={liburBaru ? Number(liburBaru) : null}
              disabled={busy} label="Tanggal libur tambahan"
              onChange={(hari) => setLiburBaru(String(hari))} />
          </div>
          <div className="field">
            <label>&nbsp;</label>
            <button type="button" className="btn btn-secondary" disabled={busy || !liburBaru}
              onClick={() => {
                const hari = Number(liburBaru);
                if (hari >= 1 && hari <= jumlahHari(bulan, tahun) && !libur.some((l) => l.hari === hari)) {
                  setLibur([...libur, { hari, nama: 'Libur (koreksi manual)' }].sort((a, b) => a.hari - b.hari));
                }
                setLiburBaru('');
              }}>Tambah Libur</button>
          </div>
        </div>

        <div className="card-title-sm" style={{ marginTop: 16 }}>Request libur / cuti</div>
        {request.length > 0 && (
          <ul style={{ margin: '8px 0 8px 18px' }}>
            {request.map((r, i) => (
              <li key={i}>{r.nama} — {r.hari} {BULAN_SHIFT[bulan]} — {r.kode === 'C' ? 'Cuti (C)' : 'Libur (L)'}{' '}
                <button type="button" className="btn btn-secondary" disabled={busy}
                  onClick={() => setRequest(request.filter((_, j) => j !== i))}>Hapus</button>
              </li>
            ))}
          </ul>
        )}
        <div className="field-grid">
          <div className="field"><label>Personil</label>{selNama(reqBaru.nama, (v) => setReqBaru({ ...reqBaru, nama: v }))}</div>
          <div className="field"><label>Tanggal</label>
            <PilihTanggal bulan={bulan} tahun={tahun} hari={reqBaru.hari} disabled={busy}
              label="Tanggal request libur"
              onChange={(hari) => setReqBaru({ ...reqBaru, hari })} /></div>
          <div className="field"><label>Jenis</label>
            <select className="input" value={reqBaru.kode} onChange={(e) => setReqBaru({ ...reqBaru, kode: e.target.value })} disabled={busy}>
              <option value="L">Libur (L)</option><option value="C">Cuti (C)</option>
            </select></div>
          <div className="field"><label>&nbsp;</label>
            <button type="button" className="btn btn-secondary" disabled={busy || !reqBaru.nama}
              onClick={() => setRequest([...request, reqBaru])}>Tambah Request</button></div>
        </div>

        <div className="card-title-sm" style={{ marginTop: 16 }}>Penyesuaian klasemen (long shift / geser shift)</div>
        <p className="muted">
          Long shift dicatat hanya shift di luar jadwalnya; geser shift dicatat selisih jamnya.
          Tanggalnya masuk klasemen pengganti libur berwarna sesuai shift tujuan.
        </p>
        {penyesuaian.length > 0 && (
          <ul style={{ margin: '8px 0 8px 18px' }}>
            {penyesuaian.map((a, i) => (
              <li key={i}>{a.nama} — {a.hari} {BULAN_SHIFT[bulan]} — {a.jenis === 'long' ? `long shift ${a.shift}` : `geser ${a.dari} ke ${a.shift}`}{' '}
                <button type="button" className="btn btn-secondary" disabled={busy}
                  onClick={() => setPenyesuaian(penyesuaian.filter((_, j) => j !== i))}>Hapus</button>
              </li>
            ))}
          </ul>
        )}
        <div className="field-grid">
          <div className="field"><label>Personil</label>{selNama(adjBaru.nama, (v) => setAdjBaru({ ...adjBaru, nama: v }))}</div>
          <div className="field"><label>Tanggal</label>
            <PilihTanggal bulan={bulan} tahun={tahun} hari={adjBaru.hari} disabled={busy}
              label="Tanggal penyesuaian klasemen"
              onChange={(hari) => setAdjBaru({ ...adjBaru, hari })} /></div>
          <div className="field"><label>Jenis</label>
            <select className="input" value={adjBaru.jenis} onChange={(e) => setAdjBaru({ ...adjBaru, jenis: e.target.value })} disabled={busy}>
              <option value="long">Long shift (tambahan)</option><option value="geser">Geser shift</option>
            </select></div>
          {adjBaru.jenis === 'geser' && (
            <div className="field"><label>Dari shift</label>
              <select className="input" value={adjBaru.dari} onChange={(e) => setAdjBaru({ ...adjBaru, dari: e.target.value })} disabled={busy}>
                <option value="P">Pagi</option><option value="S">Siang</option><option value="M">Malam</option>
              </select></div>
          )}
          <div className="field"><label>{adjBaru.jenis === 'long' ? 'Shift tambahan' : 'Ke shift'}</label>
            <select className="input" value={adjBaru.shift} onChange={(e) => setAdjBaru({ ...adjBaru, shift: e.target.value })} disabled={busy}>
              <option value="P">Pagi</option><option value="S">Siang</option><option value="M">Malam</option>
            </select></div>
          <div className="field"><label>&nbsp;</label>
            <button type="button" className="btn btn-secondary" disabled={busy || !adjBaru.nama}
              onClick={() => setPenyesuaian([...penyesuaian, adjBaru])}>Tambah Penyesuaian</button></div>
        </div>

        <button type="button" className="btn btn-primary" style={{ marginTop: 16 }} onClick={generate}
          disabled={busy || !info?.ada}>
          {busy ? 'Menggenerate...' : `Generate Shift ${BULAN_SHIFT[bulan]} ${tahun}`}
        </button>
      </div>

      {error && (
        <div className="card" role="alert" style={{ marginTop: 14, borderColor: '#F1B5B4' }}>
          <div className="card-title-sm" style={{ color: '#B4302F' }}>Tidak bisa generate jadwal shift</div>
          <div className="muted" style={{ whiteSpace: 'pre-wrap' }}>{error}</div>
        </div>
      )}

      {hasil && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="card-title">Shift {BULAN_SHIFT[bulan]} {tahun} siap</div>
          <p style={{ marginBottom: 10 }}>
            Target jam {hasil.ringkasan.target.jam} jam ({hasil.ringkasan.target.hariKerja} hari kerja x 8).
            Minimal per shift per hari: {Math.min(...hasil.ringkasan.perHari.flatMap((h) => [h.P, h.S, h.M]))} orang.
            Pelanggaran aturan: {hasil.ringkasan.pelanggaran.length}.
            {hasil.sumberSimpan
              ? ` Hasil tersimpan sebagai acuan ${hasil.sumberSimpan === 'drive' ? 'Drive' : 'lokal'} untuk bulan berikutnya.`
              : ' Hasil belum tersimpan sebagai acuan; upload file hasil ini bulan depan sebagai acuan.'}
          </p>
          <div style={{ overflowX: 'auto', marginBottom: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead><tr style={{ textAlign: 'left', color: 'var(--ink-soft)' }}>
                <th style={{ padding: '6px 8px 6px 0' }}>Nama</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>P/S/M/L/C</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Jam</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>Selisih target</th>
                <th style={{ padding: '6px 8px', textAlign: 'right' }}>PIC</th>
                <th style={{ padding: '6px 0 6px 8px', textAlign: 'right' }}>Klasemen</th>
              </tr></thead>
              <tbody>
                {hasil.ringkasan.perOrang.map((o) => (
                  <tr key={o.nama} style={{ borderTop: '1px solid var(--border-soft)' }}>
                    <td style={{ padding: '6px 8px 6px 0' }}>{o.nama}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{o.hitung.P}/{o.hitung.S}/{o.hitung.M}/{o.hitung.L}/{o.hitung.C}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{o.jam}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{o.selisih > 0 ? `+${o.selisih}` : o.selisih}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{hasil.totalPic[o.nama]}</td>
                    <td style={{ padding: '6px 0 6px 8px', textAlign: 'right' }}>
                      {hasil.klasemenBulan[o.nama].deltaJam > 0 ? `+${hasil.klasemenBulan[o.nama].deltaJam}` : hasil.klasemenBulan[o.nama].deltaJam} jam
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <a className="btn btn-primary" href={hasil.url} download={hasil.berkas.nama}>
            Unduh {hasil.berkas.nama}
          </a>
        </div>
      )}
    </section>
  );
}
