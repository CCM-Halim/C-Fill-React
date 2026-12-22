/**
 * pdfTeks.js — ekstrak item teks PDF di browser pakai pdfjs-dist.
 * pdfjs dimuat dinamis (dynamic import) supaya bundle utama tidak membengkak
 * untuk pengguna yang tidak membuka Laporan Bulanan; worker-nya di-bundle
 * Vite lewat ?url. Hasil: [{str, x, y, page, lebar}] dengan y dari ATAS
 * halaman (koordinat pdfjs aslinya dari bawah), siap di-parse
 * parseBarisCpDariItemPdf di laporanBulanan.js.
 */
let pdfjsPromise = null;

async function muatPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjs, worker] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

export async function ekstrakItemTeksPdf(arrayBuffer) {
  const pdfjs = await muatPdfjs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const doc = await loadingTask.promise;
  try {
    const items = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        items.push({
          str: it.str,
          x: it.transform[4],
          y: vp.height - it.transform[5],
          page: p,
          lebar: vp.width,
        });
      }
    }
    return items;
  } finally {
    // pdfjs-dist v6: PDFDocumentProxy tidak punya destroy() — yang punya
    // adalah loadingTask. Kegagalan bersih-bersih tidak boleh menggagalkan
    // ekstraksi yang sudah berhasil, jadi semua dijaga typeof + try/catch.
    try { if (typeof doc.cleanup === 'function') await doc.cleanup(); } catch { /* abaikan */ }
    try { if (typeof loadingTask.destroy === 'function') await loadingTask.destroy(); } catch { /* abaikan */ }
  }
}
