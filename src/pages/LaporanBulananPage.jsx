import React, { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import {
  BULAN_ID, KONDISI_UMUM_BAWAAN, KENDALA_BAWAAN, RENCANA_BULAN_DEPAN_BAWAAN,
  namaFileLaporan,
} from '../lib/laporanBulanan';
import { muatDataLaporan, simpanLaporanKeDrive } from '../lib/laporanBulananService';
import { buatDocxLaporan } from '../lib/laporanBulananDocx';

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const keBaris = (teks) => teks.split('\n').map((s) => s.trim()).filter(Boolean);

/**
 * Laporan Bulanan (khusus admin): generate .docx mengikuti template laporan
 * UPT CCM Halim. Data otomatis: progres jadwal, gangguan, CP konstruksi,
 * pekerjaan luar rencana, kehadiran Shift BIPO. Narasi (kondisi umum,
 * kendala, rencana bulan depan) diisi manual di halaman ini.
 * Generate hanya aktif mulai tanggal 28; ada override admin untuk pengujian.
 */
export default function LaporanBulananPage() {
  const { user } = useAuth();
  const showToast = useToast();
  const sekarang = new Date();
  const [bulanIdx, setBulanIdx] = useState(sekarang.getMonth());
  const [tahun, setTahun] = useState(sekarang.getFullYear());
  const [fase, setFase] = useState('awal'); // awal | memuat | form | membuat | selesai
  const [status, setStatus] = useState('');
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [kondisiUmum, setKondisiUmum] = useState(KONDISI_UMUM_BAWAAN);
  const [kendala, setKendala] = useState(KENDALA_BAWAAN.join('\n'));
  const [rencana, setRencana] = useState(RENCANA_BULAN_DEPAN_BAWAAN.join('\n'));
  const [override, setOverride] = useState(false);
  const [hasil, setHasil] = useState(null);
  const urlRef = useRef(null);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const tahunList = [sekarang.getFullYear() - 1, sekarang.getFullYear(), sekarang.getFullYear() + 1];
  const bolehGenerate = sekarang.getDate() >= 28 || override;
  const sibuk = fase === 'memuat' || fase === 'membuat';

  async function muat() {
    setFase('memuat'); setError(null); setHasil(null);
    try {
      const d = await muatDataLaporan(bulanIdx, tahun, setStatus);
      setData(d);
      setFase('form');
    } catch (e) {
      setError(e.message || String(e));
      setFase('awal');
      showToast('Gagal memuat data laporan bulanan', true);
    }
  }

  async function buat() {
    setFase('membuat'); setError(null);
    try {
      setStatus('Menyusun dokumen .docx...');
      const blob = await buatDocxLaporan({
        ...data,
        kondisiUmum,
        kendala: keBaris(kendala),
        rencanaBulanDepan: keBaris(rencana),
      });
      const nama = namaFileLaporan(bulanIdx, tahun);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(new Blob([blob], { type: MIME_DOCX }));
      urlRef.current = url;
      let simpan;
      try {
        setStatus('Menyimpan ke Drive...');
        simpan = await simpanLaporanKeDrive(nama, blob);
      } catch (e) {
        simpan = { error: e.message || String(e) };
      }
      setHasil({ url, nama, simpan });
      setFase('selesai');
    } catch (e) {
      setError(e.message || String(e));
      setFase('form');
      showToast('Gagal membuat laporan bulanan', true);
    }
  }

  return (
    <section>
      <div className="card">
        <div className="card-title">Laporan Bulanan</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Generate laporan bulanan UPT CCM Halim (.docx) dari data C-Fill: progres Jadwal Kunjungan MR,
          Log Book Gangguan, file CP konstruksi di Drive, pekerjaan di luar rencana (tanpa tag 1M/3M/6M/1Y),
          dan kehadiran personel dari sheet Shift BIPO. Bagian Down Grade C3 serta baris Tegalluar/NMC
          dikosongkan. Hasilnya disimpan ke folder Drive laporan dan bisa diunduh.
          Generate aktif mulai <strong>tanggal 28</strong> tiap bulan.
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="lb-bulan">Bulan laporan</label>
            <select id="lb-bulan" className="input" value={bulanIdx} disabled={sibuk || fase === 'form' || fase === 'selesai'}
              onChange={(e) => setBulanIdx(Number(e.target.value))}>
              {BULAN_ID.map((b, i) => <option key={b} value={i}>{b}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="lb-tahun">Tahun</label>
            <select id="lb-tahun" className="input" value={tahun} disabled={sibuk || fase === 'form' || fase === 'selesai'}
              onChange={(e) => setTahun(Number(e.target.value))}>
              {tahunList.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        {fase === 'awal' && <button type="button" className="btn btn-primary" onClick={muat}>Muat data</button>}
        {sibuk && <div className="muted" role="status">{status}</div>}
        {(fase === 'form' || fase === 'selesai') && (
          <button type="button" className="btn btn-secondary"
            onClick={() => { setFase('awal'); setData(null); setHasil(null); }}>
            Mulai dari awal
          </button>
        )}
      </div>

      {error && (
        <div className="card" role="alert" style={{ marginTop: 14, borderColor: '#F1B5B4' }}>
          <div className="card-title-sm" style={{ color: '#B4302F' }}>Tidak bisa melanjutkan</div>
          <div className="muted" style={{ whiteSpace: 'pre-wrap' }}>{error}</div>
        </div>
      )}

      {(fase === 'form' || fase === 'membuat') && data && (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-title">Ringkasan {BULAN_ID[bulanIdx]} {tahun}</div>
            <ul style={{ margin: '0 0 8px 18px' }}>
              <li>
                Progres Halim: Bulanan {data.progress.perPeriode['1M'].teks}, 3 Bulanan {data.progress.perPeriode['3M'].teks},
                6 Bulanan {data.progress.perPeriode['6M'].teks}, Tahunan {data.progress.perPeriode['1Y'].teks}
                {' '}(Rencana/Realisasi, penyelesaian {data.progress.persen}%).
              </li>
              <li>{data.gangguan.length} baris gangguan (Open lama + bulan laporan).</li>
              <li>{data.cp.length} perintah kerja CP bulan laporan.</li>
              <li>{data.luarRencana.length} pekerjaan di luar rencana.</li>
              <li>{data.personel.length} personel dari Shift BIPO.</li>
            </ul>
            {data.peringatan.map((p, i) => <p key={i} className="muted" role="alert">{p}</p>)}
          </div>

          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-title">Isian manual</div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="lb-kondisi">Kondisi umum peralatan</label>
              <textarea id="lb-kondisi" className="input" rows={2} value={kondisiUmum}
                onChange={(e) => setKondisiUmum(e.target.value)} />
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="lb-kendala">Kendala yang dihadapi (satu kendala per baris)</label>
              <textarea id="lb-kendala" className="input" rows={4} value={kendala}
                onChange={(e) => setKendala(e.target.value)} />
            </div>
            <div className="field" style={{ marginBottom: 12 }}>
              <label htmlFor="lb-rencana">Rencana bulan depan (satu rencana per baris)</label>
              <textarea id="lb-rencana" className="input" rows={4} value={rencana}
                onChange={(e) => setRencana(e.target.value)} />
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
              <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
              <span>Override admin: generate sebelum tanggal 28 (untuk pengujian)</span>
            </label>
            {!bolehGenerate && (
              <p className="muted" role="alert">
                Hari ini tanggal {sekarang.getDate()}; tombol generate aktif mulai tanggal 28.
                Centang override di atas hanya untuk pengujian.
              </p>
            )}
            <button type="button" className="btn btn-primary" disabled={fase === 'membuat' || !bolehGenerate} onClick={buat}>
              {fase === 'membuat' ? 'Membuat...' : `Generate laporan ${BULAN_ID[bulanIdx]} ${tahun}`}
            </button>
            {fase === 'membuat' && <div className="muted" role="status" style={{ marginTop: 8 }}>{status}</div>}
          </div>
        </>
      )}

      {fase === 'selesai' && hasil && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="card-title">Laporan {BULAN_ID[bulanIdx]} {tahun} siap</div>
          {hasil.simpan.error ? (
            <p role="alert" style={{ color: '#B4302F', marginBottom: 10 }}>
              Belum tersimpan di Drive: {hasil.simpan.error}. File tetap bisa diunduh di bawah.
            </p>
          ) : (
            <p style={{ marginBottom: 10 }}>
              Tersimpan di <a href={hasil.simpan.link} target="_blank" rel="noreferrer">folder Drive laporan</a>.{' '}
              <span className="muted">
                {hasil.simpan.diganti
                  ? 'File lama dengan nama yang sama diganti; versi lama ada di riwayat versi Drive.'
                  : 'File baru ditambahkan.'}
              </span>
            </p>
          )}
          <a className="btn btn-primary" href={hasil.url} download={hasil.nama}>Unduh {hasil.nama}</a>
        </div>
      )}
    </section>
  );
}
