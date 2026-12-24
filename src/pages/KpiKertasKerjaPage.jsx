import React, { useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../components/AuthContext';
import { useToast } from '../components/Toast';
import { isReportsEmail } from '../config/access';
import { PERIODE_KPI, namaFileKpi } from '../lib/kpiKertasKerja';
import { bacaTemplateKpi, buatBlobKpi } from '../lib/kpiExcel';
import {
  slotPeriode, daftarNamaSumber, gabungHasilDrive, totalSlot, SITE_PER_BULAN,
} from '../lib/kpiDrive';
import { muatDataKpiDrive } from '../lib/kpiDriveService';
import {
  susunNilaiSiapIsi, teksNilaiPerOrang, tsvNilaiSiapIsi, csvNilaiSiapIsi,
  penyebutBawaanPimpinan,
} from '../lib/kpiNilaiSiapIsi';

/**
 * KPI Kertas Kerja (akses Reports): unggah file KPI Kertas Kerja, ubah nilai
 * manualnya di form, unduh kembali workbook yang sama. Rumus di sheet
 * Lampiran KPI F / DF / Technician tidak disentuh — Excel menghitung ulang
 * saat file dibuka. Data jadwal shift & perawatan bulanan tetap diisi di
 * sheet bulanannya masing-masing seperti biasa.
 */
export default function KpiKertasKerjaPage() {
  const { user } = useAuth();
  const showToast = useToast();
  const workbookRef = useRef(null);
  const [namaFile, setNamaFile] = useState('');
  const [isian, setIsian] = useState(null);
  const [tahun, setTahun] = useState(String(new Date().getFullYear()));
  const [periode, setPeriode] = useState('semester-1');
  const [sibuk, setSibuk] = useState(false);
  const [hasilDrive, setHasilDrive] = useState(null);
  const [pemetaan, setPemetaan] = useState({});
  const [statusDrive, setStatusDrive] = useState('');
  const [penyebut, setPenyebut] = useState({});

  if (!isReportsEmail(user?.email)) return <Navigate to="/" replace />;

  async function pilihFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSibuk(true);
    try {
      const { workbook, isian: terbaca } = await bacaTemplateKpi(file);
      workbookRef.current = workbook;
      setIsian(terbaca);
      setNamaFile(file.name);
      const cocok = file.name.match(/(20\d{2})/);
      if (cocok) setTahun(cocok[1]);
      showToast('Template KPI terbaca, nilai manualnya siap diubah');
    } catch (err) {
      workbookRef.current = null;
      setIsian(null);
      showToast(err?.message || 'File KPI tidak bisa dibaca');
    } finally {
      setSibuk(false);
      e.target.value = '';
    }
  }

  const ubahPimpinan = (peran, kunci, nilai) => setIsian((s) => ({
    ...s, [peran]: { ...s[peran], [kunci]: nilai },
  }));
  const ubahPerawatan = (peran, i, nilai) => setIsian((s) => ({
    ...s,
    [peran]: {
      ...s[peran],
      perawatan: s[peran].perawatan.map((v, j) => (j === i ? nilai : v)),
    },
  }));
  const ubahTeknisi = (i, kunci, nilai) => setIsian((s) => ({
    ...s,
    teknisi: s.teknisi.map((t, j) => (j === i ? { ...t, [kunci]: nilai } : t)),
  }));
  const ubahDrill = (i, nilai) => setIsian((s) => ({
    ...s, drillPic: s.drillPic.map((v, j) => (j === i ? nilai : v)),
  }));

  const roster = isian ? [
    { kunci: 'foreman', nama: isian.foreman.nama, panggilan: '' },
    { kunci: 'deputy', nama: isian.deputy.nama, panggilan: '' },
    ...isian.teknisi.map((t, i) => ({ kunci: i, nama: t.nama, panggilan: t.panggilan })),
  ] : [];
  const labelSlot = slotPeriode(periode).map((s) => s.label);
  const gabungan = hasilDrive ? gabungHasilDrive(hasilDrive, pemetaan, roster) : null;

  async function muatDrive() {
    setSibuk(true);
    setStatusDrive('');
    try {
      const hasil = await muatDataKpiDrive(periode, Number(tahun), setStatusDrive);
      setHasilDrive(hasil);
      const awal = {};
      daftarNamaSumber(hasil, roster).forEach(({ nama, kunci }) => {
        awal[nama] = kunci ?? 'abaikan';
      });
      setPemetaan(awal);
      showToast(`Data Drive terbaca: ${hasil.bulanTerbaca.length} bulan`);
    } catch (err) {
      showToast(err?.message || 'Data Drive tidak bisa dimuat');
    } finally {
      setSibuk(false);
      setStatusDrive('');
    }
  }

  function terapkanDrive() {
    if (!hasilDrive || !gabungan) return;
    const slotSitus = hasilDrive.situsPerSlot.map((v, i) =>
      (v > 0 ? v : SITE_PER_BULAN * slotPeriode(periode)[i].bulan.length));
    setIsian((s) => ({
      ...s,
      foreman: { ...s.foreman, perawatan: slotSitus },
      deputy: { ...s.deputy, perawatan: slotSitus },
      teknisi: s.teknisi.map((t, i) => ({ ...t, picJuli: 0, picAgustus: 0 })),
      drive: {
        labelSlot: hasilDrive.labelSlot,
        teknisiPerawatan: s.teknisi.map((_, i) => gabungan[i].perawatan),
        teknisiPic: s.teknisi.map((_, i) => gabungan[i].pic),
        hariKerja: {
          foreman: gabungan.foreman.hariKerja,
          deputy: gabungan.deputy.hariKerja,
          teknisi: s.teknisi.map((_, i) => gabungan[i].hariKerja),
        },
        hariTerjadwal: {
          foreman: gabungan.foreman.hariTerjadwal,
          deputy: gabungan.deputy.hariTerjadwal,
        },
      },
    }));
    setPenyebut({});
    showToast('Data Drive diterapkan ke form; nilai manual tetap bisa diubah sebelum unduh');
  }

  async function unduh() {
    if (!workbookRef.current || !isian) return;
    setSibuk(true);
    try {
      const blob = await buatBlobKpi(workbookRef.current, isian);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = namaFileKpi(tahun, periode);
      a.click();
      URL.revokeObjectURL(url);
      showToast('File KPI terunduh, sheet Lampiran terhitung ulang saat dibuka di Excel');
    } catch (err) {
      showToast(err?.message || 'Gagal membuat file KPI');
    } finally {
      setSibuk(false);
    }
  }

  const angkaInput = (nilai, onChange) => (
    <input
      className="input" type="number" inputMode="numeric" value={nilai}
      onChange={(e) => onChange(e.target.value)}
    />
  );

  const jumlahBulan = slotPeriode(periode).reduce((a, x) => a + x.bulan.length, 0);
  const nilaiSiapIsi = isian
    ? susunNilaiSiapIsi(isian, { penyebut, jumlahBulan }) : [];
  const judulPeriode = `${PERIODE_KPI.find((x) => x.kunci === periode)?.label} ${tahun}`;
  async function salinTeks(teks, pesan) {
    try {
      await navigator.clipboard.writeText(teks);
      showToast(pesan);
    } catch {
      showToast('Gagal menyalin; salin manual dari tabelnya');
    }
  }
  function unduhCsv() {
    const blob = new Blob([csvNilaiSiapIsi(nilaiSiapIsi)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Nilai_KPI_Siap_Isi_${periode}_${tahun}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const ubahPenyebut = (peran, kategori, nilai) => setPenyebut((s) => ({
    ...s, [peran]: { ...s[peran], [kategori]: nilai },
  }));

  const bagianPimpinan = (judul, peran) => (
    <div className="card">
      <div className="card-title">{judul}: {isian[peran].nama || '-'}</div>
      <div className="field-grid">
        <label className="field">{peran === 'foreman'
          ? 'Perbaikan Peralatan (manual, aplikasi KPI)'
          : 'Corrective Maintenance (manual, aplikasi KPI)'}
          {angkaInput(isian[peran].corrective ?? 0, (v) => ubahPimpinan(peran, 'corrective', v))}
        </label>
        <label className="field">Emergency Drill
          {angkaInput(isian[peran].drill, (v) => ubahPimpinan(peran, 'drill', v))}
        </label>
        <label className="field">Pekerjaan Administrasi
          {angkaInput(isian[peran].admin, (v) => ubahPimpinan(peran, 'admin', v))}
        </label>
      </div>
      <div className="card-title-sm">Perawatan Mandiri per periode (site selesai, maks {SITE_PER_BULAN}/bulan)</div>
      <div className="field-grid">
        {labelSlot.map((bulan, i) => (
          <label className="field" key={bulan}>{bulan}
            {angkaInput(isian[peran].perawatan[i], (v) => ubahPerawatan(peran, i, v))}
          </label>
        ))}
      </div>
      <p className="muted">
        Pengawasan keselamatan pekerjaan terisi otomatis dari Total Dinasan
        (hari kerja sheet jadwal bulanan).
      </p>
    </div>
  );

  return (
    <div>
      <h1>KPI Kertas Kerja</h1>
      <div className="card">
        <div className="card-title">1. Unggah file KPI Kertas Kerja</div>
        <p className="muted">
          File yang sama akan diunduh kembali dengan nilai manual terisi ulang.
          Rumus sheet Lampiran KPI F, Lampiran KPI DF, dan Lampiran KPI
          Technician dipertahankan dan terhitung ulang saat dibuka di Excel.
          Jadwal shift dan perawatan bulanan tetap diisi di sheet bulanannya.
        </p>
        <input className="input" type="file" accept=".xlsx,.xlsm" onChange={pilihFile} disabled={sibuk} />
        {namaFile && <p className="muted">Terbaca: {namaFile}</p>}
        <label className="field">Periode KPI
          <select className="input" value={periode} onChange={(e) => setPeriode(e.target.value)}>
            {PERIODE_KPI.map((p) => (
              <option key={p.kunci} value={p.kunci}>{p.label}</option>
            ))}
          </select>
        </label>
        <p className="muted">
          Data perawatan, hari kerja, dan PIC ditarik langsung dari Drive
          sesuai periode terpilih (Semester 1 Jan–Jun, Semester 2 Jul–Des,
          Tahunan Jan–Des) dan ditulis ke sel statistik template; rumus
          Lampiran tetap menghitung dari nilai itu. Tanpa memuat Drive,
          file diunduh seperti sebelumnya dari nilai manual template.
        </p>
        <label className="field">Tahun KPI
          <input
            className="input" type="number" inputMode="numeric" value={tahun}
            onChange={(e) => setTahun(e.target.value)}
          />
        </label>
      </div>

      {isian && (
        <>
          <div className="card">
            <div className="card-title">Data dari Drive ({PERIODE_KPI.find((p) => p.kunci === periode)?.label} {tahun})</div>
            <p className="muted">
              Poin Perawatan Mandiri teknisi dari personil shift malam yang
              mengerjakan perawatan MR (poin = jumlah lokasi berbeda per
              tanggal), hari kerja dan PIC serah terima dari folder shift
              (Shift BIPO dan PIC Shift), perawatan instrumen dari folder
              Perawatan instrumen (setelah Agustus dari sheet-nya di Jadwal
              Kunjungan MR; poinnya hanya pratinjau, tidak masuk Lampiran).
              Muat dulu, periksa pratinjau dan pemetaan nama,
              lalu terapkan ke form.
            </p>
            <button className="btn" type="button" onClick={muatDrive} disabled={sibuk}>
              Muat data dari Drive
            </button>
            {statusDrive && <p className="muted">{statusDrive}</p>}
            {hasilDrive && (
              <>
                {hasilDrive.peringatan.map((w, i) => (
                  <p className="muted" key={i}>⚠ {w}</p>
                ))}
                {(hasilDrive.sumber || []).length > 0 && (
                  <>
                    <div className="card-title-sm">File sumber yang dipakai</div>
                    {hasilDrive.sumber.map((sumber, i) => (
                      <p className="muted" key={i}>{sumber}</p>
                    ))}
                  </>
                )}
                <div className="card-title-sm">Pemetaan nama Drive ke template</div>
                {daftarNamaSumber(hasilDrive, roster).map(({ nama, kunci }) => (
                  <label className="field" key={nama}>
                    {nama}{kunci === null ? ' (tidak dikenali)' : ''}
                    <select
                      className="input" value={pemetaan[nama] ?? 'abaikan'}
                      onChange={(e) => setPemetaan((s) => ({
                        ...s,
                        [nama]: e.target.value === 'abaikan' || e.target.value === 'foreman' || e.target.value === 'deputy'
                          ? e.target.value : Number(e.target.value),
                      }))}
                    >
                      <option value="abaikan">Abaikan</option>
                      {roster.map((r) => (
                        <option key={String(r.kunci)} value={String(r.kunci)}>
                          {r.panggilan ? `${r.panggilan} — ` : ''}{r.nama}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <div className="card-title-sm">Pratinjau hasil periode ini</div>
                <p className="muted">
                  Site perawatan selesai per slot: {hasilDrive.labelSlot.map((l, i) =>
                    `${l} ${hasilDrive.situsPerSlot[i]}`).join(' · ')}
                </p>
                {roster.map((r) => (
                  <p className="muted" key={String(r.kunci)}>
                    {r.nama}: perawatan {totalSlot(gabungan[r.kunci].perawatan)} poin ·
                    instrumen {totalSlot(gabungan[r.kunci].instrumen)} poin ·
                    hari kerja {totalSlot(gabungan[r.kunci].hariKerja)} ·
                    PIC {totalSlot(gabungan[r.kunci].pic)}
                  </p>
                ))}
                <button className="btn btn-primary" type="button" onClick={terapkanDrive} disabled={sibuk}>
                  Terapkan data Drive ke form
                </button>
                {isian.drive && <p className="muted">Data Drive sudah diterapkan; mengubah periode/tahun perlu muat ulang.</p>}
              </>
            )}
          </div>

          {bagianPimpinan('2. Lampiran KPI F (Foreman)', 'foreman')}
          {bagianPimpinan('3. Lampiran KPI DF (Deputy Foreman)', 'deputy')}

          <div className="card">
            <div className="card-title">4. Emergency Drill teknisi</div>
            <p className="muted">
              Nama panggilan PIC drill, dipisah koma. Rumus di template hanya
              membaca dua baris PIC ini, jadi gabungkan semua PIC ke dua baris
              tersebut.
            </p>
            {isian.drillPic.map((teks, i) => (
              <label className="field" key={i}>PIC drill baris {i + 1}
                <input
                  className="input" type="text" value={teks}
                  onChange={(e) => ubahDrill(i, e.target.value)}
                />
              </label>
            ))}
          </div>

          <div className="card">
            <div className="card-title">5. Lampiran KPI Technician</div>
            <p className="muted">
              Perawatan Mandiri dan PIC teknisi berasal dari data Drive yang
              diterapkan di atas (atau rumus template bila Drive tidak dimuat).
              Yang diisi manual di sini: Corrective Maintenance dan Pekerjaan
              Tambahan. PIC Juli–Agustus hanya dipakai tanpa data Drive.
            </p>
            {isian.teknisi.map((t, i) => (
              <div key={i}>
                <div className="card-title-sm">{t.nama || `Teknisi ${i + 1}`}</div>
                <div className="field-grid">
                  <label className="field">Corrective Maintenance
                    {angkaInput(t.corrective, (v) => ubahTeknisi(i, 'corrective', v))}
                  </label>
                  <label className="field">Pekerjaan Tambahan
                    {angkaInput(t.tambahan, (v) => ubahTeknisi(i, 'tambahan', v))}
                  </label>
                  <label className="field">PIC Serah Terima Juli
                    {angkaInput(t.picJuli, (v) => ubahTeknisi(i, 'picJuli', v))}
                  </label>
                  <label className="field">PIC Serah Terima Agustus
                    {angkaInput(t.picAgustus, (v) => ubahTeknisi(i, 'picAgustus', v))}
                  </label>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="card-title">6. Nilai siap isi aplikasi KPI perusahaan</div>
            <p className="muted">
              Teknisi diisi angka mentah seperti Lampiran. Foreman diisi
              nilai mentah bersatuan dengan targetnya: Perbaikan Peralatan
              dan Emergency Drill target 0 Event, Perawatan mandiri target
              276 Item (bawaan semester maupun tahunan, sesuai contoh
              Planning KPI Foreman 12 bulan), Pekerjaan Administrasi
              target 10 Report, Pengawasan Keselamatan target 118 Hari.
              Deputy diisi persen: nilai mentah dibagi penyebut terjadwal
              kali 100%. Penyebut bawaan Deputy: Corrective 0, Emergency
              Drill 2, Perawatan Mandiri {SITE_PER_BULAN} site x {jumlahBulan} bulan,
              Administrasi 10, Pengawasan hari dinas terjadwal Shift BIPO
              periode ini (tanggal berkode selain libur). Semua target
              Foreman dan penyebut Deputy bisa diubah.
              Nilai mengikuti data Drive yang diterapkan dan isian manual
              di atas; tanpa Drive, Perawatan Mandiri/Administrasi teknisi
              dan Pengawasan memakai hasil Lampiran di file template.
            </p>
            {['foreman', 'deputy'].map((peran) => (
              <div key={peran}>
                <div className="card-title-sm">
                  {peran === 'foreman' ? 'Target Foreman' : 'Penyebut Deputy Foreman'}
                </div>
                <div className="field-grid">
                  {Object.entries(penyebutBawaanPimpinan(isian, peran, jumlahBulan)).map(([kat, bawaan]) => (
                    <label className="field" key={kat}>{kat}
                      {angkaInput(penyebut[peran]?.[kat] ?? bawaan,
                        (v) => ubahPenyebut(peran, kat, v))}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            {nilaiSiapIsi.map((orang) => (
              <div key={`${orang.peran}-${orang.nama}`}>
                <div className="card-title-sm">{orang.nama} ({orang.peran})</div>
                {orang.kategori.map((k) => (
                  <p className="muted" key={k.nama}>
                    {k.nama}: {k.satuan
                      ? `${k.nilai} ${k.satuan} (target ${k.target} ${k.satuan})`
                      : orang.persen
                        ? `${k.persen}% (${k.nilai}/${k.penyebut})` : k.nilai}
                  </p>
                ))}
                <button
                  className="btn" type="button"
                  onClick={() => salinTeks(
                    teksNilaiPerOrang(orang, judulPeriode),
                    `Nilai ${orang.nama} tersalin`)}
                >
                  Salin nilai {orang.nama}
                </button>
              </div>
            ))}
            <button
              className="btn" type="button"
              onClick={() => salinTeks(tsvNilaiSiapIsi(nilaiSiapIsi),
                'Semua nilai tersalin (TSV, tempel ke spreadsheet)')}
            >
              Salin semua (TSV)
            </button>{' '}
            <button className="btn" type="button" onClick={unduhCsv}>
              Unduh CSV
            </button>
          </div>

          <button className="btn btn-primary" type="button" onClick={unduh} disabled={sibuk}>
            Unduh KPI Kertas Kerja {PERIODE_KPI.find((p) => p.kunci === periode)?.label} {tahun}
          </button>
        </>
      )}
    </div>
  );
}
