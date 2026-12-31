import React, { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import {
  ISIAN_BAWAAN, PILIHAN_KEBERANGKATAN, buatTeksChat, formatHariTanggal,
  namaFilePdf, normalisasiKeberangkatan, teksPeserta,
} from '../lib/permintaanKendaraan';
import { buatPdfKendaraan } from '../lib/permintaanKendaraanPdf';
import { catatLogReports } from '../lib/dataBersamaService';
import logoUrl from '../assets/kcic-logo.jpg';
import ttdUrl from '../assets/tanda-tangan-manager.jpg';

const KUNCI = 'cfill_permintaan_kendaraan';

function bacaIsian() {
  try {
    const tersimpan = JSON.parse(localStorage.getItem(KUNCI) || 'null');
    if (tersimpan && typeof tersimpan === 'object') {
      const gabung = { ...ISIAN_BAWAAN, ...tersimpan };
      gabung.berangkatDari = normalisasiKeberangkatan(gabung.berangkatDari);
      return gabung;
    }
  } catch { /* abaikan */ }
  return ISIAN_BAWAAN;
}

/**
 * Permintaan Kendaraan (khusus admin): satu isian menghasilkan dua keluaran —
 * teks chat permintaan kendaraan (tombol salin) dan PDF Formulir Permohonan
 * Kendaraan Operasional. Isian terakhir diingat di perangkat ini.
 */
export default function PermintaanKendaraanPage() {
  const { user } = useAuth();
  const showToast = useToast();
  const [isian, setIsian] = useState(bacaIsian);
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(KUNCI, JSON.stringify(isian)); } catch { /* abaikan */ }
  }, [isian]);

  const teksChat = useMemo(() => buatTeksChat(isian), [isian]);

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  const ubah = (kunci, nilai) => setIsian((s) => ({ ...s, [kunci]: nilai }));
  const ubahKendaraan = (i, kunci, nilai) => setIsian((s) => ({
    ...s,
    kendaraan: s.kendaraan.map((k, j) => (j === i ? { ...k, [kunci]: nilai } : k)),
  }));
  const ubahAgenda = (i, nilai) => setIsian((s) => ({
    ...s,
    agenda: s.agenda.map((a, j) => (j === i ? nilai : a)),
  }));

  async function salinChat() {
    try {
      await navigator.clipboard.writeText(teksChat);
      showToast('Teks chat permintaan kendaraan tersalin');
    } catch {
      showToast('Gagal menyalin, salin manual dari pratinjau', true);
    }
  }

  async function unduhPdf() {
    setSibuk(true);
    try {
      const ambil = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer());
      const [logo, tandaTangan] = await Promise.all([ambil(logoUrl), ambil(ttdUrl)]);
      const byte = buatPdfKendaraan(isian, { logo, tandaTangan });
      const url = URL.createObjectURL(new Blob([byte], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = namaFilePdf(isian);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`PDF ${namaFilePdf(isian)} dibuat`);
      await catatLogReports('Form Kendaraan', 'Generate PDF permintaan kendaraan', namaFilePdf(isian));
    } catch (e) {
      showToast(`Gagal membuat PDF: ${e.message || e}`, true);
    } finally {
      setSibuk(false);
    }
  }

  const kolom = (label, elemen) => (
    <div className="field"><label>{label}</label>{elemen}</div>
  );

  return (
    <section>
      <div className="card">
        <div className="card-title">Permintaan Kendaraan</div>
        <div className="muted" style={{ marginBottom: 14 }}>
          Satu isian menghasilkan dua keluaran: <strong>teks chat permintaan kendaraan</strong> dan{' '}
          <strong>PDF Formulir Permohonan Kendaraan Operasional</strong>. Isian terakhir diingat di
          perangkat ini, jadi berikutnya tinggal mengubah yang perlu.
        </div>

        <div className="field-grid">
          {kolom('1. Keberangkatan', (
            <select className="input" value={normalisasiKeberangkatan(isian.berangkatDari)}
              onChange={(e) => ubah('berangkatDari', e.target.value)}>
              {PILIHAN_KEBERANGKATAN.map((stasiun) => (
                <option key={stasiun} value={stasiun}>{stasiun}</option>
              ))}
            </select>
          ))}
          {kolom('2. Tujuan', (
            <input className="input" value={isian.tujuan} placeholder="tujuan kemana"
              onChange={(e) => ubah('tujuan', e.target.value)} />
          ))}
          {kolom(`3. Jumlah personil (${teksPeserta(isian.peserta)})`, (
            <input className="input" type="number" min="0" value={isian.peserta}
              onChange={(e) => ubah('peserta', Number(e.target.value))} />
          ))}
        </div>

        <div className="card-title-sm" style={{ margin: '6px 0 8px' }}>4. Agenda</div>
        {isian.agenda.map((a, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <span style={{ alignSelf: 'center' }}>{i + 1}.</span>
            <input className="input" value={a} aria-label={`Agenda ${i + 1}`}
              placeholder="agenda apa"
              onChange={(e) => ubahAgenda(i, e.target.value)} />
            <button type="button" className="btn btn-secondary" disabled={isian.agenda.length <= 1}
              onClick={() => setIsian((s) => ({ ...s, agenda: s.agenda.filter((_, j) => j !== i) }))}>
              Hapus
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary" style={{ marginBottom: 14 }}
          onClick={() => setIsian((s) => ({ ...s, agenda: [...s.agenda, ''] }))}>
          Tambah agenda
        </button>

        <div className="field-grid">
          {kolom(`5. Tanggal (${formatHariTanggal(isian.tanggal)})`, (
            <input className="input" type="date" value={isian.tanggal}
              onChange={(e) => ubah('tanggal', e.target.value)} />
          ))}
          {kolom('Jam mulai', (
            <input className="input" type="time" value={isian.jamMulai}
              onChange={(e) => ubah('jamMulai', e.target.value)} />
          ))}
          {kolom('Jam selesai', (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input className="input" type="time" value={isian.jamSelesai}
                disabled={isian.sampaiSelesai}
                onChange={(e) => ubah('jamSelesai', e.target.value)} />
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                <input type="checkbox" checked={isian.sampaiSelesai}
                  onChange={(e) => ubah('sampaiSelesai', e.target.checked)} />
                <span>sampai selesai</span>
              </label>
            </div>
          ))}
        </div>

        <div className="card-title-sm" style={{ margin: '6px 0 8px' }}>
          6. Jumlah dan jenis kendaraan
        </div>
        {isian.kendaraan.map((k, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input className="input" type="number" min="0" value={k.jumlah} aria-label="Jumlah unit"
              style={{ maxWidth: 90 }}
              onChange={(e) => ubahKendaraan(i, 'jumlah', Number(e.target.value))} />
            <input className="input" value={k.jenis} aria-label="Jenis kendaraan"
              placeholder="jenis, mis. elf"
              onChange={(e) => ubahKendaraan(i, 'jenis', e.target.value)} />
            <button type="button" className="btn btn-secondary" disabled={isian.kendaraan.length <= 1}
              onClick={() => setIsian((s) => ({ ...s, kendaraan: s.kendaraan.filter((_, j) => j !== i) }))}>
              Hapus
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-secondary" style={{ marginBottom: 14 }}
          onClick={() => setIsian((s) => ({ ...s, kendaraan: [...s.kendaraan, { jenis: '', jumlah: 1 }] }))}>
          Tambah jenis kendaraan
        </button>

        <div className="card-title-sm" style={{ margin: '6px 0 8px' }}>
          Bawaan formulir (jarang diubah)
        </div>
        <div className="field-grid">
          {kolom('Nomor urut file PDF', (
            <input className="input" value={isian.nomorUrut} inputMode="numeric"
              onChange={(e) => ubah('nomorUrut', e.target.value)} />
          ))}
          {kolom('Nama PIC', (
            <input className="input" value={isian.picNama}
              onChange={(e) => ubah('picNama', e.target.value)} />
          ))}
          {kolom('Nomor telepon PIC (wa.me/...)', (
            <input className="input" value={isian.picTelepon} inputMode="tel"
              onChange={(e) => ubah('picTelepon', e.target.value)} />
          ))}
          {kolom('Kota surat', (
            <input className="input" value={isian.kotaSurat}
              onChange={(e) => ubah('kotaSurat', e.target.value)} />
          ))}
          {kolom('Tanggal surat', (
            <input className="input" type="date" value={isian.tanggalSurat}
              onChange={(e) => ubah('tanggalSurat', e.target.value)} />
          ))}
          {kolom('Departemen', (
            <input className="input" value={isian.departemen}
              onChange={(e) => ubah('departemen', e.target.value)} />
          ))}
          {kolom('Nama penandatangan', (
            <input className="input" value={isian.penandatangan}
              onChange={(e) => ubah('penandatangan', e.target.value)} />
          ))}
          {kolom('Jabatan penandatangan', (
            <input className="input" value={isian.jabatan}
              onChange={(e) => ubah('jabatan', e.target.value)} />
          ))}
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={isian.sertakanTandaTangan}
            onChange={(e) => ubah('sertakanTandaTangan', e.target.checked)} />
          <span>Sertakan gambar tanda tangan penandatangan di PDF</span>
        </label>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-title">1. Chat permintaan kendaraan</div>
        <pre className="muted" style={{
          whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: '0 0 12px',
          border: '1px solid var(--line, #ddd)', borderRadius: 8, padding: 12,
        }}>{teksChat}</pre>
        <button type="button" className="btn btn-primary" onClick={salinChat}>
          Salin teks chat
        </button>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-title">2. PDF form permintaan kendaraan</div>
        <p className="muted" style={{ marginBottom: 12 }}>
          File: <strong>{namaFilePdf(isian)}</strong>
        </p>
        <button type="button" className="btn btn-primary" disabled={sibuk} onClick={unduhPdf}>
          {sibuk ? 'Membuat PDF...' : 'Generate PDF'}
        </button>
      </div>
    </section>
  );
}
