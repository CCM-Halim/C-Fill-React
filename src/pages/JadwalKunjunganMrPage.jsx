import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import { BULAN_MR, wilayahTriwulan, diWilayahTriwulan } from '../lib/jadwalKunjunganMr';
import { muatKonteksJadwalMr, buatJadwalKunjunganMr } from '../lib/jadwalKunjunganMrService';
import { jumlahHari } from '../lib/jadwalShift';
import PilihTanggal from '../components/PilihTanggal';

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let kunciBaris = 0;
const barisBaru = (hari = 1) => ({ id: ++kunciBaris, hari, jam: '09:00', lokasi: '', temuanManual: '' });

/**
 * Generate Jadwal Kunjungan MR bulan berikutnya (khusus Reports).
 * Admin hanya menyusun B tanggal, C jam, D lokasi; E Kegiatan dari ECS2
 * acuan tahun itu + wilayah triwulan, G PIC dari acuan jadwal shift bulan
 * tujuan, H Temuan dari Log Gangguan (belum selesai) + isian manual.
 */
export default function JadwalKunjunganMrPage() {
  const { user } = useAuth();
  const showToast = useToast();
  const now = new Date();
  const berikut = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const [bulan, setBulan] = useState(berikut.getMonth());
  const [tahun, setTahun] = useState(berikut.getFullYear());
  const [konteks, setKonteks] = useState(null);
  const [baris, setBaris] = useState([barisBaru(1)]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [hasil, setHasil] = useState(null);
  const urlRef = useRef(null);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const muat = useCallback(async () => {
    setBusy(true); setError(null); setHasil(null);
    try {
      setKonteks(await muatKonteksJadwalMr(bulan, tahun));
    } catch (e) {
      setError(e.message || String(e));
    } finally { setBusy(false); }
  }, [bulan, tahun]);

  useEffect(() => { if (isReportsEmail(user?.email)) muat(); }, [user?.email, muat]);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const tahunList = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, now.getFullYear() + 2];
  const hariMaks = jumlahHari(bulan, tahun);
  const wilayah = wilayahTriwulan(bulan);

  function ubah(id, kolom, nilai) {
    setBaris((lama) => lama.map((b) => (b.id === id ? { ...b, [kolom]: nilai } : b)));
  }
  function tambahBaris() {
    const terakhir = baris[baris.length - 1];
    setBaris((lama) => [...lama, barisBaru(Math.min(hariMaks, terakhir?.hari || 1))]);
  }
  function hapusBaris(id) {
    setBaris((lama) => (lama.length > 1 ? lama.filter((b) => b.id !== id) : lama));
  }
  function urutkan() {
    setBaris((lama) => [...lama].sort((a, b) => (a.hari - b.hari) || a.jam.localeCompare(b.jam)));
  }

  async function generate() {
    setBusy(true); setError(null); setHasil(null);
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    try {
      const r = await buatJadwalKunjunganMr({ bulan, tahun, masukan: baris, konteks });
      const url = URL.createObjectURL(new Blob([r.berkas.buffer], { type: MIME_XLSX }));
      urlRef.current = url;
      setHasil({ ...r, url });
      showToast(`${r.berkas.nama} jadi`);
    } catch (e) {
      setError(e.message || String(e));
      showToast('Gagal generate Jadwal Kunjungan MR', true);
    } finally { setBusy(false); }
  }

  const siap = konteks?.ecs2Ada && konteks?.shiftAda;

  return (
    <section>
      <div className="card">
        <div className="card-title">Jadwal Kunjungan MR Bulan Berikutnya</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Admin hanya menyusun tanggal, jam, dan lokasi. Kegiatan terisi dari ECS2 acuan tahun itu
          dan wilayah triwulan bulan tujuan ({BULAN_MR[bulan]}: {wilayah.label}), PIC Checksheet dari
          acuan jadwal shift bulan itu bergiliran merata (09.00 shift pagi, 22.00 shift malam),
          Temuan dari Log Gangguan yang belum selesai di lokasi itu.
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
          <label>
            Bulan
            <select className="input" value={bulan} disabled={busy}
              onChange={(e) => setBulan(Number(e.target.value))}>
              {BULAN_MR.map((b, i) => <option key={b} value={i}>{b}</option>)}
            </select>
          </label>
          <label>
            Tahun
            <select className="input" value={tahun} disabled={busy}
              onChange={(e) => setTahun(Number(e.target.value))}>
              {tahunList.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <button type="button" className="btn" disabled={busy} onClick={muat}>Muat Ulang Data</button>
        </div>
        {konteks && (
          <div className="muted" style={{ marginTop: 12 }}>
            ECS2 {tahun}: {konteks.ecs2Ada ? `ada (${konteks.ecs2Items.length} item)` : 'BELUM ADA — upload di halaman ECS-3'}.
            {' '}Acuan Shift {BULAN_MR[bulan]} {tahun}: {konteks.shiftAda
              ? `ada (${konteks.personilShift.length} personil reguler)`
              : 'BELUM ADA — generate dulu di menu Jadwal Shift'}.
            {' '}Gangguan belum selesai di Log Gangguan: {konteks.gangguanOpen}.
            {' '}Pilihan lokasi: {konteks.lokasi.length}.
          </div>
        )}
        {konteks?.peringatan?.map((p) => (
          <div key={p} className="muted" style={{ marginTop: 6 }}>⚠ {p}</div>
        ))}
        {error && <div style={{ marginTop: 12, color: 'var(--danger, #b00020)' }}>{error}</div>}
      </div>

      <div className="card">
        <div className="card-title">Susun Tanggal, Jam, Lokasi</div>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Tanggal</th><th>Jam</th><th>Lokasi</th><th>Temuan manual (opsional)</th><th /></tr>
            </thead>
            <tbody>
              {baris.map((b) => (
                <tr key={b.id}>
                  <td>
                    <PilihTanggal bulan={bulan} tahun={tahun} hari={b.hari} disabled={busy}
                      label={`Tanggal kunjungan ${BULAN_MR[bulan]} ${tahun}`}
                      onChange={(hari) => ubah(b.id, 'hari', hari)} />
                  </td>
                  <td>
                    <input className="input" type="time" value={b.jam} disabled={busy}
                      onChange={(e) => ubah(b.id, 'jam', e.target.value || '09:00')} />
                  </td>
                  <td>
                    <select className="input" value={b.lokasi} disabled={busy}
                      aria-label="Pilih lokasi"
                      style={{ minWidth: 280, minHeight: 48, fontSize: 16, padding: '10px 12px' }}
                      onChange={(e) => ubah(b.id, 'lokasi', e.target.value)}>
                      <option value="">Pilih lokasi</option>
                      {(konteks?.lokasi || []).map((l) => (
                        <option key={l.nama} value={l.nama}>{l.nama}</option>
                      ))}
                    </select>
                    {b.lokasi && !diWilayahTriwulan(b.lokasi, bulan) && (
                      <div className="muted">Di luar wilayah {wilayah.label}: 3M tidak diisi bulan ini.</div>
                    )}
                  </td>
                  <td>
                    <input className="input" value={b.temuanManual} disabled={busy}
                      placeholder="Ditambah ke kolom H"
                      onChange={(e) => ubah(b.id, 'temuanManual', e.target.value)} />
                  </td>
                  <td>
                    <button type="button" className="btn" disabled={busy || baris.length <= 1}
                      onClick={() => hapusBaris(b.id)}>Hapus</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <button type="button" className="btn" disabled={busy} onClick={tambahBaris}>Tambah Baris</button>
          <button type="button" className="btn" disabled={busy} onClick={urutkan}>Urutkan Tanggal</button>
          <button type="button" className="btn btn-primary" disabled={busy || !siap} onClick={generate}>
            Generate Jadwal Kunjungan MR {BULAN_MR[bulan]} {tahun}
          </button>
        </div>
        {!siap && konteks && (
          <div className="muted" style={{ marginTop: 10 }}>
            Generate aktif setelah ECS2 {tahun} dan acuan Shift {BULAN_MR[bulan]} {tahun} sama-sama ada.
          </div>
        )}
      </div>

      {hasil && (
        <div className="card">
          <div className="card-title">Hasil</div>
          <div className="muted" style={{ marginBottom: 10 }}>
            {hasil.ringkasan.totalBaris} baris, wilayah {hasil.ringkasan.wilayah}:
            {' '}1M {hasil.ringkasan.tag['1M']}, 3M {hasil.ringkasan.tag['3M']},
            {' '}6M {hasil.ringkasan.tag['6M']}, 1Y {hasil.ringkasan.tag['1Y']}.
            {' '}Baris tanpa PIC: {hasil.ringkasan.tanpaPic}.
            {' '}Gangguan belum selesai terisi di Temuan: {hasil.ringkasan.gangguanTerisi}.
          </div>
          {hasil.peringatan.map((p) => (
            <div key={p} className="muted" style={{ marginTop: 4 }}>⚠ {p}</div>
          ))}
          <div style={{ marginTop: 12 }}>
            <a className="btn btn-primary" href={hasil.url} download={hasil.berkas.nama}>
              Unduh {hasil.berkas.nama}
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
