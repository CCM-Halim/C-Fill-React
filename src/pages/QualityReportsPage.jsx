import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import { KOLOM_HASIL, NILAI_HASIL, NILAI_K, isianAwal, kualifikasiBawaan, namaFileQuality } from '../lib/qualityReports';
import { muatQuality, tulisQuality } from '../lib/qualityExcel';
import { QUALITY_FOLDER_ID, cariSumberQuality, unduhSumberQuality, bacaKunjunganKuartal, simpanQualityKeDrive } from '../lib/qualityService';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NAMA_KOLOM = { D: 'Kekuatan/tampilan', E: 'Kinerja', F: 'Kualitas operasi', G: 'Aksesori', H: 'Konfigurasi/software' };

function tahunDefault() {
  const n = new Date();
  return n.getMonth() >= 9 ? n.getFullYear() + 1 : n.getFullYear();
}

const kunciDraft = (tahun) => `quality-draft-${tahun}`;

function bacaDraft(tahun, tahunSumber) {
  try {
    const d = JSON.parse(localStorage.getItem(kunciDraft(tahun)) || 'null');
    return d && d.tahunSumber === tahunSumber ? d.baris || {} : {};
  } catch {
    return {};
  }
}

/**
 * Quality Reports (khusus admin): menyusun HLM ECD-1 tahun baru dari workbook tahun lalu.
 *   - tanggal pemeriksaan (kolom I) disarankan otomatis dari Jadwal Kunjungan MR Juli-September
 *   - hasil D-H dan K kamu putuskan lewat dropdown (bawaan Good / Qualified)
 *   - baris di luar kuartal dan baris kosong tidak disentuh
 * Aturan ada di lib/qualityReports.js.
 */
