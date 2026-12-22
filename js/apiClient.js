/**
 * TinyPDF LITE — Yerel API İstemcisi (apiClient.js)
 * -------------------------------------------------
 * Uygulama başlatıcıyla (start.py / Start_Windows.bat / Start_Mac.command / Start_linux.sh)
 * açıldığında aynı adresi kullanır; index.html doğrudan dosya olarak açılırsa 127.0.0.1:8000'e gider.
 */

const ApiClient = (() => {
  const isLocalHttp =
    window.location.protocol.startsWith("http") &&
    (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost");

  // Aynı yerel porttan sunuluyorsak göreli yol ("") CORS derdi çıkarmaz.
  const BASE_URL = isLocalHttp ? "" : "http://127.0.0.1:8000";

  // Yerel Python servisinin ayakta olup olmadığını kısa zaman aşımıyla kontrol eder.
  async function checkHealth() {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    try {
      const response = await fetch(`${BASE_URL}/api/health`, {
        method: "GET",
        signal: controller.signal,
      });

      if (!response.ok) {
        return { online: false, officeReady: false, libreofficeAvailable: false, pythonEngineAvailable: false };
      }

      const data = await response.json();
      return {
        online: data.status === "ok",
        officeReady: Boolean(data.office_ready || data.libreoffice_available || data.python_engine_available),
        libreofficeAvailable: Boolean(data.libreoffice_available),
        pythonEngineAvailable: Boolean(data.python_engine_available),
        platform: data.platform || "",
      };
    } catch (_) {
      return { online: false, officeReady: false, libreofficeAvailable: false, pythonEngineAvailable: false };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // Office belgelerini yerel /api/convert uç noktasına gönderip PDF baytlarını alır.
  async function convertOfficeToPdf(file) {
    const formData = new FormData();
    formData.append("file", file);

    let response;
    try {
      response = await fetch(`${BASE_URL}/api/convert`, {
        method: "POST",
        body: formData,
      });
    } catch (_) {
      throw new Error("Yerel dönüştürme sunucusuna bağlanılamadı.");
    }

    if (!response.ok) {
      let detail = "Office belgesi dönüştürülemedi.";
      try {
        const errJson = await response.json();
        if (errJson.detail) detail = errJson.detail;
      } catch (_) {}
      throw new Error(detail);
    }

    const arrayBuffer = await response.arrayBuffer();
    return new Uint8Array(arrayBuffer);
  }

  // Derlenmiş PDF baytlarını yerel PyMuPDF + Pillow sıkıştırma servisine gönderir.
  async function compressPdf(pdfBytes, filename = "document.pdf") {
    const formData = new FormData();
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    formData.append("file", blob, filename);

    let response;
    try {
      response = await fetch(`${BASE_URL}/api/compress`, {
        method: "POST",
        body: formData,
      });
    } catch (_) {
      throw new Error("Yerel sıkıştırma sunucusuna bağlanılamadı.");
    }

    if (!response.ok) {
      let detail = "PDF sıkıştırılamadı.";
      try {
        const errJson = await response.json();
        if (errJson.detail) detail = errJson.detail;
      } catch (_) {}
      throw new Error(detail);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    const originalSize = Number(response.headers.get("X-Original-Size")) || pdfBytes.length;
    const compressedSize = Number(response.headers.get("X-Compressed-Size")) || bytes.length;
    return { bytes, originalSize, compressedSize };
  }

  return {
    BASE_URL,
    checkHealth,
    convertOfficeToPdf,
    compressPdf,
  };
})();
