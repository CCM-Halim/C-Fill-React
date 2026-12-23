import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './components/AuthContext';
import { ToastProvider } from './components/Toast';
import LoginScreen from './components/LoginScreen';
import { KartuFotoProvider } from './components/KartuFotoContext';
import Sidebar from './components/Sidebar';
import BackButton from './components/BackButton';
import Dashboard from './pages/Dashboard';
import PeralatanIndex from './pages/PeralatanIndex';
import SiteList from './pages/SiteList';
import SiteCategoryList from './pages/SiteCategoryList';
import ChecksheetForm from './pages/ChecksheetForm';
import InstrumenPage from './pages/InstrumenPage';
import DokumentasiPage from './pages/DokumentasiPage';
import EntryExitPage from './pages/EntryExitPage';
import MasukKeluarJalurPage from './pages/MasukKeluarJalurPage';
import VerifikasiIndex from './pages/VerifikasiIndex';
import VerifikasiSite from './pages/VerifikasiSite';
import PanduanProgressPage from './pages/PanduanProgressPage';
import Ecs3Page from './pages/Ecs3Page';
import QualityReportsPage from './pages/QualityReportsPage';
import LaporanBulananPage from './pages/LaporanBulananPage';
import LaporanTahunanPage from './pages/LaporanTahunanPage';
import PermintaanKendaraanPage from './pages/PermintaanKendaraanPage';
import { isAdminEmail } from './config/access';

function AppShell() {
  const { user, isForeman, checkingSilent } = useAuth();

  if (checkingSilent) {
    // Lagi nyoba pulihkan sesi diam-diam (silent login) - jangan kelip ke
    // layar login dulu, cukup layar kosong sebentar (biasanya <1 detik).
    return <div className="app-loading-blank" />;
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <KartuFotoProvider>
    <div className="app-shell">
      <Sidebar />
      <main className="main">
        <BackButton />
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/peralatan" element={<PeralatanIndex />} />
          <Route path="/peralatan/:buildingCategory" element={<SiteList />} />
          <Route path="/peralatan/:buildingCategory/:siteName" element={<SiteCategoryList />} />
          <Route path="/peralatan/:buildingCategory/:siteName/:categoryId" element={<ChecksheetForm />} />
          <Route path="/instrumen" element={<InstrumenPage />} />
          <Route path="/dokumentasi" element={<DokumentasiPage />} />
          <Route path="/entry-exit" element={<EntryExitPage />} />
          <Route path="/jalur" element={<MasukKeluarJalurPage />} />
          <Route path="/panduan" element={<PanduanProgressPage />} />
          {isAdminEmail(user.email)
            ? <Route path="/ecs3" element={<Ecs3Page />} />
            : <Route path="/ecs3" element={<Navigate to="/" replace />} />}
          {isAdminEmail(user.email)
            ? <Route path="/quality-reports" element={<QualityReportsPage />} />
            : <Route path="/quality-reports" element={<Navigate to="/" replace />} />}
          {isAdminEmail(user.email)
            ? <Route path="/laporan-bulanan" element={<LaporanBulananPage />} />
            : <Route path="/laporan-bulanan" element={<Navigate to="/" replace />} />}
          {isAdminEmail(user.email)
            ? <Route path="/laporan-tahunan" element={<LaporanTahunanPage />} />
            : <Route path="/laporan-tahunan" element={<Navigate to="/" replace />} />}
          {isAdminEmail(user.email)
            ? <Route path="/permintaan-kendaraan" element={<PermintaanKendaraanPage />} />
            : <Route path="/permintaan-kendaraan" element={<Navigate to="/" replace />} />}
          {isForeman ? (
            <>
              <Route path="/verifikasi" element={<VerifikasiIndex />} />
              <Route path="/verifikasi/:buildingCategory/:siteName" element={<VerifikasiSite />} />
            </>
          ) : (
            <Route path="/verifikasi/*" element={<Navigate to="/" replace />} />
          )}
        </Routes>
      </main>
    </div>
    </KartuFotoProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ToastProvider>
  );
}
