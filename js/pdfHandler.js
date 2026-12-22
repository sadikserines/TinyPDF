/**
 * TinyPDF LITE — PDF ve Görsel İşleme Motoru (pdfHandler.js)
 * ----------------------------------------------------------
 * - PDF.js: Sayfaları yüksek DPI Canvas olarak çizer ve seçilebilir TextLayer üretir.
 * - PDF-lib: Sayfa birleştirme, döndürme, kopyalama, boş sayfa ekleme ve düzenleme
 *   katmanlarını (vurgulama için BlendMode.Multiply dahil) tarayıcı içinde derler.
 * - Yedekler: Yerel sunucu kapalıysa temel DOCX/XLSX/PPTX dönüştürme ve Object Stream
 *   PDF sıkıştırma işlemlerini doğrudan tarayıcıda çalıştırır.
 */

const PdfHandler = (() => {
  // PDF.js worker yolunu ayarla
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
  const BROWSER_OFFICE_EXTENSIONS = new Set([".docx", ".xlsx", ".xls", ".csv", ".pptx"]);
  const OFFICE_EXTENSIONS = new Set([
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".csv",
    ".ppt",
    ".pptx",
    ".odt",
    ".ods",
    ".odp",
    ".rtf",
  ]);

  // Her canvas için ayrı aktif render görevini tutuyoruz (sürekli kaydırmada çoklu sayfa çakışmasın)
  const canvasRenderTasks = new WeakMap();

  /**
   * Dosya uzantısını küçük harfle döndürür (ör. ".pdf")
   */
  function getExtension(filename) {
    const idx = filename.lastIndexOf(".");
    return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
  }

  /**
   * Dosyanın türünü belirler: 'pdf' | 'image' | 'office' | 'unsupported'
   */
  function classifyFile(file) {
    const ext = getExtension(file.name);
    if (ext === ".pdf" || file.type === "application/pdf") return "pdf";
    if (IMAGE_EXTENSIONS.has(ext) || file.type.startsWith("image/")) return "image";
    if (OFFICE_EXTENSIONS.has(ext)) return "office";
    return "unsupported";
  }

  /**
   * Yüklenen bir resmi (PNG, JPG, WEBP) tarayıcı içinde tek sayfalık A4 PDF'e dönüştürür.
   * Canvas üzerinden geçirdiğimiz için EXIF yönlendirmesi ve WebP gibi formatlar sorunsuz çalışır.
   */
  async function convertImageToPdfBytes(file) {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Resim okunamadı: ${file.name}`));
        el.src = imgUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;

      const ctx = canvas.getContext("2d");
      const ext = getExtension(file.name);
      const isTransparentType = ext === ".png" || ext === ".webp";

      if (!isTransparentType) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0);

      const mimeType = isTransparentType ? "image/png" : "image/jpeg";
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, mimeType, 0.92));
      const imgBytes = new Uint8Array(await blob.arrayBuffer());

      const pdfDoc = await window.PDFLib.PDFDocument.create();
      const embeddedImg = isTransparentType
        ? await pdfDoc.embedPng(imgBytes)
        : await pdfDoc.embedJpg(imgBytes);

      // Resmin en/boy oranına göre dikey veya yatay A4 seç
      const isLandscape = canvas.width > canvas.height;
      const pageWidth = isLandscape ? 841.89 : 595.28;
      const pageHeight = isLandscape ? 595.28 : 841.89;
      const margin = 24;

      const maxWidth = pageWidth - margin * 2;
      const maxHeight = pageHeight - margin * 2;
      const scale = Math.min(maxWidth / embeddedImg.width, maxHeight / embeddedImg.height);

      const drawWidth = embeddedImg.width * scale;
      const drawHeight = embeddedImg.height * scale;

      const page = pdfDoc.addPage([pageWidth, pageHeight]);
      page.drawImage(embeddedImg, {
        x: (pageWidth - drawWidth) / 2,
        y: (pageHeight - drawHeight) / 2,
        width: drawWidth,
        height: drawHeight,
      });

      return await pdfDoc.save();
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  /**
   * PDF baytlarını PDF.js ile yükler.
   * ÖNEMLİ: pdfBytes.slice() ile kopya veriyoruz; çünkü PDF.js worker'a gönderdiği
   * ArrayBuffer'ı detach eder. Orijinal pdfBytes daha sonra PDF-lib export için gerekli.
   */
  async function loadPdfJsDocument(pdfBytes) {
    const loadingTask = window.pdfjsLib.getDocument({ data: pdfBytes.slice() });
    const pdfJsDoc = await loadingTask.promise;
    return pdfJsDoc;
  }

  /**
   * Belirli bir sayfayı küçük resim (thumbnail) Data URL olarak render eder.
   */
  async function renderThumbnail(pdfJsDoc, pageNumber, targetWidth = 280) {
    const pdfPage = await pdfJsDoc.getPage(pageNumber);
    const baseViewport = pdfPage.getViewport({ scale: 1 });
    const scale = Math.min(Math.max(targetWidth / baseViewport.width, 0.3), 1.0);
    const viewport = pdfPage.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await pdfPage.render({
      canvasContext: ctx,
      viewport,
    }).promise;

    return canvas.toDataURL("image/jpeg", 0.86);
  }

  function canConvertOfficeInBrowser(file) {
    return BROWSER_OFFICE_EXTENSIONS.has(getExtension(file.name));
  }

  /**
   * Sunucusuz Tarayıcı İçi Office -> PDF Yedek Dönüştürücü:
   * Yerel API çalışmıyorken .docx (mammoth.js), .xlsx/.xls/.csv (SheetJS) ve .pptx (JSZip)
   * dosyalarını doğrudan tarayıcıda çok sayfalı PDF'e çevirir.
   */
  async function convertOfficeInBrowser(file) {
    const ext = getExtension(file.name);
    const arrayBuffer = await file.arrayBuffer();
    let htmlContent = "";
    let isLandscape = false;

    if (ext === ".docx") {
      if (!window.mammoth) {
        throw new Error("DOCX dönüştürme kütüphanesi (mammoth.js) yüklenemedi.");
      }
      const result = await window.mammoth.convertToHtml({ arrayBuffer });
      htmlContent = result.value || "<p>(Boş Word belgesi)</p>";
    } else if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
      if (!window.XLSX) {
        throw new Error("Excel dönüştürme kütüphanesi (SheetJS) yüklenemedi.");
      }
      const workbook = window.XLSX.read(arrayBuffer, { type: "array" });
      isLandscape = true; // Tablolar yatay A4'te çok daha okunaklı görünür
      const parts = [];
      workbook.SheetNames.forEach((sheetName) => {
        const sheet = workbook.Sheets[sheetName];
        const tableHtml = window.XLSX.utils.sheet_to_html(sheet, { editable: false });
        parts.push(`<div class="office-sheet-title">${escapeBasicHtml(sheetName)}</div>${tableHtml}`);
      });
      htmlContent = parts.join("") || "<p>(Boş Excel çalışma kitabı)</p>";
    } else if (ext === ".pptx") {
      if (!window.JSZip) {
        throw new Error("PPTX dönüştürme kütüphanesi (JSZip) yüklenemedi.");
      }
      return await convertPptxInBrowser(arrayBuffer);
    } else {
      throw new Error(
        `${ext.toUpperCase()} formatı için lütfen Start_Windows.bat / Start_Mac.command / Start_linux.sh ile uygulamayı başlatın.`
      );
    }

    if (!window.html2canvas) {
      throw new Error("Sayfa görüntüleyici (html2canvas) yüklenemedi.");
    }

    // Gizli A4 sahnesi oluştur ve HTML'i içine yerleştir
    const stageWidth = isLandscape ? 1122 : 794;
    const stagePageHeight = isLandscape ? 794 : 1122;

    const stage = document.createElement("div");
    stage.className = "office-render-stage";
    stage.style.width = `${stageWidth}px`;
    stage.innerHTML = htmlContent;
    document.body.appendChild(stage);

    try {
      const fullCanvas = await window.html2canvas(stage, {
        scale: 2,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
      });

      const pdfDoc = await window.PDFLib.PDFDocument.create();
      const pageW = isLandscape ? 841.89 : 595.28;
      const pageH = isLandscape ? 595.28 : 841.89;

      // Uzun belgeleri A4 sayfa dilimlerine böl
      const sliceHeightPx = Math.floor(stagePageHeight * 2); // scale: 2
      const totalPages = Math.max(1, Math.ceil(fullCanvas.height / sliceHeightPx));

      for (let i = 0; i < totalPages; i++) {
        const srcY = i * sliceHeightPx;
        const srcH = Math.min(sliceHeightPx, fullCanvas.height - srcY);

        const sliceCanvas = document.createElement("canvas");
        sliceCanvas.width = fullCanvas.width;
        sliceCanvas.height = sliceHeightPx;
        const ctx = sliceCanvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(fullCanvas, 0, srcY, fullCanvas.width, srcH, 0, 0, fullCanvas.width, srcH);

        const blob = await new Promise((resolve) => sliceCanvas.toBlob(resolve, "image/jpeg", 0.92));
        const imgBytes = new Uint8Array(await blob.arrayBuffer());
        const embedded = await pdfDoc.embedJpg(imgBytes);

        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
      }

      return await pdfDoc.save();
    } finally {
      stage.remove();
    }
  }

  function escapeBasicHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  /**
   * Sunucusuz Tarayıcı İçi PPTX -> PDF Dönüştürücü (JSZip + XML + html2canvas + pdf-lib):
   * Her slaydın metinlerini ve gömülü resimlerini çıkarıp 16:9 slayt sayfaları olarak PDF'e derler.
   */
  async function convertPptxInBrowser(arrayBuffer) {
    const zip = await window.JSZip.loadAsync(arrayBuffer);
    const slideFiles = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)/i)?.[1] || "0", 10);
        const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || "0", 10);
        return na - nb;
      });

    if (slideFiles.length === 0) {
      throw new Error("PPTX içinde okunabilir slayt bulunamadı.");
    }

    const parser = new DOMParser();
    const pdfDoc = await window.PDFLib.PDFDocument.create();
    const pageW = 841.89; // Yatay A4 / 16:9 uyumlu
    const pageH = 595.28;

    for (let sIdx = 0; sIdx < slideFiles.length; sIdx++) {
      const slidePath = slideFiles[sIdx];
      const xmlStr = await zip.files[slidePath].async("string");
      const xmlDoc = parser.parseFromString(xmlStr, "application/xml");

      // Slayttaki paragraf metinlerini çıkar
      const paragraphs = [];
      const pNodes = xmlDoc.getElementsByTagName("a:p");
      for (let i = 0; i < pNodes.length; i++) {
        const tNodes = pNodes[i].getElementsByTagName("a:t");
        let line = "";
        for (let j = 0; j < tNodes.length; j++) {
          line += tNodes[j].textContent || "";
        }
        if (line.trim()) paragraphs.push(line.trim());
      }

      // Slaytla ilişkili gömülü görselleri bul
      const slideImages = [];
      const relsPath = slidePath.replace("ppt/slides/", "ppt/slides/_rels/") + ".rels";
      if (zip.files[relsPath]) {
        const relsStr = await zip.files[relsPath].async("string");
        const relsDoc = parser.parseFromString(relsStr, "application/xml");
        const relNodes = relsDoc.getElementsByTagName("Relationship");
        for (let i = 0; i < relNodes.length; i++) {
          const target = relNodes[i].getAttribute("Target") || "";
          if (/\.(png|jpe?g|webp)$/i.test(target)) {
            const mediaPath = target.replace(/^\.\.\//, "ppt/");
            if (zip.files[mediaPath]) {
              const b64 = await zip.files[mediaPath].async("base64");
              const ext = getExtension(mediaPath).replace(".", "") || "png";
              slideImages.push(`data:image/${ext === "jpg" ? "jpeg" : ext};base64,${b64}`);
            }
          }
        }
      }

      const stage = document.createElement("div");
      stage.className = "office-render-stage";
      stage.style.width = "1122px";
      stage.style.height = "794px";
      stage.style.display = "flex";
      stage.style.flexDirection = "column";
      stage.style.justifyContent = "space-between";
      stage.style.padding = "48px 60px";

      const titleText = paragraphs[0] || `Slayt ${sIdx + 1}`;
      const bodyHtml = paragraphs
        .slice(1)
        .map((line) => `<p style="font-size:17px;margin:0 0 10px;color:#1f2937;">• ${escapeBasicHtml(line)}</p>`)
        .join("");
      const imgsHtml = slideImages
        .slice(0, 2)
        .map((src) => `<img src="${src}" style="max-height:260px;max-width:48%;object-fit:contain;border-radius:6px;" />`)
        .join("");

      stage.innerHTML = `
        <div>
          <div style="font-size:12px;font-weight:700;color:#e5322d;margin-bottom:8px;">SLAYT ${sIdx + 1} / ${slideFiles.length}</div>
          <h1 style="font-size:30px;margin:0 0 18px;color:#0f172a;border-bottom:2px solid #e2e8f0;padding-bottom:10px;">${escapeBasicHtml(titleText)}</h1>
          <div>${bodyHtml}</div>
          ${imgsHtml ? `<div style="display:flex;gap:16px;margin-top:16px;align-items:center;">${imgsHtml}</div>` : ""}
        </div>
        <div style="text-align:right;font-size:12px;color:#94a3b8;">${sIdx + 1}</div>
      `;

      document.body.appendChild(stage);
      try {
        const canvas = await window.html2canvas(stage, { scale: 2, backgroundColor: "#ffffff", logging: false });
        const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.92));
        const embedded = await pdfDoc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
      } finally {
        stage.remove();
      }
    }

    return await pdfDoc.save();
  }

  /**
   * Belirli bir sayfanın düz metnini çıkarır (Ctrl+F belge içi arama için).
   */
  async function extractPageText(pdfJsDoc, pageNumber) {
    const pdfPage = await pdfJsDoc.getPage(pageNumber);
    const textContent = await pdfPage.getTextContent();
    return textContent.items.map((item) => item.str).join(" ");
  }

  /**
   * Belirli bir sayfayı yüksek DPI (pikselleşmeden) hedef Canvas'a çizer
   * ve opsiyonel textLayerEl verildiyse seçilebilir PDF.js metin katmanını oluşturur.
   */
  async function renderHighResPreview(pdfJsDoc, pageNumber, canvas, zoomScale, textLayerEl = null) {
    const existingTask = canvasRenderTasks.get(canvas);
    if (existingTask) {
      try {
        existingTask.cancel();
      } catch (_) {
        // İptal hatalarını yoksay
      }
      canvasRenderTasks.delete(canvas);
    }

    const pdfPage = await pdfJsDoc.getPage(pageNumber);
    const viewport = pdfPage.getViewport({ scale: zoomScale });

    // Retina / HiDPI ekranlarda keskin görünüm için devicePixelRatio çarpanı
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const outputScale = dpr;

    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = "100%";
    canvas.style.height = "100%";

    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const renderContext = {
      canvasContext: ctx,
      viewport,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null,
    };

    const task = pdfPage.render(renderContext);
    canvasRenderTasks.set(canvas, task);

    try {
      await task.promise;
    } catch (err) {
      if (err && err.name === "RenderingCancelledException") {
        return null;
      }
      throw err;
    } finally {
      if (canvasRenderTasks.get(canvas) === task) {
        canvasRenderTasks.delete(canvas);
      }
    }

    // Seçilebilir ve aranabilir PDF.js metin katmanını (TextLayer) oluştur
    if (textLayerEl && window.pdfjsLib && window.pdfjsLib.renderTextLayer) {
      try {
        textLayerEl.innerHTML = "";
        textLayerEl.style.setProperty("--scale-factor", String(viewport.scale));
        const textContent = await pdfPage.getTextContent();
        const textTask = window.pdfjsLib.renderTextLayer({
          textContentSource: textContent,
          container: textLayerEl,
          viewport,
          textDivs: [],
        });
        await textTask.promise;
      } catch (textErr) {
        // Metin katmanı iptali veya taranmış (metinsiz) PDF hatasını sessiz geç
        if (!textErr || textErr.name !== "AbortException") {
          console.warn("TextLayer uyarısı:", textErr);
        }
      }
    }

    return {
      width: Math.floor(viewport.width),
      height: Math.floor(viewport.height),
    };
  }

  /**
   * Bir sayfanın doğal (scale = 1) genişlik ve yüksekliğini döndürür (Sığdır hesaplaması için).
   */
  async function getPageBaseDimensions(pdfJsDoc, pageNumber) {
    const pdfPage = await pdfJsDoc.getPage(pageNumber);
    const viewport = pdfPage.getViewport({ scale: 1 });
    return { width: viewport.width, height: viewport.height };
  }

  /**
   * Çalışma alanındaki mevcut sayfa sırasını, döndürmeleri, kopyaları, boş sayfaları
   * ve (varsa) sayfa üzeri düzenleme/filigran katmanlarını PDF-lib ile derler.
   */
  async function buildFinalPdf(pagesList, sourceDocsMap, renderOverlayPngForPage = null) {
    const { PDFDocument, degrees, BlendMode } = window.PDFLib;
    const outputPdf = await PDFDocument.create();

    // Aynı kaynak PDF'ten gelen sayfaları tek toplu copyPages() çağrısıyla kopyala:
    // Böylece pdf-lib ortak font, görsel ve Form XObject kaynaklarını her sayfa için
    // tekrar çoğaltmaz (çok sayfalı PDF'lerde çıktı boyutu şişmesini önler).
    // Çoğaltılmış (duplicate) sayfalar ise bağımsız PDFPage nesnesi alması için sonraki tura ayrılır.
    const docPassBuckets = {};
    const occurrenceCountByDocPage = {};

    pagesList.forEach((pageItem, listIdx) => {
      if (pageItem.type === "blank") return;
      if (!sourceDocsMap[pageItem.docId]) return;

      const occKey = `${pageItem.docId}_${pageItem.sourcePageIndex}`;
      const passIdx = occurrenceCountByDocPage[occKey] || 0;
      occurrenceCountByDocPage[occKey] = passIdx + 1;

      if (!docPassBuckets[pageItem.docId]) docPassBuckets[pageItem.docId] = [];
      if (!docPassBuckets[pageItem.docId][passIdx]) {
        docPassBuckets[pageItem.docId][passIdx] = { indices: [], itemIndices: [] };
      }
      docPassBuckets[pageItem.docId][passIdx].indices.push(pageItem.sourcePageIndex);
      docPassBuckets[pageItem.docId][passIdx].itemIndices.push(listIdx);
    });

    const copiedPagesByListIdx = new Array(pagesList.length).fill(null);

    for (const [docId, passes] of Object.entries(docPassBuckets)) {
      const sourceDoc = sourceDocsMap[docId];
      if (!sourceDoc) continue;
      const srcPdfLibDoc = await PDFDocument.load(sourceDoc.bytes, {
        ignoreEncryption: true,
      });
      for (const bucket of passes) {
        if (!bucket || bucket.indices.length === 0) continue;
        const copiedBatch = await outputPdf.copyPages(srcPdfLibDoc, bucket.indices);
        copiedBatch.forEach((copiedPage, i) => {
          copiedPagesByListIdx[bucket.itemIndices[i]] = copiedPage;
        });
      }
    }

    for (let listIdx = 0; listIdx < pagesList.length; listIdx++) {
      const pageItem = pagesList[listIdx];
      let targetPage;
      let existingAngle = 0;

      if (pageItem.type === "blank") {
        targetPage = outputPdf.addPage([
          pageItem.baseWidth || 595.28,
          pageItem.baseHeight || 841.89,
        ]);
      } else {
        const copiedPage = copiedPagesByListIdx[listIdx];
        if (!copiedPage) continue;
        existingAngle = ((copiedPage.getRotation().angle || 0) % 360 + 360) % 360;
        targetPage = outputPdf.addPage(copiedPage);
      }

      // Kullanıcının çizdiği metin/şekil/çizim/karalama/resim/filigran/vurgulama varsa
      // Multiply (vurgulama) ve Normal katmanlarını doğru harmanlama moduyla göm
      if (renderOverlayPngForPage) {
        const { width: rawW, height: rawH } = targetPage.getSize();
        const isPreRotatedSideways = existingAngle === 90 || existingAngle === 270;
        const visualW = isPreRotatedSideways ? rawH : rawW;
        const visualH = isPreRotatedSideways ? rawW : rawH;

        const overlayResult = await renderOverlayPngForPage(pageItem.id, visualW, visualH);
        const drawFullPageOverlay = (embeddedOverlay, blendMode) => {
          const opts = {
            x: 0,
            y: 0,
            width: rawW,
            height: rawH,
          };
          if (existingAngle === 90) {
            opts.x = 0;
            opts.y = rawH;
            opts.width = visualW;
            opts.height = visualH;
            opts.rotate = degrees(-90);
          } else if (existingAngle === 180) {
            opts.x = rawW;
            opts.y = rawH;
            opts.width = visualW;
            opts.height = visualH;
            opts.rotate = degrees(180);
          } else if (existingAngle === 270) {
            opts.x = rawW;
            opts.y = 0;
            opts.width = visualW;
            opts.height = visualH;
            opts.rotate = degrees(90);
          }
          if (blendMode) opts.blendMode = blendMode;
          targetPage.drawImage(embeddedOverlay, opts);
        };

        if (overlayResult instanceof Uint8Array) {
          const embeddedOverlay = await outputPdf.embedPng(overlayResult);
          drawFullPageOverlay(embeddedOverlay, null);
        } else if (overlayResult) {
          if (overlayResult.multiplyBytes) {
            const mulOverlay = await outputPdf.embedPng(overlayResult.multiplyBytes);
            drawFullPageOverlay(mulOverlay, BlendMode ? BlendMode.Multiply : null);
          }
          if (overlayResult.normalBytes) {
            const normOverlay = await outputPdf.embedPng(overlayResult.normalBytes);
            drawFullPageOverlay(normOverlay, null);
          }
        }
      }

      const finalAngle = (existingAngle + (pageItem.rotation || 0)) % 360;
      if (finalAngle !== existingAngle || pageItem.rotation) {
        targetPage.setRotation(degrees(finalAngle));
      }
    }

    return await outputPdf.save();
  }

  /**
   * Kullanıcının uygulamayı anında deneyebilmesi için tarayıcıda 4 sayfalık
   * gerçek vektörel metinli (zoom testinde pikselleşmeyen) örnek bir PDF üretir.
   */
  async function createSamplePdfBytes() {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const samplePages = [
      {
        badge: "SAYFA 01 / KAPAK",
        title: "TinyPDF Demo Belgesi",
        subtitle: "Hizli, Guvenli ve Modern PDF Duzenleyici",
        accent: rgb(0.9, 0.2, 0.18),
        bullets: [
          "100% Tarayici Ici (Zero-Cloud) PDF & Resim isleme",
          "SortableJS ile Ghost siluet efektli surukle-birak siralama",
          "CTRL + Mouse Scroll ile piksellesmeyen dinamik yakinlastirma",
          "Tek tikla dondurme, cogaltma, silme ve bos sayfa ekleme",
        ],
        note: "Ipucu: Sag panelde CTRL + Scroll yaparak yazilarin ne kadar keskin kaldigini test edin!",
      },
      {
        badge: "SAYFA 02 / OZELLIKLER",
        title: "Dondurme & Cogaltma Testi",
        subtitle: "Sayfalari 90 derece acilarla animasyonlu dondurun",
        accent: rgb(0.15, 0.39, 0.92),
        bullets: [
          "Ust aractan veya kart uzerinden 'Dondur' butonuna tiklayin",
          "Bu sayfayi tek tikla cogaltip kopyasini farkli bir siraya tasiyin",
          "Klavye kisayollari: R (Dondur), Delete (Sil), Ctrl+Z (Geri Al)",
          "Normal ve Izgara (Grid) gorunumleri arasinda gecis yapin",
        ],
        note: "Not: Tum degisiklikler indirme aninda PDF-lib ile gercek PDF'e uygulanir.",
      },
      {
        badge: "SAYFA 03 / BIRLESTIRME",
        title: "Coklu Format & Birlestirme",
        subtitle: "PDF, PNG, JPG, Word, Excel ve PowerPoint destegi",
        accent: rgb(0.09, 0.64, 0.29),
        bullets: [
          "Bilgisayarinizdan baska bir PDF veya resim surukleyip birakin",
          "Araya temiz bir bos A4 sayfa ekleyin",
          "Izgara modunda birden fazla sayfa secip sadece secilileri ayirin",
          "Sayfa sirasini tek tikla ters cevirebilirsiniz",
        ],
        note: "Office belgeleri yerel FastAPI + LibreOffice Headless ile aninda PDF'e cevrilir.",
      },
      {
        badge: "SAYFA 04 / SONUC",
        title: "Indirmeye Hazir Cikti",
        subtitle: "Buyuk isler basaran kucuk arac.",
        accent: rgb(0.58, 0.2, 0.92),
        bullets: [
          "Ust bardan cikti dosya adini istediginiz gibi degistirin",
          "Sag ustteki 'PDF Indir' butonuna basarak yeni PDF'inizi alin",
          "Hicbir dosya buluta yuklenmez — verileriniz sizde kalir",
          "Aydinlik ve Karanlik tema arasinda tek tikla gecis yapin",
        ],
        note: "TinyPDF v1.0 — Vanilla JS + PDF.js + PDF-lib + SortableJS + FastAPI",
      },
    ];

    samplePages.forEach((info, index) => {
      const page = pdfDoc.addPage([595.28, 841.89]);
      const { width, height } = page.getSize();

      // Üst renkli şerit
      page.drawRectangle({
        x: 0,
        y: height - 18,
        width,
        height: 18,
        color: info.accent,
      });

      // Sayfa rozeti
      page.drawRectangle({
        x: 56,
        y: height - 96,
        width: 170,
        height: 26,
        color: rgb(0.95, 0.96, 0.98),
      });
      page.drawText(info.badge, {
        x: 68,
        y: height - 87,
        size: 10,
        font: fontBold,
        color: info.accent,
      });

      // Ana başlık ve alt başlık
      page.drawText(info.title, {
        x: 56,
        y: height - 155,
        size: 28,
        font: fontBold,
        color: rgb(0.08, 0.11, 0.18),
      });

      page.drawText(info.subtitle, {
        x: 56,
        y: height - 186,
        size: 14,
        font: fontRegular,
        color: rgb(0.35, 0.42, 0.52),
      });

      // Ayırıcı çizgi
      page.drawLine({
        start: { x: 56, y: height - 212 },
        end: { x: width - 56, y: height - 212 },
        thickness: 1.5,
        color: rgb(0.88, 0.9, 0.94),
      });

      // Maddeler kutusu
      page.drawRectangle({
        x: 56,
        y: height - 470,
        width: width - 112,
        height: 225,
        color: rgb(0.98, 0.985, 0.995),
        borderColor: rgb(0.88, 0.91, 0.95),
        borderWidth: 1,
      });

      info.bullets.forEach((line, idx) => {
        const yPos = height - 285 - idx * 46;
        page.drawCircle({
          x: 82,
          y: yPos + 4,
          size: 4.5,
          color: info.accent,
        });
        page.drawText(line, {
          x: 98,
          y: yPos,
          size: 12.5,
          font: fontRegular,
          color: rgb(0.15, 0.2, 0.28),
        });
      });

      // Büyük dekoratif sayfa numarası filigranı
      page.drawText(`0${index + 1}`, {
        x: width - 175,
        y: 115,
        size: 110,
        font: fontBold,
        color: rgb(0.93, 0.95, 0.97),
      });

      // Alt bilgi not kutusu
      page.drawRectangle({
        x: 56,
        y: 66,
        width: width - 112,
        height: 44,
        color: rgb(0.96, 0.97, 0.99),
      });
      page.drawText(info.note, {
        x: 70,
        y: 84,
        size: 10,
        font: fontRegular,
        color: rgb(0.3, 0.36, 0.45),
      });
    });

    return await pdfDoc.save();
  }

  /**
   * Yerel sunucu kapalıyken tarayıcı içinde temel yapısal sıkıştırma (Object Streams).
   * Daha küçük çıktı vermezse orijinal baytları korur.
   */
  async function compressPdfInBrowser(pdfBytes) {
    try {
      const pdfDoc = await window.PDFLib.PDFDocument.load(pdfBytes, {
        ignoreEncryption: true,
      });
      const outBytes = await pdfDoc.save({
        useObjectStreams: true,
        addDefaultPage: false,
      });
      return outBytes.length < pdfBytes.length ? outBytes : pdfBytes;
    } catch (_) {
      return pdfBytes;
    }
  }

  return {
    classifyFile,
    canConvertOfficeInBrowser,
    convertOfficeInBrowser,
    convertImageToPdfBytes,
    loadPdfJsDocument,
    renderThumbnail,
    renderHighResPreview,
    extractPageText,
    getPageBaseDimensions,
    buildFinalPdf,
    compressPdfInBrowser,
    createSamplePdfBytes,
  };
})();
