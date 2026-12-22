/**
 * TinyPDF LITE — Çoklu Dil Desteği (TR / EN)
 * ------------------------------------------
 * İlk açılışta tarayıcı diline bakar: Türkçe (tr*) ise Türkçe,
 * değilse varsayılan olarak İngilizce açılır.
 * Kullanıcının manuel dil seçimi localStorage'da tutulur ki sayfa
 * yenilendiğinde tercih kaybolmasın.
 */

const I18n = (() => {
  const STRINGS = {
    tr: {
      pageTitle: "TinyPDF Lite — Hızlı, Güvenli ve Modern PDF Düzenleyici",
      brandTitle: "TinyPDF LITE Ana Ekran",
      filenameTitle: "Çıktı dosya adını düzenleyin",
      modeNormal: "Belge",
      modeNormalTitle: "Belge Düzenleme Modu",
      modeGrid: "Izgara",
      modeGridTitle: "Sayfaları Düzenle (Izgara Modu)",
      betweenAddDoc: "Belge Ekle",
      betweenAddBlank: "Boş Sayfa Ekle",
      betweenAddBtnTitle: "Buraya belge veya boş sayfa ekle",
      undoTitle: "Geri Al (Ctrl+Z)",
      redoTitle: "İleri Al (Ctrl+Y)",
      clearAll: "Çalışma Alanını Temizle",
      themeTitle: "Temayı Değiştir (Aydınlık / Karanlık)",
      langTitle: "Dili Değiştir (Türkçe / English)",
      downloadBtn: "İndir",
      downloadMenuTitle: "İndirme ve Yazdırma Seçenekleri",
      compressAndDownload: "Sıkıştır ve İndir",
      printPdf: "Yazdır",

      // Açılış Ekranı
      zeroCloudPill: "%100 Zero-Cloud • Yerel Web Sürümü",
      apiChecking: "Kontrol ediliyor...",
      apiReadyLo: "Tüm Formatlar Hazır · LibreOffice + Python",
      apiReadyPy: "Tüm Formatlar Hazır · Çok Platformlu Motor",
      apiBrowserOnly: "Tarayıcı Modu · PDF · DOCX · XLSX · PPTX Hazır",
      footerApiReady: "Office hazır",
      footerApiBrowser: "Tarayıcı modu",
      heroTitlePrefix: "Büyük işler başaran",
      heroSubtitle:
        "PDF, resim, Word, Excel ve PowerPoint belgelerinizi düzenleyin; metin, çizim, şekil, karalama, resim ve filigran ekleyin.",
      dropzoneHeading: "Dosyalarınızı buraya sürükleyip bırakın",
      dropzoneSub: "veya bilgisayarınızdan bir ya da birden fazla belge seçin",
      browseFiles: "Dosya Seç",
      demoPrompt: "Hemen denemek ister misiniz?",
      demoBtn: "Örnek 4 sayfalık PDF oluştur →",

      // Düzenleme Araçları
      toolText: "Metin",
      toolTextTitle: "Metin Ekle",
      toolDraw: "Çiz",
      toolDrawTitle: "Çiz (Kalem / Fosforlu / Silgi)",
      drawPencil: "Kalem",
      drawHighlighter: "Fosforlu Kalem",
      drawEraser: "Silgi",
      toolMarkup: "Vurgula",
      toolMarkupTitle: "Metin İşaretle (Vurgula / Altını Çiz / Üstünü Çiz / Dalgalı)",
      markupHighlight: "Vurgula",
      markupUnderline: "Altını Çiz",
      markupStrikethrough: "Üstünü Çiz",
      markupSquiggle: "Dalgalı Çizgi",
      toolShape: "Şekil",
      toolShapeTitle: "Şekil ve Baloncuk Ekle",
      shapeRect: "Dikdörtgen",
      shapeCircle: "Daire / Elips",
      shapeBubble: "Konuşma Balonu",
      shapeCheck: "Onay İşareti (✓)",
      shapeCross: "Çarpı (✕)",
      shapeLine: "Çizgi",
      shapeArrow: "Ok",
      toolRedact: "Karala",
      toolRedactTitle: "Hassas Bilgi Kapat (Redact)",
      toolImage: "Resim",
      toolImageTitle: "Sayfaya Resim Ekle",
      toolWatermark: "Filigran",
      toolWatermarkTitle: "Filigran (Watermark)",
      searchBtn: "Ara",
      searchBtnTitle: "Belge İçinde Ara (Ctrl+F)",
      searchPlaceholder: "Belgede ara...",
      searchPrev: "Önceki eşleşme",
      searchNext: "Sonraki eşleşme",
      close: "Kapat",

      // Yüzen Çubuklar & Küçük Resim Paneli
      thumbnailsTooltip: "Küçük Resimler (Ctrl+1)",
      fitBtn: "Sığdır",
      fitBtnTitle: "Ekrana Sığdır",
      prevPage: "Önceki Sayfa",
      nextPage: "Sonraki Sayfa",
      zoomOut: "Uzaklaştır (-)",
      zoomIn: "Yakınlaştır (+)",
      zoomReset: "%100 Sıfırla",
      doneBtn: "✓ Bitti",
      hintText: "Metin eklemek için sayfada bir yere tıklayın",
      hintPencil: "Kalem: Sayfada sürükleyerek çizin",
      hintHighlighter: "Fosforlu Kalem: Vurgulamak için sürükleyin",
      hintEraser: "Silgi: Silmek istediğiniz çizime tıklayın",
      hintMarkup: "İşaretlemek istediğiniz metni seçin (veya sürükleyin)",
      hintRedact: "Karala: Gizlemek istediğiniz alanın üzerine sürükleyin",
      hintShape: "Şekil: Sayfada sürükleyerek çizin (veya tıklayın)",
      sourcePrefix: "Kaynak:",
      blankPageSource: "Eklenen Boş Sayfa",
      originalPageLabel: "Orijinal Sayfa",
      blankCardLabel: "Boş Sayfa",
      blankPlaceholderTitle: "Boş Sayfa",
      blankPlaceholderSub: "PDF çıktısında temiz beyaz sayfa olarak yer alır",

      // Kart Aksiyonları & Izgara
      actionDuplicate: "Çoğalt",
      actionRotate: "90° Döndür",
      actionDelete: "Sil",
      actionInspect: "Belge Modunda İncele",
      pagesUnit: "sayfa",
      selectAll: "Tümünü Seç",
      deselectAll: "Seçimi Kaldır",
      rotateLeft: "Sola",
      rotateRight: "Sağa",
      rotateAllLeftTitle: "Tüm sayfaları sola 90° döndür",
      rotateAllRightTitle: "Tüm sayfaları sağa 90° döndür",
      selectedUnit: "seçili",
      batchRotate: "Döndür",
      batchExport: "Seçilileri İndir",
      batchDelete: "Sil",
      clearSelection: "Seçimi Temizle",

      // Özellik Çubuğu (Seçili Nesne)
      propFont: "Yazı Tipi",
      propFontSize: "Yazı Boyutu",
      propTextColor: "Yazı Rengi",
      propBgColor: "Arka Plan Dolgusu (Sağ tıkla şeffaf yap)",
      propOpacity: "Opaklık (%)",
      propBold: "Kalın (Bold)",
      propAlign: "Hizalama",
      propStrokeColor: "Çizgi / Kenar Rengi",
      propStrokeWidth: "Kalınlık",
      propFillColor: "İç Dolgu (Sağ tıkla şeffaf yap)",
      propEditInside: "İçine Yaz",
      propRedactColor: "Karalama Rengi",
      propRedactHint: "Üzerine gelince alttaki metni gösterir",
      propReplaceImg: "Değiştir",
      propMarkupStyle: "İşaretleme Stili",
      defaultTextInsert: "Insert text here",
      defaultBubbleText: "Not yazın...",

      // Filigran Modalı
      wmTitle: "Filigran (Watermark) Ayarları",
      wmTabText: "Metin Filigranı",
      wmTabImage: "Resim / Logo",
      wmTextLabel: "Filigran Metni",
      wmTextPlaceholder: "Örn: TASLAK, GİZLİ, KOPYA...",
      wmFontSize: "Yazı Boyutu",
      wmColor: "Renk",
      wmBold: "Kalın",
      wmChooseImg: "Filigran Resmi / Logo Seç (PNG, JPG)",
      wmLogoWidth: "Logo Genişliği",
      wmLayout: "Yerleşim Türü",
      wmLayoutCenter: "Merkez (Tekli)",
      wmLayoutTiled: "Tekrarlı Döşeme (Mozaik)",
      wmLayoutTL: "Üst Sol",
      wmLayoutTR: "Üst Sağ",
      wmLayoutBL: "Alt Sol",
      wmLayoutBR: "Alt Sağ",
      wmScope: "Kapsam",
      wmScopeAll: "Tüm Sayfalar",
      wmScopeCurrent: "Sadece Aktif Sayfa",
      wmAngle: "Açı",
      wmOpacity: "Opaklık",
      wmRemove: "Filigranı Kaldır",
      wmApply: "Filigranı Uygula",

      // Global Drop & Yükleme & Bildirimler
      globalDropTitle: "Yeni sayfaları eklemek için bırakın",
      globalDropSub: "PDF, Resim, Word, Excel veya PowerPoint dosyaları anında eklenecek",
      loadingFiles: "Dosyalar işleniyor...",
      loadingPleaseWait: "Lütfen bekleyin",
      loadingPdf: "PDF yükleniyor...",
      loadingImg: "Resim PDF'e dönüştürülüyor...",
      loadingOffice: "Belge PDF'e dönüştürülüyor...",
      loadingOfficeBrowser: "Belge tarayıcıda PDF'e çevriliyor...",
      loadingSample: "Örnek PDF oluşturuluyor...",
      loadingSampleSub: "4 sayfalık demo belge hazırlanıyor",
      loadingExport: "PDF oluşturuluyor...",
      loadingExportSub: "{n} sayfa ve tüm düzenlemeler işleniyor",
      loadingCompress: "PDF sıkıştırılıyor...",
      loadingCompressSub: "Görüntü kalitesi korunarak boyut azaltılıyor",
      loadingPrint: "Yazdırma hazırlanıyor...",
      loadingPrintSub: "{n} sayfa ve tüm düzenlemeler derleniyor",

      toastDark: "Karanlık mod aktif",
      toastLight: "Aydınlık mod aktif",
      toastLang: "Dil: Türkçe",
      toastUndo: "Son işlem geri alındı",
      toastRedo: "İşlem ileri alındı",
      toastMoved: "Sayfa {from} → {to}. sıraya taşındı",
      toastAddedPages: "{n} sayfa eklendi",
      toastSampleReady: "Örnek 4 sayfalık PDF hazır!",
      toastDuplicated: "Sayfa {n} çoğaltıldı",
      toastBlankAdded: "Boş sayfa eklendi",
      toastDeleted: "Sayfa silindi (Ctrl+Z ile geri al)",
      toastCleared: "Çalışma alanı temizlendi",
      toastRotatedAllLeft: "Tüm sayfalar sola 90° döndürüldü",
      toastRotatedAllRight: "Tüm sayfalar sağa 90° döndürüldü",
      toastBatchRotated: "{n} sayfa 90° döndürüldü",
      toastBatchDeleted: "{n} sayfa silindi",
      toastImgAdded: "Resim sayfaya eklendi — taşıyıp boyutlandırabilirsiniz",
      toastImgUpdated: "Resim güncellendi",
      toastWmApplied: "Filigran uygulandı!",
      toastWmRemoved: "Filigran kaldırıldı",
      toastWmNeedText: "Lütfen bir filigran metni girin.",
      toastWmNeedImg: "Lütfen bir filigran resmi seçin.",
      toastDownloaded: "{name} indirildi!",
      toastCompressedDownloaded: "{name} indirildi! ({orig} → {comp}, %{pct} küçüldü)",
      toastCompressedAlreadyOptimal: "{name} indirildi ({comp} · zaten optimize)",
      toastPrintErr: "Yazdırma penceresi açılamadı.",
      toastUnsupported: "Desteklenmeyen format atlandı: {name}",
      toastNoPages: "İndirilecek sayfa bulunamadı.",
      toastExportErr: "PDF oluşturulurken bir hata oluştu.",
      confirmClear: "Çalışma alanındaki tüm sayfalar temizlensin mi?",
    },

    en: {
      pageTitle: "TinyPDF Lite — Fast, Private & Modern PDF Editor",
      brandTitle: "TinyPDF LITE Home",
      filenameTitle: "Edit output filename",
      modeNormal: "Document",
      modeNormalTitle: "Document Edit Mode",
      modeGrid: "Grid",
      modeGridTitle: "Organize Pages (Grid Mode)",
      betweenAddDoc: "Add documents",
      betweenAddBlank: "Add blank page",
      betweenAddBtnTitle: "Insert document or blank page here",
      undoTitle: "Undo (Ctrl+Z)",
      redoTitle: "Redo (Ctrl+Y)",
      clearAll: "Clear Workspace",
      themeTitle: "Toggle Theme (Light / Dark)",
      langTitle: "Switch Language (English / Türkçe)",
      downloadBtn: "Download",
      downloadMenuTitle: "Download & Print Options",
      compressAndDownload: "Compress and Download",
      printPdf: "Print",

      // Landing
      zeroCloudPill: "100% Zero-Cloud • Local Web Edition",
      apiChecking: "Checking...",
      apiReadyLo: "All Formats Ready · LibreOffice + Python",
      apiReadyPy: "All Formats Ready · Cross-Platform Engine",
      apiBrowserOnly: "Browser Mode · PDF · DOCX · XLSX · PPTX Ready",
      footerApiReady: "Office ready",
      footerApiBrowser: "Browser mode",
      heroTitlePrefix: "Small tool, big work —",
      heroSubtitle:
        "Edit, merge, organize PDFs, images, Word, Excel, and PowerPoint files locally; add text, drawings, shapes, redactions, images, and watermarks.",
      dropzoneHeading: "Drag and drop your files here",
      dropzoneSub: "or pick one or multiple documents from your device",
      browseFiles: "Choose Files",
      demoPrompt: "Want to try it right away?",
      demoBtn: "Create a 4-page sample PDF →",

      // Edit Tools
      toolText: "Text",
      toolTextTitle: "Add Text",
      toolDraw: "Draw",
      toolDrawTitle: "Draw (Pencil / Highlighter / Eraser)",
      drawPencil: "Pencil",
      drawHighlighter: "Highlighter",
      drawEraser: "Eraser",
      toolMarkup: "Highlight",
      toolMarkupTitle: "Text Markup (Highlight / Underline / Strikethrough / Squiggle)",
      markupHighlight: "Highlight",
      markupUnderline: "Underline",
      markupStrikethrough: "Strikethrough",
      markupSquiggle: "Squiggle",
      toolShape: "Shape",
      toolShapeTitle: "Add Shapes & Speech Bubbles",
      shapeRect: "Rectangle",
      shapeCircle: "Circle / Ellipse",
      shapeBubble: "Speech Bubble",
      shapeCheck: "Checkmark (✓)",
      shapeCross: "Cross (✕)",
      shapeLine: "Line",
      shapeArrow: "Arrow",
      toolRedact: "Redact",
      toolRedactTitle: "Blackout Sensitive Area (Redact)",
      toolImage: "Image",
      toolImageTitle: "Add Image to Page",
      toolWatermark: "Watermark",
      toolWatermarkTitle: "Add / Edit Watermark",
      searchBtn: "Search",
      searchBtnTitle: "Search in Document (Ctrl+F)",
      searchPlaceholder: "Search in document...",
      searchPrev: "Previous match",
      searchNext: "Next match",
      close: "Close",

      // Floating Bars & Thumbnails
      thumbnailsTooltip: "Thumbnails (Ctrl+1)",
      fitBtn: "Fit",
      fitBtnTitle: "Fit to Screen",
      prevPage: "Previous Page",
      nextPage: "Next Page",
      zoomOut: "Zoom Out (-)",
      zoomIn: "Zoom In (+)",
      zoomReset: "Reset 100%",
      doneBtn: "✓ Done",
      hintText: "Click anywhere on a page to insert text",
      hintPencil: "Pencil: Drag on a page to draw",
      hintHighlighter: "Highlighter: Drag to highlight",
      hintEraser: "Eraser: Click a drawing to remove it",
      hintMarkup: "Select text on the page to mark up (or drag)",
      hintRedact: "Redact: Drag over the area you want to hide",
      hintShape: "Shape: Drag on a page to draw (or click)",
      sourcePrefix: "Source:",
      blankPageSource: "Inserted Blank Page",
      originalPageLabel: "Original Page",
      blankCardLabel: "Blank Page",
      blankPlaceholderTitle: "Blank Page",
      blankPlaceholderSub: "Appears as a clean white page in the exported PDF",

      // Card Actions & Grid
      actionDuplicate: "Duplicate",
      actionRotate: "Rotate 90°",
      actionDelete: "Delete",
      actionInspect: "Inspect in Document Mode",
      pagesUnit: "pages",
      selectAll: "Select All",
      deselectAll: "Clear Selection",
      rotateLeft: "Left",
      rotateRight: "Right",
      rotateAllLeftTitle: "Rotate all pages 90° left",
      rotateAllRightTitle: "Rotate all pages 90° right",
      selectedUnit: "selected",
      batchRotate: "Rotate",
      batchExport: "Export Selected",
      batchDelete: "Delete",
      clearSelection: "Clear Selection",

      // Property Bar
      propFont: "Font Family",
      propFontSize: "Font Size",
      propTextColor: "Text Color",
      propBgColor: "Background Fill (Right-click for transparent)",
      propOpacity: "Opacity (%)",
      propBold: "Bold",
      propAlign: "Text Align",
      propStrokeColor: "Stroke Color",
      propStrokeWidth: "Thickness",
      propFillColor: "Fill Color (Right-click for transparent)",
      propEditInside: "Edit Text",
      propRedactColor: "Redaction Color",
      propRedactHint: "Hover to peek underneath",
      propReplaceImg: "Replace",
      propMarkupStyle: "Markup Style",
      defaultTextInsert: "Insert text here",
      defaultBubbleText: "Add note...",

      // Watermark Modal
      wmTitle: "Watermark Settings",
      wmTabText: "Text Watermark",
      wmTabImage: "Image / Logo",
      wmTextLabel: "Watermark Text",
      wmTextPlaceholder: "e.g. DRAFT, CONFIDENTIAL, COPY...",
      wmFontSize: "Font Size",
      wmColor: "Color",
      wmBold: "Bold",
      wmChooseImg: "Choose Watermark Image / Logo (PNG, JPG)",
      wmLogoWidth: "Logo Width",
      wmLayout: "Layout",
      wmLayoutCenter: "Center (Single)",
      wmLayoutTiled: "Tiled Mosaic",
      wmLayoutTL: "Top Left",
      wmLayoutTR: "Top Right",
      wmLayoutBL: "Bottom Left",
      wmLayoutBR: "Bottom Right",
      wmScope: "Scope",
      wmScopeAll: "All Pages",
      wmScopeCurrent: "Active Page Only",
      wmAngle: "Angle",
      wmOpacity: "Opacity",
      wmRemove: "Remove Watermark",
      wmApply: "Apply Watermark",

      // Global Drop / Loading / Toasts
      globalDropTitle: "Drop to add new pages",
      globalDropSub: "PDF, Images, Word, Excel, or PowerPoint files will be appended",
      loadingFiles: "Processing files...",
      loadingPleaseWait: "Please wait",
      loadingPdf: "Loading PDF...",
      loadingImg: "Converting image to PDF...",
      loadingOffice: "Converting document to PDF...",
      loadingOfficeBrowser: "Converting document in browser...",
      loadingSample: "Creating sample PDF...",
      loadingSampleSub: "Building 4-page demo document",
      loadingExport: "Building PDF...",
      loadingExportSub: "Compiling {n} page(s) with all edits",
      loadingCompress: "Compressing PDF...",
      loadingCompressSub: "Reducing file size while preserving quality",
      loadingPrint: "Preparing print...",
      loadingPrintSub: "Compiling {n} page(s) with all edits",

      toastDark: "Dark mode enabled",
      toastLight: "Light mode enabled",
      toastLang: "Language: English",
      toastUndo: "Last action undone",
      toastRedo: "Action redone",
      toastMoved: "Moved page {from} → {to}",
      toastAddedPages: "Added {n} page(s)",
      toastSampleReady: "4-page sample PDF is ready!",
      toastDuplicated: "Page {n} duplicated",
      toastBlankAdded: "Blank page added",
      toastDeleted: "Page deleted (Ctrl+Z to undo)",
      toastCleared: "Workspace cleared",
      toastRotatedAllLeft: "Rotated all pages 90° left",
      toastRotatedAllRight: "Rotated all pages 90° right",
      toastBatchRotated: "Rotated {n} page(s) 90°",
      toastBatchDeleted: "Deleted {n} page(s)",
      toastImgAdded: "Image added — drag to move or resize",
      toastImgUpdated: "Image replaced",
      toastWmApplied: "Watermark applied!",
      toastWmRemoved: "Watermark removed",
      toastWmNeedText: "Please enter watermark text.",
      toastWmNeedImg: "Please choose a watermark image.",
      toastDownloaded: "Downloaded {name}!",
      toastCompressedDownloaded: "Downloaded {name}! ({orig} → {comp}, {pct}% smaller)",
      toastCompressedAlreadyOptimal: "Downloaded {name} ({comp} · already optimized)",
      toastPrintErr: "Could not open print dialog.",
      toastUnsupported: "Skipped unsupported format: {name}",
      toastNoPages: "No pages to export.",
      toastExportErr: "Failed to build PDF.",
      confirmClear: "Clear all pages from the workspace?",
    },
  };

  function detectInitialLang() {
    const saved = localStorage.getItem("tinypdf-lang");
    if (saved === "tr" || saved === "en") return saved;
    const navLang = (navigator.language || navigator.userLanguage || "en").toLowerCase();
    return navLang.startsWith("tr") ? "tr" : "en";
  }

  let currentLang = detectInitialLang();

  function getLang() {
    return currentLang;
  }

  function setLang(lang) {
    currentLang = lang === "tr" ? "tr" : "en";
    localStorage.setItem("tinypdf-lang", currentLang);
    document.documentElement.lang = currentLang;
    applyToDom();
    return currentLang;
  }

  function toggleLang() {
    return setLang(currentLang === "tr" ? "en" : "tr");
  }

  function t(key, vars = null) {
    const dict = STRINGS[currentLang] || STRINGS.en;
    let val = dict[key] !== undefined ? dict[key] : STRINGS.en[key] || key;
    if (vars) {
      Object.entries(vars).forEach(([k, v]) => {
        val = val.replaceAll(`{${k}}`, String(v));
      });
    }
    return val;
  }

  // Sayfadaki data-i18n* özniteliklerine sahip tüm öğeleri seçili dile göre günceller.
  function applyToDom() {
    document.documentElement.lang = currentLang;
    document.title = t("pageTitle");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-html]").forEach((el) => {
      el.innerHTML = t(el.dataset.i18nHtml);
    });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
  }

  return {
    getLang,
    setLang,
    toggleLang,
    t,
    applyToDom,
  };
})();
