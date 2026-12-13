/**
 * TinyPDF LITE — Çok Platformlu Yerel API İstemcisi (apiClient.js)
 * ----------------------------------------------------------------
 * Hem aynı port üzerinden (start.py / Baslat_Windows.bat / Baslat_Mac.command / baslat_linux.sh)
 * hem de doğrudan index.html açıldığında 8000 portundan yerel dönüştürücüye bağlanır.
 */

const ApiClient = (() => {
  const isLocalHttp =
    window.location.protocol.startsWith("http") &&
    (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost");

  const BASE_URL = isLocalHttp ? "" : "http://127.0.0.1:8000";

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

  return {
    BASE_URL,
    checkHealth,
    convertOfficeToPdf,
  };
})();