export default function QualityReportsPage() {
  const { user } = useAuth();
  const showToast = useToast();
  const [tahun, setTahun] = useState(tahunDefault());
  const [fileLokal, setFileLokal] = useState(null);
  const [fase, setFase] = useState('awal'); // awal | memuat | form | membuat | selesai
  const [status, setStatus] = useState('');
  const [error, setError] = useState(null);
  const [q, setQ] = useState(null);
  const [isian, setIsian] = useState({});
  const [info, setInfo] = useState(null);
  const [buka, setBuka] = useState({});
  const [hasil, setHasil] = useState(null);
  const bufferRef = useRef(null);
  const urlRef = useRef(null);
  const simpanTimer = useRef(null);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  // Simpan draf ke browser (tertunda 600 ms) tiap ada perubahan isian.
  useEffect(() => {
    if (fase !== 'form' || !q) return undefined;
    clearTimeout(simpanTimer.current);
    simpanTimer.current = setTimeout(() => {
      try {
        const baris = {};
        for (const [k, v] of Object.entries(isian)) baris[k] = { tanggal: v.tanggal, dh: v.dh, k: v.k, kManual: !!v.kManual };
        localStorage.setItem(kunciDraft(tahun), JSON.stringify({ tahunSumber: q.tahun, baris }));
      } catch { /* penyimpanan penuh: abaikan */ }
    }, 600);
    return () => clearTimeout(simpanTimer.current);
  }, [isian, fase, q, tahun]);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const tahunList = [new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1];

  async function muat() {
    setFase('memuat'); setError(null); setHasil(null);
    try {
      let buffer;
      let namaSumber;
      let peringatanSumber = null;
      if (fileLokal) {
        setStatus('Membaca file sumber dari perangkat...');
        buffer = await fileLokal.arrayBuffer();
        namaSumber = fileLokal.name;
      } else {
        setStatus('Mencari workbook tahun lalu di Drive...');
        const sumber = await cariSumberQuality(tahun);
        if (!sumber) throw new Error(
          `Workbook Quality Reports bertahun berapa pun tidak ditemukan di folder Drive Quality Reports beserta subfoldernya. ` +
          `Pastikan ada file seperti "${namaFileQuality(tahun - 1)}" (nama boleh bervariasi, yang penting ada kata Quality, Summary, dan tahunnya), ` +
          'atau pilih file sumber dari perangkat.');
        peringatanSumber = sumber.peringatan;
        setStatus(`Mengunduh ${sumber.nama}...`);
        buffer = await unduhSumberQuality(sumber.id);
        namaSumber = sumber.nama;
      }
      bufferRef.current = buffer;
      setStatus('Membaca isi workbook (sekitar 10-20 detik)...');
      const data = await muatQuality(buffer);
      setStatus(`Membaca Jadwal Kunjungan MR Juli-September ${tahun}...`);
      const { kunjungan, peringatan } = await bacaKunjunganKuartal(tahun);
      const awal = isianAwal(data.target, kunjungan, tahun);
      const draf = bacaDraft(tahun, data.tahun);
      for (const [k, v] of Object.entries(draf)) if (awal[k]) awal[k] = { ...awal[k], ...v };
      setQ(data);
      setIsian(awal);
      setInfo({ namaSumber, kunjungan: kunjungan.length, peringatan: [...(peringatanSumber ? [peringatanSumber] : []), ...peringatan], adaDraf: Object.keys(draf).length > 0 });
      setBuka({});
      setFase('form');
    } catch (e) {
      setError(e.message || String(e));
      setFase('awal');
      showToast('Gagal memuat data Quality Reports', true);
    }
  }

  function ubah(kunci, patch) {
    setIsian((s) => ({ ...s, [kunci]: { ...s[kunci], ...patch } }));
  }

  function ubahHasil(kunci, kol, nilai) {
    setIsian((s) => {
      const r = s[kunci];
      const dh = { ...r.dh, [kol]: nilai };
      return { ...s, [kunci]: { ...r, dh, k: r.kManual ? r.k : kualifikasiBawaan(Object.values(dh)) } };
    });
  }

  function semuaBaik(namaSheet) {
    setIsian((s) => {
      const baru = { ...s };
      for (const b of q.target) {
        if (b.sheet !== namaSheet) continue;
        const k = `${b.sheet}|${b.row}`;
        const r = baru[k];
        const dh = Object.fromEntries(Object.keys(r.dh).map((c) => [c, 'Good']));
        baru[k] = { ...r, dh, k: r.kManual ? r.k : 'Qualified' };
      }
      return baru;
    });
  }

  const sheetList = useMemo(() => {
    if (!q) return [];
    const peta = new Map();
    for (const b of q.target) {
      if (!peta.has(b.sheet)) peta.set(b.sheet, []);
      peta.get(b.sheet).push(b);
    }
    return [...peta.entries()];
  }, [q]);

  const ringkas = useMemo(() => {
    const nilai = Object.values(isian);
    return {
      total: nilai.length,
      tanpaTanggal: nilai.filter((r) => !r.tanggal).length,
      perkiraan: nilai.filter((r) => r.tanggal && r.perkiraan).length,
      notGood: nilai.filter((r) => Object.values(r.dh).includes('Not Good')).length,
    };
  }, [isian]);

  async function buat() {
    setFase('membuat'); setError(null);
    try {
      setStatus('Menyusun workbook (sekitar 20-40 detik)...');
      const segar = await muatQuality(bufferRef.current); // workbook baru: penulisan mengubah isinya
      const bersih = {};
      for (const [k, v] of Object.entries(isian)) bersih[k] = { tanggal: v.tanggal, dh: v.dh, k: v.k };
      const r = await tulisQuality(segar, bersih, tahun);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(new Blob([r.buffer], { type: MIME_XLSX }));
      urlRef.current = url;
      let simpan;
      try {
        setStatus('Menyimpan ke Drive...');
        simpan = await simpanQualityKeDrive(tahun, r.buffer);
      } catch (e) {
        simpan = { error: e.message || String(e) };
      }
      setHasil({ url, nama: namaFileQuality(tahun), ringkas: r.ringkas, simpan });
      setFase('selesai');
    } catch (e) {
      setError(e.message || String(e));
      setFase('form');
      showToast('Gagal menyusun workbook', true);
    }
  }

  const sibuk = fase === 'memuat' || fase === 'membuat';

  return (
    <section>
      <div className="card">
        <div className="card-title">Quality Reports</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Menyusun HLM ECD-1 tahun baru dari workbook tahun lalu. Tanggal pemeriksaan disarankan otomatis dari
          Jadwal Kunjungan MR Juli-September (kunjungan bertag 3M, shift malam dicatat +1 hari). Hasil D-H dan
          Qualified kamu putuskan sendiri lewat dropdown. Baris Oktober dan baris kosong tidak disentuh.
        </div>
        <div className="field-grid">
          <div className="field">
            <label htmlFor="qr-tahun">Tahun laporan</label>
            <select id="qr-tahun" className="input" value={tahun} disabled={sibuk || fase === 'form' || fase === 'selesai'} onChange={(e) => setTahun(Number(e.target.value))}>
              {tahunList.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        <div className="field" style={{ marginBottom: 14 }}>
          <label htmlFor="qr-sumber">Workbook sumber (opsional)</label>
          <input id="qr-sumber" type="file" accept=".xlsx" className="input" disabled={sibuk || fase === 'form' || fase === 'selesai'} onChange={(e) => setFileLokal(e.target.files?.[0] || null)} />
          <span className="muted">
            Kosongkan untuk memakai workbook tahun lalu di folder Drive Quality Reports ({QUALITY_FOLDER_ID.slice(0, 6)}...).
          </span>
        </div>
        {(fase === 'awal') && <button type="button" className="btn btn-primary" onClick={muat}>Muat data</button>}
        {sibuk && <div className="muted" role="status">{status}</div>}
        {(fase === 'form' || fase === 'selesai') && (
          <button type="button" className="btn btn-secondary" onClick={() => { setFase('awal'); setQ(null); setHasil(null); }}>Mulai dari awal</button>
        )}
      </div>

      {error && (
        <div className="card" role="alert" style={{ marginTop: 14, borderColor: '#F1B5B4' }}>
          <div className="card-title-sm" style={{ color: '#B4302F' }}>Tidak bisa melanjutkan</div>
          <div className="muted" style={{ whiteSpace: 'pre-wrap' }}>{error}</div>
        </div>
      )}

      {(fase === 'form' || fase === 'membuat') && q && (
        <>
          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-title">Ringkasan</div>
            <p style={{ marginBottom: 6 }}>
              Sumber: <strong>{info.namaSumber}</strong> (tahun {q.tahun}). <strong>{ringkas.total}</strong> baris di{' '}
              <strong>{sheetList.length}</strong> sheet akan diperbarui ke {tahun}; {info.kunjungan} kunjungan 3M terbaca dari jadwal.
            </p>
            <ul style={{ margin: '0 0 8px 18px' }}>
              <li className={ringkas.tanpaTanggal ? '' : 'muted'}>{ringkas.tanpaTanggal} baris belum punya tanggal (isi manual).</li>
              <li className={ringkas.perkiraan ? '' : 'muted'}>{ringkas.perkiraan} tanggal berupa perkiraan (titik kabel/area), sebaiknya dicek.</li>
              <li className="muted">{ringkas.notGood} baris punya Not Good.</li>
            </ul>
            {info.adaDraf && <p className="muted">Draf isianmu yang tersimpan di browser ini sudah dimuat.</p>}
            {info.peringatan.map((p, i) => <p key={i} className="muted" role="alert">{p}</p>)}
          </div>

          {sheetList.map(([nama, baris]) => (
            <LembarSheet
              key={nama}
              nama={nama}
              baris={baris}
              isian={isian}
              terbuka={!!buka[nama]}
              onToggle={() => setBuka((s) => ({ ...s, [nama]: !s[nama] }))}
              onTanggal={(k, v) => ubah(k, { tanggal: v || null, perkiraan: false })}
              onHasil={ubahHasil}
              onK={(k, v) => ubah(k, { k: v, kManual: true })}
              onSemuaBaik={() => semuaBaik(nama)}
            />
          ))}

          <div className="card" style={{ marginTop: 14 }}>
            <button type="button" className="btn btn-primary" disabled={fase === 'membuat'} onClick={buat}>
              {fase === 'membuat' ? 'Menyusun...' : `Buat workbook ${tahun}`}
            </button>
            {fase === 'membuat' && <div className="muted" role="status" style={{ marginTop: 8 }}>{status}</div>}
          </div>
        </>
      )}

      {fase === 'selesai' && hasil && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="card-title">Workbook {tahun} siap</div>
          {hasil.simpan.error ? (
            <p role="alert" style={{ color: '#B4302F', marginBottom: 10 }}>Belum tersimpan di Drive: {hasil.simpan.error}. File tetap bisa diunduh di bawah.</p>
          ) : (
            <p style={{ marginBottom: 10 }}>
              Tersimpan di Drive, folder <a href={hasil.simpan.folderLink} target="_blank" rel="noreferrer">{hasil.simpan.folderTahun}</a>
              {hasil.simpan.folderBaru ? ' (folder tahun baru dibuat otomatis)' : ''}.{' '}
              <span className="muted">{hasil.simpan.diganti ? 'File lama dengan nama yang sama diganti; versi lama ada di riwayat versi Drive.' : 'File baru ditambahkan.'}</span>
            </p>
          )}
          <p className="muted" style={{ marginBottom: 6 }}>{hasil.ringkas.diubah} baris diperbarui, {hasil.ringkas.rumusDiperbaiki.length} rumus diperbaiki.</p>
          {hasil.ringkas.catatan.length > 0 && (
            <details style={{ marginBottom: 12 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{'\u26A0\uFE0F'} {hasil.ringkas.catatan.length} catatan perlu dicek</summary>
              <ul style={{ margin: '8px 0 0 18px' }}>{hasil.ringkas.catatan.map((c, i) => <li key={i} className="muted">{c}</li>)}</ul>
            </details>
          )}
          <a className="btn btn-primary" href={hasil.url} download={hasil.nama}>Unduh {hasil.nama}</a>
        </div>
      )}
    </section>
  );
}

function LembarSheet({ nama, baris, isian, terbuka, onToggle, onTanggal, onHasil, onK, onSemuaBaik }) {
  const cek = baris.filter((b) => {
    const r = isian[`${b.sheet}|${b.row}`];
    return r && (!r.tanggal || r.perkiraan);
  }).length;
  return (
    <div className="card" style={{ marginTop: 10 }}>
      <button type="button" onClick={onToggle} aria-expanded={terbuka}
        style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
        <span style={{ fontWeight: 600 }}>{nama}</span>
        <span className="muted">{baris.length} baris{cek ? ` \u00B7 ${cek} perlu dicek` : ''} {terbuka ? '\u25B2' : '\u25BC'}</span>
      </button>
      {terbuka && (
        <div style={{ marginTop: 10 }}>
          <button type="button" className="btn btn-secondary" style={{ marginBottom: 10 }} onClick={onSemuaBaik}>Semua Good</button>
          {baris.map((b) => {
            const kunci = `${b.sheet}|${b.row}`;
            const r = isian[kunci];
            if (!r) return null;
            const kolom = KOLOM_HASIL.filter((c) => c in r.dh);
            return (
              <div key={kunci} style={{ borderTop: '1px solid var(--border-soft)', padding: '10px 0' }}>
                <div style={{ fontSize: 13.5, marginBottom: 6, wordBreak: 'break-word' }}>{String(b.lokasi).replace(/\s+/g, ' ').trim() || `Baris ${b.row}`}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                  <label style={{ fontSize: 12 }}>
                    Tanggal{r.perkiraan ? ' (perkiraan)' : ''}
                    <input type="date" className="input" value={r.tanggal || ''} onChange={(e) => onTanggal(kunci, e.target.value)}
                      style={r.tanggal ? undefined : { borderColor: '#E0A100' }} />
                  </label>
                  {kolom.map((c) => (
                    <label key={c} style={{ fontSize: 12 }} title={NAMA_KOLOM[c]}>
                      {c}
                      <select className="input" value={r.dh[c]} onChange={(e) => onHasil(kunci, c, e.target.value)}
                        style={r.dh[c] === 'Not Good' ? { borderColor: '#B4302F', color: '#B4302F' } : undefined}>
                        {NILAI_HASIL.map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </label>
                  ))}
                  <label style={{ fontSize: 12 }}>
                    K
                    <select className="input" value={r.k} onChange={(e) => onK(kunci, e.target.value)}
                      style={r.k === 'Not Qualified' ? { borderColor: '#B4302F', color: '#B4302F' } : undefined}>
                      {NILAI_K.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                </div>
                {(r.tahunLalu.k === 'Not Qualified' || Object.values(r.tahunLalu.dh).includes('Not Good')) && (
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Tahun lalu: ada Not Good / Not Qualified.</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
