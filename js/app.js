/**
 * TinyPDF LITE v1.1 — Ana Uygulama Kontrolcüsü (app.js)
 * -----------------------------------------------------
 * - Belge Modu: Eşit ölçekli sol küçük resim paneli (canlı düzenleme önizlemeli) ve sayfa arası "+"
 * - Izgara (Grid) Modu: Tüm sayfaları sola/sağa döndürme, altta yüzen seçim çubuğu ve canlı düzenleme katmanı
 * - Bölünmüş İndir menüsü: İndir, Sıkıştır ve İndir (PyMuPDF + tarayıcı yedeği) ve Yazdır
 * - 7 Düzenleme Aracı, PDF.js TextLayer metin seçimi, Ctrl+F arama, Ctrl+Z/Y geçmiş ve TR/EN dil desteği
 */

document.addEventListener("DOMContentLoaded", () => {
  // Uygulama durumu
  const state = {
    sourceDocs: {},
    thumbnailCache: {},
    pageSizeCache: {},
    pageTextCache: {},
    pages: [],
    activePageId: null,
    viewMode: "normal", // 'normal' | 'grid'
    zoom: 1.0,
    sidebarOpen: true,
    apiStatus: { online: false, libreofficeAvailable: false },
    search: { open: false, query: "", matches: [], currentIndex: -1 },
    undoStack: [],
    redoStack: [],
    nextDocCounter: 1,
    nextPageCounter: 1,
    insertAfterPageId: null,
    betweenTargetPageId: null,
    wmDraftImageDataUrl: null,
  };

  let previewObserver = null;
  let thumbObserver = null;
  let zoomDebounceTimer = null;
  let scrollSyncRaf = null;
  let programmaticScrollLockUntil = 0;
  let globalDragDepth = 0;
  let searchRunCounter = 0;

  // Uzun kenar sabit ölçekleri (dikey ve 90° yatay kağıtların boyut eşitliği için)
  const SIDEBAR_LONG_EDGE = 140;
  const GRID_LONG_EDGE = 212;
  // Belge görünümünde tüm sayfalar 100% zoom'da A4 uzun kenarına (841.89 pt)
  // oranlanır; böylece yüksek-DPI taranmış sayfalar, A4/Letter ve 16:9 slaytlar uyumlu görünür.
  const PREVIEW_REF_LONG_EDGE = 841.89;
  const tr = (key, vars = null) => (typeof I18n !== "undefined" ? I18n.t(key, vars) : key);

  // DOM referansları
  const $ = (id) => document.getElementById(id);
  const els = {
    fileInput: $("fileInput"),
    overlayImageInput: $("overlayImageInput"),
    watermarkImageInput: $("watermarkImageInput"),
    logoResetBtn: $("logoResetBtn"),
    filenameBox: $("filenameBox"),
    outputFilenameInput: $("outputFilenameInput"),
    normalModeBtn: $("normalModeBtn"),
    gridModeBtn: $("gridModeBtn"),

    undoBtn: $("undoBtn"),
    redoBtn: $("redoBtn"),
    subbarRightSep: $("subbarRightSep"),
    langToggleBtn: $("langToggleBtn"),
    themeToggleBtn: $("themeToggleBtn"),
    downloadSplitGroup: $("downloadSplitGroup"),
    downloadPdfBtn: $("downloadPdfBtn"),
    downloadMenuBtn: $("downloadMenuBtn"),
    downloadMenuPanel: $("downloadMenuPanel"),
    menuDownloadBtn: $("menuDownloadBtn"),
    menuCompressDownloadBtn: $("menuCompressDownloadBtn"),
    menuPrintBtn: $("menuPrintBtn"),

    // Açılış Ekranı
    landingView: $("landingView"),
    landingApiPill: $("landingApiPill"),
    landingApiText: $("landingApiText"),
    dropzone: $("dropzone"),
    browseFilesBtn: $("browseFilesBtn"),
    createSamplePdfBtn: $("createSamplePdfBtn"),

    // Ortak Subbar & Belge Modu Araçları
    workspaceView: $("workspaceView"),
    normalEditToolsBar: $("normalEditToolsBar"),
    gridSubbarControls: $("gridSubbarControls"),
    normalLayout: $("normalLayout"),
    sidebarShell: $("sidebarShell"),
    sidebarEdgeToggle: $("sidebarEdgeToggle"),
    sidebarEdgeTooltip: $("sidebarEdgeTooltip"),
    toolAddTextBtn: $("toolAddTextBtn"),
    toolDrawBtn: $("toolDrawBtn"),
    toolDrawLabel: $("toolDrawLabel"),
    drawMenuPanel: $("drawMenuPanel"),
    toolMarkupBtn: $("toolMarkupBtn"),
    toolMarkupLabel: $("toolMarkupLabel"),
    markupMenuPanel: $("markupMenuPanel"),
    toolShapeBtn: $("toolShapeBtn"),
    toolShapeLabel: $("toolShapeLabel"),
    shapeMenuPanel: $("shapeMenuPanel"),
    toolRedactBtn: $("toolRedactBtn"),
    toolImageBtn: $("toolImageBtn"),
    toolWatermarkBtn: $("toolWatermarkBtn"),
    wmActiveDot: $("wmActiveDot"),

    // Yüzen Araç & Özellik Çubukları
    activeDrawBar: $("activeDrawBar"),
    drawColorInput: $("drawColorInput"),
    drawColorSwatch: $("drawColorSwatch"),
    drawSizeInput: $("drawSizeInput"),
    drawOpacityInput: $("drawOpacityInput"),
    activeDrawHint: $("activeDrawHint"),
    exitToolModeBtn: $("exitToolModeBtn"),
    selectedPropBar: $("selectedPropBar"),

    // Arama & Gezinme & Zoom
    searchToggleBtn: $("searchToggleBtn"),
    searchBar: $("searchBar"),
    searchInput: $("searchInput"),
    searchCount: $("searchCount"),
    searchPrevBtn: $("searchPrevBtn"),
    searchNextBtn: $("searchNextBtn"),
    searchCloseBtn: $("searchCloseBtn"),

    prevPageBtn: $("prevPageBtn"),
    nextPageBtn: $("nextPageBtn"),
    pageJumpInput: $("pageJumpInput"),
    pageJumpTotal: $("pageJumpTotal"),
    zoomOutBtn: $("zoomOutBtn"),
    zoomResetBtn: $("zoomResetBtn"),
    zoomInBtn: $("zoomInBtn"),
    zoomFitBtn: $("zoomFitBtn"),

    sidebar: $("sidebar"),
    thumbnailList: $("thumbnailList"),
    previewStage: $("previewStage"),
    previewPagesStack: $("previewPagesStack"),
    previewSourceLabel: $("previewSourceLabel"),

    footerApiDot: $("footerApiDot"),
    footerApiText: $("footerApiText"),

    // Izgara Modu
    gridLayout: $("gridLayout"),
    gridCountText: $("gridCountText"),
    gridSelectAllBtn: $("gridSelectAllBtn"),
    gridRotateAllLeftBtn: $("gridRotateAllLeftBtn"),
    gridRotateAllRightBtn: $("gridRotateAllRightBtn"),
    selectionBar: $("selectionBar"),
    selectionCountLabel: $("selectionCountLabel"),
    batchRotateBtn: $("batchRotateBtn"),
    batchExportBtn: $("batchExportBtn"),
    batchDeleteBtn: $("batchDeleteBtn"),
    clearSelectionBtn: $("clearSelectionBtn"),
    gridContainer: $("gridContainer"),

    // Sayfa arası "+" popover
    betweenAddPopover: $("betweenAddPopover"),
    betweenAddDocBtn: $("betweenAddDocBtn"),
    betweenAddBlankBtn: $("betweenAddBlankBtn"),

    // Filigran Paneli
    watermarkPanel: $("watermarkPanel"),
    closeWmPanelBtn: $("closeWmPanelBtn"),
    wmTextFields: $("wmTextFields"),
    wmImageFields: $("wmImageFields"),
    wmTextInput: $("wmTextInput"),
    wmFontSizeInput: $("wmFontSizeInput"),
    wmColorInput: $("wmColorInput"),
    wmBoldCheck: $("wmBoldCheck"),
    chooseWmImageBtn: $("chooseWmImageBtn"),
    wmImgPreviewBox: $("wmImgPreviewBox"),
    wmImgPreview: $("wmImgPreview"),
    wmImgScaleRange: $("wmImgScaleRange"),
    wmImgScaleVal: $("wmImgScaleVal"),
    wmLayoutSelect: $("wmLayoutSelect"),
    wmScopeSelect: $("wmScopeSelect"),
    wmAngleRange: $("wmAngleRange"),
    wmAngleVal: $("wmAngleVal"),
    wmOpacityRange: $("wmOpacityRange"),
    wmOpacityVal: $("wmOpacityVal"),
    removeWmBtn: $("removeWmBtn"),
    applyWmBtn: $("applyWmBtn"),

    // Katmanlar
    globalDropOverlay: $("globalDropOverlay"),
    loadingOverlay: $("loadingOverlay"),
    loadingTitle: $("loadingTitle"),
    loadingSubtitle: $("loadingSubtitle"),
    toastContainer: $("toastContainer"),
  };

  const ICONS = {
    rotate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path></svg>`,
    duplicate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
    eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
  };

  // Başlangıç kurulumu
  initTheme();
  initLanguage();
  initApiHealthCheck();
  initObservers();
  initSortableLists();
  initAnnotationsBridge();
  bindEvents();

  function initTheme() {
    const saved = localStorage.getItem("tinypdf-theme");
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.setAttribute("data-theme", saved || (prefersDark ? "dark" : "light"));
  }

  function toggleTheme() {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("tinypdf-theme", next);
    showToast(tr(next === "dark" ? "toastDark" : "toastLight"));
  }

  function initLanguage() {
    if (typeof I18n === "undefined") return;
    I18n.applyToDom();
    els.langToggleBtn.textContent = I18n.getLang().toUpperCase();
    els.landingApiText.textContent = tr("apiChecking");
  }

  function toggleLanguage() {
    if (typeof I18n === "undefined") return;
    const lang = I18n.toggleLang();
    els.langToggleBtn.textContent = lang.toUpperCase();
    updateApiStatusLabels();
    els.gridCountText.textContent = `${state.pages.length} ${tr("pagesUnit")}`;
    syncEditToolButtons(AnnotationsEngine.getTool(), AnnotationsEngine.getDrawOptions());
    updateViewerIndicators();
    updateSelectionBar();
    AnnotationsEngine.refreshLanguage();

    if (state.pages.length > 0) {
      if (state.viewMode === "normal") {
        renderSidebar();
        els.previewPagesStack.querySelectorAll(".blank-page-placeholder").forEach((ph) => {
          const titleSpan = ph.querySelector("span");
          const subSmall = ph.querySelector("small");
          if (titleSpan) titleSpan.textContent = tr("blankPlaceholderTitle");
          if (subSmall) subSmall.textContent = tr("blankPlaceholderSub");
        });
      } else {
        renderGrid();
      }
    }

    showToast(tr("toastLang"));
  }

  function updateApiStatusLabels() {
    const result = state.apiStatus || {};
    let statusClass = "partial";
    let landingMsg = tr("apiBrowserOnly");
    let footerMsg = tr("footerApiBrowser");

    if (result.online && result.officeReady) {
      statusClass = "online";
      landingMsg = result.libreofficeAvailable ? tr("apiReadyLo") : tr("apiReadyPy");
      footerMsg = tr("footerApiReady");
    }

    els.landingApiPill.classList.remove("checking", "online", "partial", "offline");
    els.landingApiPill.classList.add(statusClass);
    els.landingApiText.textContent = landingMsg;

    els.footerApiDot.classList.remove("online", "partial", "offline");
    els.footerApiDot.classList.add(statusClass);
    els.footerApiText.textContent = footerMsg;
  }

  async function initApiHealthCheck() {
    const result = await ApiClient.checkHealth();
    state.apiStatus = result;
    updateApiStatusLabels();
  }

  function toggleSidebar() {
    state.sidebarOpen = !state.sidebarOpen;
    els.sidebarShell.classList.toggle("collapsed", !state.sidebarOpen);
    els.sidebarEdgeToggle.setAttribute("aria-expanded", String(state.sidebarOpen));
  }

  let miniOverlayTimer = null;

  // Düzenleme ve filigran katmanlarını Izgara / Sol Panel kartına asenkron çizer.
  // Hızlı ardışık güncellemelerde eski çizimin yeniyi ezmemesi için overlayToken kontrolü yapılır.
  async function syncMiniOverlayOnSheet(sheetEl, page) {
    if (!sheetEl || !page) return;
    const token = String((Number(sheetEl.dataset.overlayToken || 0) || 0) + 1);
    sheetEl.dataset.overlayToken = token;

    const blankEl = sheetEl.querySelector(".thumb-blank");
    const hasEdits = AnnotationsEngine.hasPageVisualEdits(page.id);
    if (blankEl) blankEl.classList.toggle("has-edits", hasEdits);

    if (!hasEdits) {
      sheetEl.querySelectorAll(".mini-overlay-img").forEach((img) => img.remove());
      return;
    }

    const res = await AnnotationsEngine.renderMiniOverlayDataUrls(
      page.id,
      page.baseWidth || 595.28,
      page.baseHeight || 841.89
    );
    if (sheetEl.dataset.overlayToken !== token) return;

    const applyLayer = (kind, url) => {
      const selector = `.mini-overlay-img.${kind}`;
      let img = sheetEl.querySelector(selector);
      if (!url) {
        if (img) img.remove();
        return;
      }
      if (!img) {
        img = document.createElement("img");
        img.className = `mini-overlay-img ${kind}`;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        if (kind === "multiply") {
          const normEl = sheetEl.querySelector(".mini-overlay-img.normal");
          if (normEl) sheetEl.insertBefore(img, normEl);
          else sheetEl.appendChild(img);
        } else {
          sheetEl.appendChild(img);
        }
      }
      if (img.src !== url) img.src = url;
    };

    if (!res) {
      sheetEl.querySelectorAll(".mini-overlay-img").forEach((img) => img.remove());
      return;
    }
    applyLayer("multiply", res.multiplyUrl);
    applyLayer("normal", res.normalUrl);
  }

  function refreshVisibleMiniOverlays() {
    clearTimeout(miniOverlayTimer);
    miniOverlayTimer = setTimeout(() => {
      els.thumbnailList.querySelectorAll(".thumb-item").forEach((item) => {
        const page = getPageById(item.dataset.pageId);
        if (page) syncMiniOverlayOnSheet(item.querySelector(".thumb-paper-sheet"), page);
      });
      els.gridContainer.querySelectorAll(".grid-slot").forEach((slot) => {
        const page = getPageById(slot.dataset.pageId);
        if (page) syncMiniOverlayOnSheet(slot.querySelector(".grid-paper-sheet"), page);
      });
    }, 120);
  }

  function initAnnotationsBridge() {
    AnnotationsEngine.init(
      {
        getPageById,
        getActivePageId: () => state.activePageId,
        getPreviewStack: () => els.previewPagesStack,
        getZoom: () => state.zoom,
        onBeforeMutate: () => pushUndoSnapshot(),
        onStateChanged: () => {
          syncWatermarkDot();
          refreshVisibleMiniOverlays();
        },
        onToolChanged: (tool, opts) => syncEditToolButtons(tool, opts),
        showToast,
      },
      els.selectedPropBar
    );
  }

  function syncEditToolButtons(tool, opts) {
    els.toolAddTextBtn.classList.toggle("active", tool === "text");
    els.toolRedactBtn.classList.toggle("active", tool === "redact");
    els.toolDrawBtn.classList.toggle("active", tool.startsWith("draw-"));
    els.toolMarkupBtn.classList.toggle("active", tool.startsWith("markup-"));
    els.toolShapeBtn.classList.toggle("active", tool.startsWith("shape-"));

    const drawLabels = {
      "draw-pencil": tr("drawPencil"),
      "draw-highlighter": tr("drawHighlighter"),
      "draw-eraser": tr("drawEraser"),
    };
    els.toolDrawLabel.textContent = drawLabels[tool] || tr("toolDraw");

    const markupLabels = {
      "markup-highlight": tr("markupHighlight"),
      "markup-underline": tr("markupUnderline"),
      "markup-strikethrough": tr("markupStrikethrough"),
      "markup-squiggle": tr("markupSquiggle"),
    };
    els.toolMarkupLabel.textContent = markupLabels[tool] || tr("toolMarkup");

    // Çizim / İşaretleme / Şekil / Silgi / Karala / Metin aktifken üstte yüzen ayar çubuğunu göster
    const showDrawBar =
      tool === "draw-pencil" ||
      tool === "draw-highlighter" ||
      tool === "draw-eraser" ||
      tool.startsWith("markup-") ||
      tool.startsWith("shape-") ||
      tool === "redact" ||
      tool === "text";

    els.activeDrawBar.classList.toggle("hidden", !showDrawBar);
    if (showDrawBar) {
      els.drawColorInput.value = opts.color;
      els.drawColorSwatch.style.background = opts.color;
      els.drawSizeInput.value = String(opts.strokeWidth);
      els.drawOpacityInput.value = String(Math.round(opts.opacity * 100));

      const hints = {
        text: tr("hintText"),
        "draw-pencil": tr("hintPencil"),
        "draw-highlighter": tr("hintHighlighter"),
        "draw-eraser": tr("hintEraser"),
        "markup-highlight": tr("hintMarkup"),
        "markup-underline": tr("hintMarkup"),
        "markup-strikethrough": tr("hintMarkup"),
        "markup-squiggle": tr("hintMarkup"),
        redact: tr("hintRedact"),
      };
      els.activeDrawHint.textContent = hints[tool] || tr("hintShape");
    }
  }

  function syncWatermarkDot() {
    const wm = AnnotationsEngine.getWatermarkConfig();
    els.wmActiveDot.classList.toggle("hidden", !wm.enabled);
    els.toolWatermarkBtn.classList.toggle("active", Boolean(wm.enabled));
  }

  function initObservers() {
    previewObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          renderPreviewSlotIfNeeded(entry.target.dataset.pageId, entry.target);
        });
      },
      { root: els.previewStage, rootMargin: "700px 0px", threshold: 0.01 }
    );

    thumbObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const img = entry.target;
          thumbObserver.unobserve(img);
          const page = getPageById(img.dataset.thumbPageId);
          if (page && page.type === "pdf") populateThumbnailImage(page, img);
        });
      },
      { rootMargin: "500px 0px", threshold: 0.01 }
    );
  }

  function initSortableLists() {
    if (!window.Sortable) return;
    const sharedOptions = {
      animation: 200,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      dragClass: "sortable-drag",
      filter: "button, input, .thumb-pill-btn, .between-add-btn, .between-add-row, .grid-between-add, .grid-checkbox",
      preventOnFilter: false,
      onEnd: handleSortableReorder,
    };

    window.Sortable.create(els.thumbnailList, sharedOptions);
    window.Sortable.create(els.gridContainer, sharedOptions);
  }

  function handleSortableReorder(evt) {
    if (evt.oldIndex === evt.newIndex || evt.oldIndex == null || evt.newIndex == null) return;
    pushUndoSnapshot();
    const [movedPage] = state.pages.splice(evt.oldIndex, 1);
    state.pages.splice(evt.newIndex, 0, movedPage);

    if (state.viewMode === "normal") {
      state.pages.forEach((page) => {
        const slot = els.previewPagesStack.querySelector(`[data-page-id="${page.id}"]`);
        if (slot) els.previewPagesStack.appendChild(slot);
      });
    }

    syncPageNumbersInDom();
    updateViewerIndicators();
    showToast(tr("toastMoved", { from: evt.oldIndex + 1, to: evt.newIndex + 1 }));
  }

  // Açılır menüler ve sayfa arası "+" menüsü
  function closeAllDropdowns() {
    [els.downloadMenuPanel, els.drawMenuPanel, els.markupMenuPanel, els.shapeMenuPanel].forEach((p) => {
      if (p) p.classList.add("hidden");
    });
    if (els.downloadSplitGroup) els.downloadSplitGroup.classList.remove("open");
    if (els.downloadMenuBtn) els.downloadMenuBtn.setAttribute("aria-expanded", "false");
    closeBetweenPopover();
  }

  function toggleDropdown(panelEl) {
    const isHidden = panelEl.classList.contains("hidden");
    closeAllDropdowns();
    if (isHidden) {
      panelEl.classList.remove("hidden");
      if (panelEl === els.downloadMenuPanel) {
        els.downloadSplitGroup.classList.add("open");
        els.downloadMenuBtn.setAttribute("aria-expanded", "true");
      }
    }
  }

  function openBetweenPopover(anchorBtn, afterPageId) {
    const wasSame = !els.betweenAddPopover.classList.contains("hidden") && state.betweenTargetPageId === afterPageId;
    closeAllDropdowns();
    if (wasSame) return;

    state.betweenTargetPageId = afterPageId;
    const rect = anchorBtn.getBoundingClientRect();
    els.betweenAddPopover.classList.remove("hidden");

    const popW = els.betweenAddPopover.offsetWidth || 190;
    const popH = els.betweenAddPopover.offsetHeight || 96;

    let left = rect.right + 10;
    if (left + popW > window.innerWidth - 12) {
      left = Math.max(12, rect.left - popW - 10);
    }
    let top = rect.top - 8;
    if (top + popH > window.innerHeight - 12) {
      top = Math.max(60, window.innerHeight - popH - 12);
    }

    els.betweenAddPopover.style.left = `${Math.round(left)}px`;
    els.betweenAddPopover.style.top = `${Math.round(top)}px`;
  }

  function closeBetweenPopover() {
    els.betweenAddPopover.classList.add("hidden");
    state.betweenTargetPageId = null;
  }

  // Geri al (Undo) ve ileri al (Redo)
  function captureCurrentSnapshot() {
    return {
      pages: state.pages.map((p) => ({ ...p })),
      activePageId: state.activePageId,
      annotationsSnap: AnnotationsEngine.getSnapshot(),
    };
  }

  function updateHistoryButtons() {
    els.undoBtn.disabled = state.undoStack.length === 0;
    els.redoBtn.disabled = state.redoStack.length === 0;
  }

  function applyHistorySnapshot(snap) {
    state.pages = snap.pages.map((p) => ({ ...p }));
    state.activePageId = snap.activePageId;
    if (state.pages.length > 0 && !getPageById(state.activePageId)) {
      state.activePageId = state.pages[0].id;
    }
    AnnotationsEngine.restoreSnapshot(snap.annotationsSnap);
    syncWatermarkDot();
    updateHistoryButtons();
    refreshEntireWorkspace({ scrollToActive: false });
  }

  function pushUndoSnapshot() {
    state.undoStack.push(captureCurrentSnapshot());
    if (state.undoStack.length > 30) state.undoStack.shift();
    state.redoStack = [];
    updateHistoryButtons();
  }

  function undoLastAction() {
    if (state.undoStack.length === 0) return;
    state.redoStack.push(captureCurrentSnapshot());
    if (state.redoStack.length > 30) state.redoStack.shift();
    const prev = state.undoStack.pop();
    applyHistorySnapshot(prev);
    showToast(tr("toastUndo"));
  }

  function redoLastAction() {
    if (state.redoStack.length === 0) return;
    state.undoStack.push(captureCurrentSnapshot());
    if (state.undoStack.length > 30) state.undoStack.shift();
    const next = state.redoStack.pop();
    applyHistorySnapshot(next);
    showToast(tr("toastRedo"));
  }

  // Dosya yükleme
  function openFilePicker(insertAfterId = null) {
    state.insertAfterPageId = insertAfterId;
    els.fileInput.value = "";
    els.fileInput.click();
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const wasEmpty = state.pages.length === 0;
    const newlyAdded = [];
    showLoading(tr("loadingFiles"), tr("loadingPleaseWait"));

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const kind = PdfHandler.classifyFile(file);
        if (kind === "unsupported") {
          showToast(tr("toastUnsupported", { name: file.name }), "warning");
          continue;
        }

        let pdfBytes;
        if (kind === "pdf") {
          updateLoading(tr("loadingPdf"), file.name);
          pdfBytes = new Uint8Array(await file.arrayBuffer());
        } else if (kind === "image") {
          updateLoading(tr("loadingImg"), file.name);
          pdfBytes = await PdfHandler.convertImageToPdfBytes(file);
        } else if (kind === "office") {
          // Çok katmanlı kesintisiz dönüştürme: Yerel motor hazırsa tüm Office formatlarını
          // (DOC, DOCX, XLS, XLSX, PPT, PPTX) uyarısız çevirir; kapalıysa tarayıcı içi JS devralır.
          if (state.apiStatus.online && state.apiStatus.officeReady) {
            updateLoading(tr("loadingOffice"), file.name);
            try {
              pdfBytes = await ApiClient.convertOfficeToPdf(file);
            } catch (apiErr) {
              if (PdfHandler.canConvertOfficeInBrowser(file)) {
                updateLoading(tr("loadingOfficeBrowser"), file.name);
                pdfBytes = await PdfHandler.convertOfficeInBrowser(file);
              } else {
                throw apiErr;
              }
            }
          } else if (PdfHandler.canConvertOfficeInBrowser(file)) {
            updateLoading(tr("loadingOfficeBrowser"), file.name);
            pdfBytes = await PdfHandler.convertOfficeInBrowser(file);
          } else {
            updateLoading(tr("loadingOffice"), file.name);
            pdfBytes = await ApiClient.convertOfficeToPdf(file);
          }
        }

        const added = await registerPdfBytesIntoWorkspace(pdfBytes, file.name);
        newlyAdded.push(...added);

        if (wasEmpty && i === 0) {
          const cleanStem = file.name.replace(/\.[^/.]+$/, "").trim();
          if (cleanStem) els.outputFilenameInput.value = `${cleanStem}_duzenlenmis`;
        }
      }

      if (newlyAdded.length > 0) {
        if (!wasEmpty) pushUndoSnapshot();
        if (state.insertAfterPageId) {
          const idx = getPageIndex(state.insertAfterPageId);
          if (idx >= 0) state.pages.splice(idx + 1, 0, ...newlyAdded);
          else state.pages.push(...newlyAdded);
        } else {
          state.pages.push(...newlyAdded);
        }

        if (!state.activePageId || wasEmpty) {
          state.activePageId = newlyAdded[0].id;
        }

        if (wasEmpty && state.viewMode === "normal") {
          els.landingView.classList.add("hidden");
          els.workspaceView.classList.remove("hidden");
          computeInitialFitZoom(newlyAdded[0]);
        }

        refreshEntireWorkspace({ scrollToActive: !wasEmpty });
        showToast(tr("toastAddedPages", { n: newlyAdded.length }), "success");
      }
    } catch (err) {
      console.error("Dosya yükleme hatası:", err);
      showToast(err.message || tr("toastExportErr"), "error");
    } finally {
      state.insertAfterPageId = null;
      hideLoading();
    }
  }

  async function registerPdfBytesIntoWorkspace(pdfBytes, sourceName) {
    const pdfJsDoc = await PdfHandler.loadPdfJsDocument(pdfBytes);
    const docId = `doc_${state.nextDocCounter++}`;
    let defaultSize = { width: 595.28, height: 841.89 };
    try {
      defaultSize = await PdfHandler.getPageBaseDimensions(pdfJsDoc, 1);
      state.pageSizeCache[`${docId}_0`] = defaultSize;
    } catch (_) {}

    state.sourceDocs[docId] = { id: docId, name: sourceName, bytes: pdfBytes, pdfJsDoc, defaultSize };

    // Farklı boyutlu (dikey/yatay karışık) sayfalarda ilk andan itibaren doğru en-boy oranını al.
    const preloadDims = pdfJsDoc.numPages <= 80;
    const created = [];
    for (let i = 0; i < pdfJsDoc.numPages; i++) {
      let dims = defaultSize;
      if (preloadDims && i > 0) {
        try {
          dims = await PdfHandler.getPageBaseDimensions(pdfJsDoc, i + 1);
          state.pageSizeCache[`${docId}_${i}`] = dims;
        } catch (_) {}
      }
      created.push({
        id: `page_${state.nextPageCounter++}`,
        type: "pdf",
        docId,
        sourcePageIndex: i,
        sourceName,
        baseWidth: dims.width,
        baseHeight: dims.height,
        rotation: 0,
        visualRotation: 0,
        selected: false,
      });
    }
    return created;
  }

  async function loadSamplePdf() {
    showLoading(tr("loadingSample"), tr("loadingSampleSub"));
    try {
      const sampleBytes = await PdfHandler.createSamplePdfBytes();
      const wasEmpty = state.pages.length === 0;
      const newPages = await registerPdfBytesIntoWorkspace(sampleBytes, "tinypdf-ornek-belge.pdf");
      if (!wasEmpty) pushUndoSnapshot();
      else els.outputFilenameInput.value = "tinypdf-ornek-duzenlenmis";

      state.pages.push(...newPages);
      state.activePageId = newPages[0].id;
      if (wasEmpty && state.viewMode === "normal") {
        els.landingView.classList.add("hidden");
        els.workspaceView.classList.remove("hidden");
        computeInitialFitZoom(newPages[0]);
      }

      refreshEntireWorkspace({ scrollToActive: !wasEmpty });
      showToast(tr("toastSampleReady"), "success");
    } catch (err) {
      console.error(err);
      showToast(tr("toastExportErr"), "error");
    } finally {
      hideLoading();
    }
  }

  // Eşit ölçekli kağıt hesapları
  /**
   * Uzun kenarı sabit tutarak dikey ve 90° yatay sayfaların aynı fiziksel ölçekte
   * görünmesini sağlar (döndürülünce sayfa küçülmez, sadece en ve boy yer değiştirir).
   */
  function computeEqualScalePaperDims(baseW, baseH, isSideways, maxLongEdge) {
    const sw = baseW || 595.28;
    const sh = baseH || 841.89;
    const scale = maxLongEdge / Math.max(sw, sh);
    const w = Math.max(44, Math.round(sw * scale));
    const h = Math.max(44, Math.round(sh * scale));

    if (!isSideways) {
      return { outerW: w, outerH: h, innerW: w, innerH: h };
    }
    // 90° / 270° döndüğünde aynı kağıt ölçüsü sadece en ve boy değiştirir
    return { outerW: h, outerH: w, innerW: w, innerH: h };
  }

  function applyPaperBoxSizing(slotEl, sheetEl, page, maxLongEdge) {
    if (!slotEl || !sheetEl) return;
    const isSideways = page.rotation === 90 || page.rotation === 270;
    const dims = computeEqualScalePaperDims(page.baseWidth, page.baseHeight, isSideways, maxLongEdge);
    slotEl.style.width = `${dims.outerW}px`;
    slotEl.style.height = `${dims.outerH}px`;
    sheetEl.style.width = `${dims.innerW}px`;
    sheetEl.style.height = `${dims.innerH}px`;
    sheetEl.style.transform = `rotate(${page.visualRotation}deg)`;
  }

  // Sayfa işlemleri
  function getPageById(id) {
    return state.pages.find((p) => p.id === id) || null;
  }

  function getPageIndex(id) {
    return state.pages.findIndex((p) => p.id === id);
  }

  // delta = +90 (sağa) veya -90 (sola); rotation her zaman 0..270 arasında tutulur.
  function rotatePage(pageId, skipUndo = false, delta = 90) {
    const page = getPageById(pageId);
    if (!page) return;
    if (!skipUndo) pushUndoSnapshot();

    page.rotation = (((page.rotation + delta) % 360) + 360) % 360;
    page.visualRotation += delta;

    const thumb = els.thumbnailList.querySelector(`[data-page-id="${pageId}"]`);
    if (thumb) {
      applyPaperBoxSizing(
        thumb.querySelector(".thumb-paper-slot"),
        thumb.querySelector(".thumb-paper-sheet"),
        page,
        SIDEBAR_LONG_EDGE
      );
    }

    const gslot = els.gridContainer.querySelector(`[data-page-id="${pageId}"]`);
    if (gslot) {
      applyPaperBoxSizing(
        gslot.querySelector(".grid-paper-slot"),
        gslot.querySelector(".grid-paper-sheet"),
        page,
        GRID_LONG_EDGE
      );
    }

    const pslot = els.previewPagesStack.querySelector(`[data-page-id="${pageId}"]`);
    if (pslot) applyPreviewSlotGeometry(pslot, page);
  }

  function duplicatePage(pageId) {
    const idx = getPageIndex(pageId);
    if (idx < 0) return;
    pushUndoSnapshot();
    const clone = { ...state.pages[idx], id: `page_${state.nextPageCounter++}`, selected: false };
    state.pages.splice(idx + 1, 0, clone);
    AnnotationsEngine.clonePageAnnotations(pageId, clone.id);
    state.activePageId = clone.id;
    refreshEntireWorkspace({ scrollToActive: true });
    showToast(tr("toastDuplicated", { n: idx + 1 }), "success");
  }

  function insertBlankPage(afterPageId = null) {
    pushUndoSnapshot();
    // Referans sayfanın (ör. A4, US Letter veya 16:9 slayt) gerçek kağıt boyutunu miras al
    // ki eklenen boş sayfa hem Belge hem Izgara görünümünde ve PDF çıktısında aynı boyutta olsun.
    const refPage =
      (afterPageId && getPageById(afterPageId)) ||
      getPageById(state.activePageId) ||
      state.pages[0] ||
      null;
    const baseW = (refPage && refPage.baseWidth) || 595.28;
    const baseH = (refPage && refPage.baseHeight) || 841.89;

    const blank = {
      id: `page_${state.nextPageCounter++}`,
      type: "blank",
      docId: null,
      sourcePageIndex: -1,
      sourceName: tr("blankPlaceholderTitle"),
      baseWidth: baseW,
      baseHeight: baseH,
      rotation: 0,
      visualRotation: 0,
      selected: false,
    };
    const idx = afterPageId ? getPageIndex(afterPageId) : -1;
    if (idx >= 0) state.pages.splice(idx + 1, 0, blank);
    else state.pages.push(blank);

    state.activePageId = blank.id;
    refreshEntireWorkspace({ scrollToActive: true });
    showToast(tr("toastBlankAdded"), "success");
  }

  function deletePage(pageId) {
    const idx = getPageIndex(pageId);
    if (idx < 0) return;
    pushUndoSnapshot();
    state.pages.splice(idx, 1);
    AnnotationsEngine.deletePageAnnotations(pageId);

    if (state.pages.length === 0) state.activePageId = null;
    else if (state.activePageId === pageId) {
      state.activePageId = state.pages[Math.min(idx, state.pages.length - 1)].id;
    }

    refreshEntireWorkspace();
    showToast(tr("toastDeleted"));
  }

  function clearWorkspace() {
    closeAllDropdowns();
    if (state.pages.length === 0) return;
    if (!window.confirm(tr("confirmClear"))) return;

    state.sourceDocs = {};
    state.thumbnailCache = {};
    state.pageSizeCache = {};
    state.pageTextCache = {};
    state.pages = [];
    state.activePageId = null;
    state.undoStack = [];
    state.redoStack = [];
    state.zoom = 1.0;
    AnnotationsEngine.clearAll();
    AnnotationsEngine.setTool("select");
    syncWatermarkDot();
    closeSearchBar();
    updateHistoryButtons();
    refreshEntireWorkspace();
    showToast(tr("toastCleared"));
  }

  // Görünüm modu ve render
  function syncSubbarForViewMode() {
    const isNormal = state.viewMode === "normal";
    els.normalModeBtn.classList.toggle("active", isNormal);
    els.gridModeBtn.classList.toggle("active", !isNormal);
    els.normalLayout.classList.toggle("hidden", !isNormal);
    els.gridLayout.classList.toggle("hidden", isNormal);
    els.normalEditToolsBar.classList.toggle("hidden", !isNormal);
    els.gridSubbarControls.classList.toggle("hidden", isNormal);
    els.searchToggleBtn.classList.toggle("hidden", !isNormal);
    els.subbarRightSep.classList.toggle("hidden", !isNormal);
    if (!isNormal) {
      closeSearchBar();
      AnnotationsEngine.setTool("select");
    }
  }

  function setViewMode(mode) {
    if (state.viewMode === mode) return;
    state.viewMode = mode;
    AnnotationsEngine.selectObject(null);
    closeAllDropdowns();
    syncSubbarForViewMode();

    if (state.pages.length > 0) {
      if (mode === "normal") {
        renderSidebar();
        renderContinuousPreview({ scrollToActive: true });
      } else {
        renderGrid();
      }
    }
  }

  function refreshEntireWorkspace(opts = {}) {
    const has = state.pages.length > 0;
    els.landingView.classList.toggle("hidden", has);
    els.workspaceView.classList.toggle("hidden", !has);
    els.filenameBox.classList.toggle("hidden", !has);
    els.downloadSplitGroup.classList.toggle("hidden", !has);
    els.gridCountText.textContent = `${state.pages.length} ${tr("pagesUnit")}`;

    if (!has) return;
    if (!getPageById(state.activePageId)) state.activePageId = state.pages[0].id;
    syncSubbarForViewMode();

    if (state.viewMode === "normal") {
      renderSidebar();
      renderContinuousPreview({ scrollToActive: Boolean(opts.scrollToActive) });
    } else {
      renderGrid();
    }
  }

  /**
   * Sol panel: Eşit ölçekli küçük resimler ve sayfalar arası "+" ekleme butonu.
   */
  function renderSidebar() {
    els.thumbnailList.innerHTML = "";

    state.pages.forEach((page, index) => {
      const item = document.createElement("div");
      item.className = `thumb-item${page.id === state.activePageId ? " active" : ""}`;
      item.dataset.pageId = page.id;

      const innerMarkup =
        page.type === "blank"
          ? `<div class="thumb-blank">${tr("blankCardLabel")}</div>`
          : `<img class="thumb-img" data-thumb-page-id="${page.id}" alt="" aria-hidden="true" />`;

      item.innerHTML = `
        <div class="thumb-paper-slot">
          <div class="thumb-paper-sheet">${innerMarkup}</div>
          <div class="thumb-hover-actions">
            <button type="button" class="thumb-pill-btn" data-action="duplicate" title="${tr("actionDuplicate")}">${ICONS.duplicate}</button>
            <button type="button" class="thumb-pill-btn" data-action="rotate" title="${tr("actionRotate")}">${ICONS.rotate}</button>
            <button type="button" class="thumb-pill-btn danger" data-action="delete" title="${tr("actionDelete")}">${ICONS.trash}</button>
          </div>
        </div>
        <span class="thumb-num">${index + 1}</span>
        <div class="between-add-row">
          <button type="button" class="between-add-btn" data-insert-after="${page.id}" title="${tr("betweenAddBtnTitle")}">+</button>
        </div>
      `;

      const paperSlot = item.querySelector(".thumb-paper-slot");
      const paperSheet = item.querySelector(".thumb-paper-sheet");
      paperSlot.style.transition = "none";
      paperSheet.style.transition = "none";
      applyPaperBoxSizing(paperSlot, paperSheet, page, SIDEBAR_LONG_EDGE);
      requestAnimationFrame(() => {
        paperSlot.style.transition = "";
        paperSheet.style.transition = "";
      });

      item.addEventListener("click", (e) => {
        const betweenBtn = e.target.closest(".between-add-btn");
        if (betweenBtn) {
          e.stopPropagation();
          openBetweenPopover(betweenBtn, page.id);
          return;
        }
        const actionBtn = e.target.closest("[data-action]");
        if (actionBtn) {
          e.stopPropagation();
          const a = actionBtn.dataset.action;
          if (a === "rotate") rotatePage(page.id);
          else if (a === "duplicate") duplicatePage(page.id);
          else if (a === "delete") deletePage(page.id);
          return;
        }
        jumpToPageById(page.id, true);
      });

      els.thumbnailList.appendChild(item);

      if (page.type === "pdf") {
        const img = item.querySelector(".thumb-img");
        const key = `${page.docId}_${page.sourcePageIndex}`;
        if (state.thumbnailCache[key]) {
          img.src = state.thumbnailCache[key];
          img.classList.add("loaded");
        } else {
          thumbObserver.observe(img);
        }
      }
      syncMiniOverlayOnSheet(paperSheet, page);
    });
  }

  /**
   * Izgara (Grid) modu: Eşit ölçekli sayfa kartları ve aralarındaki "+" ekleme butonu.
   */
  function renderGrid() {
    els.gridContainer.innerHTML = "";

    state.pages.forEach((page, index) => {
      const slot = document.createElement("div");
      slot.className = `grid-slot${page.selected ? " selected" : ""}`;
      slot.dataset.pageId = page.id;

      const innerMarkup =
        page.type === "blank"
          ? `<div class="thumb-blank">${tr("blankCardLabel")}</div>`
          : `<img class="thumb-img" data-thumb-page-id="${page.id}" alt="" aria-hidden="true" />`;

      slot.innerHTML = `
        <div class="grid-paper-col">
          <div class="grid-paper-stage">
            <div class="grid-paper-slot">
              <div class="grid-check-wrap">
                <input type="checkbox" class="grid-checkbox" ${page.selected ? "checked" : ""} aria-label="${index + 1}" />
              </div>
              <div class="grid-paper-sheet">${innerMarkup}</div>
              <div class="thumb-hover-actions">
                <button type="button" class="thumb-pill-btn" data-action="inspect" title="${tr("actionInspect")}">${ICONS.eye}</button>
                <button type="button" class="thumb-pill-btn" data-action="duplicate" title="${tr("actionDuplicate")}">${ICONS.duplicate}</button>
                <button type="button" class="thumb-pill-btn" data-action="rotate" title="${tr("actionRotate")}">${ICONS.rotate}</button>
                <button type="button" class="thumb-pill-btn danger" data-action="delete" title="${tr("actionDelete")}">${ICONS.trash}</button>
              </div>
            </div>
          </div>
          <span class="grid-page-num">${index + 1}</span>
        </div>
        <div class="grid-between-add">
          <button type="button" class="between-add-btn" data-insert-after="${page.id}" title="${tr("betweenAddBtnTitle")}">+</button>
        </div>
      `;

      const paperSlot = slot.querySelector(".grid-paper-slot");
      const paperSheet = slot.querySelector(".grid-paper-sheet");
      paperSlot.style.transition = "none";
      paperSheet.style.transition = "none";
      applyPaperBoxSizing(paperSlot, paperSheet, page, GRID_LONG_EDGE);
      requestAnimationFrame(() => {
        paperSlot.style.transition = "";
        paperSheet.style.transition = "";
      });

      const cb = slot.querySelector(".grid-checkbox");
      cb.addEventListener("change", () => {
        page.selected = cb.checked;
        slot.classList.toggle("selected", page.selected);
        updateSelectionBar();
      });

      paperSlot.addEventListener("dblclick", (e) => {
        if (e.target.closest("button") || e.target.closest("input")) return;
        state.activePageId = page.id;
        setViewMode("normal");
      });

      slot.addEventListener("click", (e) => {
        const betweenBtn = e.target.closest(".between-add-btn");
        if (betweenBtn) {
          e.stopPropagation();
          openBetweenPopover(betweenBtn, page.id);
          return;
        }
        const actionBtn = e.target.closest("[data-action]");
        if (actionBtn) {
          e.stopPropagation();
          const a = actionBtn.dataset.action;
          if (a === "inspect") { state.activePageId = page.id; setViewMode("normal"); }
          else if (a === "rotate") rotatePage(page.id);
          else if (a === "duplicate") duplicatePage(page.id);
          else if (a === "delete") deletePage(page.id);
        }
      });

      els.gridContainer.appendChild(slot);

      if (page.type === "pdf") {
        const img = slot.querySelector(".thumb-img");
        const key = `${page.docId}_${page.sourcePageIndex}`;
        if (state.thumbnailCache[key]) {
          img.src = state.thumbnailCache[key];
          img.classList.add("loaded");
        } else {
          thumbObserver.observe(img);
        }
      }
      syncMiniOverlayOnSheet(paperSheet, page);
    });

    updateSelectionBar();
  }

  /**
   * SAĞ ÖNİZLEME: Sürekli dikey kaydırma + TextLayer + WatermarkLayer + AnnotationLayer
   */
  function renderContinuousPreview(opts = {}) {
    previewObserver.disconnect();
    els.previewPagesStack.innerHTML = "";

    state.pages.forEach((page) => {
      const slot = document.createElement("div");
      slot.className = `preview-page-item${page.id === state.activePageId ? " active" : ""}`;
      slot.dataset.pageId = page.id;

      slot.innerHTML = `
        <div class="preview-page-frame">
          <div class="preview-canvas-rotator">
            <canvas class="preview-page-canvas"></canvas>
            <div class="blank-page-placeholder${page.type === "blank" ? "" : " hidden"}">
              <span>${tr("blankPlaceholderTitle")}</span>
              <small>${tr("blankPlaceholderSub")}</small>
            </div>
            <div class="textLayer"></div>
            <div class="watermark-layer"></div>
            <div class="annotation-layer"></div>
          </div>
        </div>
      `;

      const rotator = slot.querySelector(".preview-canvas-rotator");
      rotator.style.transition = "none";
      applyPreviewSlotGeometry(slot, page);
      requestAnimationFrame(() => { rotator.style.transition = ""; });

      slot.addEventListener("mousedown", () => {
        if (state.activePageId !== page.id) setActivePageUI(page.id, false);
      });

      els.previewPagesStack.appendChild(slot);
      AnnotationsEngine.attachToPageSlot(slot, page.id);
      previewObserver.observe(slot);
    });

    updateViewerIndicators();

    if (opts.scrollToActive && state.activePageId) {
      requestAnimationFrame(() => jumpToPageById(state.activePageId, false));
    }
  }

  function getPreviewDisplayMetrics(page) {
    const bw = (page && page.baseWidth) || 595.28;
    const bh = (page && page.baseHeight) || 841.89;
    const normScale = PREVIEW_REF_LONG_EDGE / Math.max(bw, bh);
    return {
      normScale,
      displayBaseW: bw * normScale,
      displayBaseH: bh * normScale,
    };
  }

  function applyPreviewSlotGeometry(slotEl, page) {
    const frame = slotEl.querySelector(".preview-page-frame");
    const rotator = slotEl.querySelector(".preview-canvas-rotator");
    if (!frame || !rotator) return;

    const { displayBaseW, displayBaseH } = getPreviewDisplayMetrics(page);
    const w = Math.floor(displayBaseW * state.zoom);
    const h = Math.floor(displayBaseH * state.zoom);
    const sideways = page.rotation === 90 || page.rotation === 270;

    frame.style.width = `${sideways ? h : w}px`;
    frame.style.height = `${sideways ? w : h}px`;
    rotator.style.width = `${w}px`;
    rotator.style.height = `${h}px`;
    rotator.style.transform = `rotate(${page.visualRotation}deg)`;
  }

  async function renderPreviewSlotIfNeeded(pageId, slotEl) {
    const page = getPageById(pageId);
    if (!page || page.type === "blank") return;
    const zoomKey = state.zoom.toFixed(2);
    if (slotEl.dataset.renderedZoom === zoomKey) return;

    const doc = state.sourceDocs[page.docId];
    if (!doc) return;
    const canvas = slotEl.querySelector(".preview-page-canvas");
    const textLayer = slotEl.querySelector(".textLayer");
    if (!canvas) return;

    slotEl.dataset.renderedZoom = zoomKey;
    try {
      const sizeKey = `${page.docId}_${page.sourcePageIndex}`;
      if (!state.pageSizeCache[sizeKey]) {
        const exact = await PdfHandler.getPageBaseDimensions(doc.pdfJsDoc, page.sourcePageIndex + 1);
        state.pageSizeCache[sizeKey] = exact;
        if (Math.abs(exact.width - page.baseWidth) > 2 || Math.abs(exact.height - page.baseHeight) > 2) {
          page.baseWidth = exact.width;
          page.baseHeight = exact.height;
          applyPreviewSlotGeometry(slotEl, page);
          const thumb = els.thumbnailList.querySelector(`[data-page-id="${page.id}"]`);
          if (thumb) {
            applyPaperBoxSizing(
              thumb.querySelector(".thumb-paper-slot"),
              thumb.querySelector(".thumb-paper-sheet"),
              page,
              SIDEBAR_LONG_EDGE
            );
          }
        }
      }

      const { normScale } = getPreviewDisplayMetrics(page);
      const res = await PdfHandler.renderHighResPreview(
        doc.pdfJsDoc,
        page.sourcePageIndex + 1,
        canvas,
        state.zoom * normScale,
        textLayer
      );
      if (!res) delete slotEl.dataset.renderedZoom;
      else {
        AnnotationsEngine.syncLayerCursors();
        if (state.search.query) applySearchHighlightsToSlot(slotEl, page.id);
      }
    } catch (err) {
      delete slotEl.dataset.renderedZoom;
      console.error("Önizleme hatası:", err);
    }
  }

  async function populateThumbnailImage(page, imgEl) {
    const key = `${page.docId}_${page.sourcePageIndex}`;
    if (state.thumbnailCache[key]) {
      imgEl.src = state.thumbnailCache[key];
      imgEl.classList.add("loaded");
      return;
    }
    const doc = state.sourceDocs[page.docId];
    if (!doc) return;
    try {
      const url = await PdfHandler.renderThumbnail(doc.pdfJsDoc, page.sourcePageIndex + 1, 320);
      state.thumbnailCache[key] = url;
      imgEl.src = url;
      imgEl.classList.add("loaded");
    } catch (_) {}
  }

  function syncPageNumbersInDom() {
    els.thumbnailList.querySelectorAll(".thumb-item").forEach((el, i) => {
      const n = el.querySelector(".thumb-num");
      if (n) n.textContent = String(i + 1);
    });
    els.gridContainer.querySelectorAll(".grid-slot").forEach((el, i) => {
      const n = el.querySelector(".grid-page-num");
      if (n) n.textContent = String(i + 1);
    });
  }

  function updateSelectionBar() {
    const count = state.pages.filter((p) => p.selected).length;
    els.selectionBar.classList.toggle("hidden", count === 0);
    els.selectionCountLabel.textContent = `${count} ${tr("selectedUnit")}`;
    const all = state.pages.length > 0 && count === state.pages.length;
    els.gridSelectAllBtn.querySelector("span").textContent = all ? tr("deselectAll") : tr("selectAll");
  }

  // Kaydırma senkronizasyonu ve zoom
  function setActivePageUI(pageId, scrollSidebar = true) {
    if (!pageId) return;
    const changed = state.activePageId !== pageId;
    state.activePageId = pageId;

    els.thumbnailList.querySelectorAll(".thumb-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.pageId === pageId);
    });
    els.previewPagesStack.querySelectorAll(".preview-page-item").forEach((el) => {
      el.classList.toggle("active", el.dataset.pageId === pageId);
    });

    if (changed && scrollSidebar) {
      const activeThumb = els.thumbnailList.querySelector(`[data-page-id="${pageId}"]`);
      if (activeThumb) activeThumb.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    updateViewerIndicators();
  }

  function jumpToPageById(pageId, smooth = true) {
    setActivePageUI(pageId, true);
    const slot = els.previewPagesStack.querySelector(`[data-page-id="${pageId}"]`);
    if (!slot) return;
    programmaticScrollLockUntil = Date.now() + (smooth ? 550 : 120);
    slot.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }

  function navigatePage(step) {
    const idx = getPageIndex(state.activePageId);
    if (idx < 0) return;
    const next = Math.min(Math.max(idx + step, 0), state.pages.length - 1);
    if (next !== idx) jumpToPageById(state.pages[next].id, true);
  }

  function handlePreviewScroll() {
    if (state.viewMode !== "normal" || state.pages.length === 0 || Date.now() < programmaticScrollLockUntil) return;
    if (scrollSyncRaf) return;
    scrollSyncRaf = requestAnimationFrame(() => {
      scrollSyncRaf = null;
      const stageRect = els.previewStage.getBoundingClientRect();
      const targetY = stageRect.top + stageRect.height * 0.35;
      let bestId = state.activePageId;
      let minDist = Infinity;

      for (const slot of els.previewPagesStack.children) {
        const r = slot.getBoundingClientRect();
        if (r.bottom < stageRect.top - 50 || r.top > stageRect.bottom + 50) continue;
        const d = Math.abs((r.top + r.height / 2) - targetY);
        if (d < minDist) { minDist = d; bestId = slot.dataset.pageId; }
      }
      if (bestId && bestId !== state.activePageId) setActivePageUI(bestId, true);
    });
  }

  function updateViewerIndicators() {
    const idx = getPageIndex(state.activePageId);
    const total = state.pages.length;
    if (document.activeElement !== els.pageJumpInput) els.pageJumpInput.value = total > 0 ? String(idx + 1) : "0";
    els.pageJumpTotal.textContent = `/ ${total}`;
    els.prevPageBtn.disabled = idx <= 0;
    els.nextPageBtn.disabled = idx < 0 || idx >= total - 1;
    els.zoomResetBtn.textContent = `${Math.round(state.zoom * 100)}%`;

    const active = state.pages[idx];
    if (active) {
      els.previewSourceLabel.textContent = active.type === "blank"
        ? `${tr("sourcePrefix")} ${tr("blankPageSource")}`
        : `${tr("sourcePrefix")} ${active.sourceName} (${tr("originalPageLabel")} ${active.sourcePageIndex + 1})`;
    }
  }

  function computeInitialFitZoom(firstPage) {
    const { displayBaseW: bw, displayBaseH: bh } = getPreviewDisplayMetrics(firstPage);
    const aw = Math.max(els.previewStage.clientWidth - 80, 320);
    const ah = Math.max(els.previewStage.clientHeight - 80, 320);
    state.zoom = Math.min(Math.max(Number(Math.min(aw / bw, (ah * 0.92) / bh, 1.35).toFixed(2)), 0.45), 2.0);
  }

  function setZoom(newZoom, immediate = false) {
    const clamped = Math.min(Math.max(Number(newZoom.toFixed(2)), 0.35), 3.0);
    if (clamped === state.zoom) return;

    const ratio = els.previewStage.scrollTop / (els.previewStage.scrollHeight || 1);
    state.zoom = clamped;
    els.zoomResetBtn.textContent = `${Math.round(state.zoom * 100)}%`;

    state.pages.forEach((p) => {
      const slot = els.previewPagesStack.querySelector(`[data-page-id="${p.id}"]`);
      if (slot) applyPreviewSlotGeometry(slot, p);
    });
    els.previewStage.scrollTop = Math.round(ratio * els.previewStage.scrollHeight);

    // Zoom değişince metin ve filigran font ölçeklerini de güncelle
    AnnotationsEngine.rerenderAllPages();

    clearTimeout(zoomDebounceTimer);
    const rerender = () => {
      const stageRect = els.previewStage.getBoundingClientRect();
      for (const slot of els.previewPagesStack.children) {
        const r = slot.getBoundingClientRect();
        if (r.bottom >= stageRect.top - 650 && r.top <= stageRect.bottom + 650) {
          renderPreviewSlotIfNeeded(slot.dataset.pageId, slot);
        } else {
          delete slot.dataset.renderedZoom;
        }
      }
    };
    if (immediate) rerender();
    else zoomDebounceTimer = setTimeout(rerender, 75);
  }

  function fitPreviewToStage() {
    const p = getPageById(state.activePageId);
    if (!p) return;
    const { displayBaseW, displayBaseH } = getPreviewDisplayMetrics(p);
    const sw = p.rotation === 90 || p.rotation === 270;
    const ew = sw ? displayBaseH : displayBaseW;
    const eh = sw ? displayBaseW : displayBaseH;
    const aw = Math.max(els.previewStage.clientWidth - 72, 260);
    const ah = Math.max(els.previewStage.clientHeight - 76, 260);
    setZoom(Math.min(aw / ew, ah / eh, 1.6), true);
  }

  // Belge içi arama (Ctrl+F)
  function openSearchBar() {
    if (state.pages.length === 0) return;
    if (state.viewMode !== "normal") setViewMode("normal");
    state.search.open = true;
    els.searchBar.classList.remove("hidden");
    els.searchToggleBtn.classList.add("active");
    els.searchInput.focus();
    els.searchInput.select();
  }

  function closeSearchBar() {
    state.search = { open: false, query: "", matches: [], currentIndex: -1 };
    els.searchBar.classList.add("hidden");
    els.searchToggleBtn.classList.remove("active");
    els.searchInput.value = "";
    els.searchCount.textContent = "0 / 0";
    clearAllSearchHighlights();
  }

  function clearAllSearchHighlights() {
    els.previewPagesStack.querySelectorAll(".textLayer").forEach((layer) => {
      layer.querySelectorAll("mark.pdf-search-hit").forEach((m) => m.replaceWith(document.createTextNode(m.textContent || "")));
      layer.normalize();
    });
  }

  async function runDocumentSearch(raw) {
    const q = raw.trim();
    const runId = ++searchRunCounter;
    state.search.query = q;
    state.search.matches = [];
    state.search.currentIndex = -1;
    clearAllSearchHighlights();
    if (!q) { els.searchCount.textContent = "0 / 0"; return; }

    els.searchCount.textContent = "...";
    const locale = typeof I18n !== "undefined" && I18n.getLang() === "tr" ? "tr" : "en";
    const lowerQ = q.toLocaleLowerCase(locale);
    const found = [];

    for (const p of state.pages) {
      if (runId !== searchRunCounter) return;
      if (p.type !== "pdf") continue;
      const key = `${p.docId}_${p.sourcePageIndex}`;
      if (state.pageTextCache[key] === undefined) {
        const doc = state.sourceDocs[p.docId];
        state.pageTextCache[key] = doc ? await PdfHandler.extractPageText(doc.pdfJsDoc, p.sourcePageIndex + 1).catch(() => "") : "";
      }
      const txt = (state.pageTextCache[key] || "").toLocaleLowerCase(locale);
      let pos = 0;
      let local = 0;
      while (true) {
        const hit = txt.indexOf(lowerQ, pos);
        if (hit === -1) break;
        found.push({ pageId: p.id, localIndex: local++ });
        pos = hit + lowerQ.length;
      }
    }

    if (runId !== searchRunCounter) return;
    state.search.matches = found;
    if (found.length === 0) { els.searchCount.textContent = "0 / 0"; return; }

    state.search.currentIndex = 0;
    refreshSearchHighlights();
    focusCurrentSearchMatch();
  }

  function stepSearchMatch(dir) {
    const n = state.search.matches.length;
    if (n === 0) return;
    state.search.currentIndex = (state.search.currentIndex + dir + n) % n;
    refreshSearchHighlights();
    focusCurrentSearchMatch();
  }

  function refreshSearchHighlights() {
    const n = state.search.matches.length;
    els.searchCount.textContent = n > 0 ? `${state.search.currentIndex + 1} / ${n}` : "0 / 0";
    els.previewPagesStack.querySelectorAll(".preview-page-item").forEach((s) => applySearchHighlightsToSlot(s, s.dataset.pageId));
  }

  function applySearchHighlightsToSlot(slot, pageId) {
    const layer = slot.querySelector(".textLayer");
    if (!layer) return;
    layer.querySelectorAll("mark.pdf-search-hit").forEach((m) => m.replaceWith(document.createTextNode(m.textContent || "")));
    layer.normalize();

    const q = state.search.query;
    if (!q) return;
    const locale = typeof I18n !== "undefined" && I18n.getLang() === "tr" ? "tr" : "en";
    const lowerQ = q.toLocaleLowerCase(locale);
    const cur = state.search.matches[state.search.currentIndex];
    const activeLocal = cur && cur.pageId === pageId ? cur.localIndex : -1;
    let counter = 0;

    layer.querySelectorAll("span").forEach((span) => {
      const t = span.textContent || "";
      const lt = t.toLocaleLowerCase(locale);
      if (!lt.includes(lowerQ)) return;
      const frag = document.createDocumentFragment();
      let idx = 0;
      while (idx < t.length) {
        const pos = lt.indexOf(lowerQ, idx);
        if (pos === -1) { frag.appendChild(document.createTextNode(t.slice(idx))); break; }
        if (pos > idx) frag.appendChild(document.createTextNode(t.slice(idx, pos)));
        const mk = document.createElement("mark");
        mk.className = counter === activeLocal ? "pdf-search-hit current" : "pdf-search-hit";
        mk.textContent = t.slice(pos, pos + q.length);
        frag.appendChild(mk);
        counter++;
        idx = pos + q.length;
      }
      span.textContent = "";
      span.appendChild(frag);
    });
  }

  function focusCurrentSearchMatch() {
    const m = state.search.matches[state.search.currentIndex];
    if (!m) return;
    jumpToPageById(m.pageId, true);
    setTimeout(() => {
      const slot = els.previewPagesStack.querySelector(`[data-page-id="${m.pageId}"]`);
      if (!slot) return;
      applySearchHighlightsToSlot(slot, m.pageId);
      const mk = slot.querySelector("mark.pdf-search-hit.current");
      if (mk) mk.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 180);
  }

  // Filigran paneli
  function openWatermarkPanel() {
    const wm = AnnotationsEngine.getWatermarkConfig();
    els.wmTextInput.value = wm.text || "TASLAK";
    els.wmFontSizeInput.value = String(wm.fontSize || 48);
    els.wmColorInput.value = wm.color || "#64748b";
    els.wmBoldCheck.checked = Boolean(wm.bold);
    els.wmLayoutSelect.value = wm.layout || "center";
    els.wmScopeSelect.value = wm.scope || "all";
    els.wmAngleRange.value = String(wm.angle ?? -45);
    els.wmAngleVal.textContent = `${els.wmAngleRange.value}°`;
    els.wmOpacityRange.value = String(Math.round((wm.opacity ?? 0.25) * 100));
    els.wmOpacityVal.textContent = `${els.wmOpacityRange.value}%`;
    els.wmImgScaleRange.value = String(wm.imageScale || 38);
    els.wmImgScaleVal.textContent = `${els.wmImgScaleRange.value}%`;
    state.wmDraftImageDataUrl = wm.imageDataUrl;

    setWatermarkModalTab(wm.type || "text");
    els.watermarkPanel.classList.remove("hidden");
  }

  function setWatermarkModalTab(type) {
    document.querySelectorAll(".wm-tab").forEach((t) => t.classList.toggle("active", t.dataset.wmType === type));
    els.wmTextFields.classList.toggle("hidden", type !== "text");
    els.wmImageFields.classList.toggle("hidden", type !== "image");
  }

  function applyWatermarkFromPanel() {
    const activeTab = document.querySelector(".wm-tab.active")?.dataset.wmType || "text";
    if (activeTab === "text" && !els.wmTextInput.value.trim()) {
      showToast(tr("toastWmNeedText"), "warning");
      return;
    }
    if (activeTab === "image" && !state.wmDraftImageDataUrl) {
      showToast(tr("toastWmNeedImg"), "warning");
      return;
    }

    AnnotationsEngine.setWatermarkConfig({
      enabled: true,
      type: activeTab,
      text: els.wmTextInput.value.trim(),
      fontSize: Number(els.wmFontSizeInput.value || 48),
      color: els.wmColorInput.value,
      bold: els.wmBoldCheck.checked,
      imageDataUrl: state.wmDraftImageDataUrl,
      imageScale: Number(els.wmImgScaleRange.value || 38),
      layout: els.wmLayoutSelect.value,
      scope: els.wmScopeSelect.value,
      targetPageId: state.activePageId,
      angle: Number(els.wmAngleRange.value),
      opacity: Number(els.wmOpacityRange.value) / 100,
    });

    els.watermarkPanel.classList.add("hidden");
    showToast(tr("toastWmApplied"), "success");
  }

  // PDF derleme, sıkıştırma, yazdırma ve indirme
  let currentPrintBlobUrl = null;

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${Math.max(0, bytes || 0)} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function triggerBlobDownload(bytes, filename) {
    const blob = new Blob([bytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // Derlenmiş PDF'i gizli bir iframe'e yükleyip tarayıcının yazdırma penceresini açar.
  function printPdfBytes(pdfBytes) {
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    if (currentPrintBlobUrl) {
      URL.revokeObjectURL(currentPrintBlobUrl);
      currentPrintBlobUrl = null;
    }
    const url = URL.createObjectURL(blob);
    currentPrintBlobUrl = url;

    const oldFrame = document.getElementById("tinypdfPrintFrame");
    if (oldFrame) oldFrame.remove();

    const iframe = document.createElement("iframe");
    iframe.id = "tinypdfPrintFrame";
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";

    iframe.addEventListener("load", () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (_) {
        const win = window.open(url, "_blank");
        if (!win) showToast(tr("toastPrintErr"), "error");
      }
    });

    iframe.src = url;
    document.body.appendChild(iframe);
  }

  async function exportPdf(pagesToExport, customSuffix = "", options = {}) {
    if (!pagesToExport || pagesToExport.length === 0) {
      showToast(tr("toastNoPages"), "warning");
      return;
    }

    const doCompress = Boolean(options.compress);
    const doPrint = Boolean(options.print);

    AnnotationsEngine.selectObject(null);
    showLoading(
      doPrint ? tr("loadingPrint") : tr("loadingExport"),
      doPrint ? tr("loadingPrintSub", { n: pagesToExport.length }) : tr("loadingExportSub", { n: pagesToExport.length })
    );
    try {
      const builtBytes = await PdfHandler.buildFinalPdf(
        pagesToExport,
        state.sourceDocs,
        (pageId, pageW, pageH) => AnnotationsEngine.renderOverlayPngBytesForPage(pageId, pageW, pageH)
      );

      const rawName = (els.outputFilenameInput.value || "tinypdf-belge").trim();
      const safeName = rawName.replace(/[<>:"/\\|?*]+/g, "_") || "tinypdf-belge";
      const finalFileName = `${safeName}${customSuffix}.pdf`;

      if (doPrint) {
        printPdfBytes(builtBytes);
        return;
      }

      if (doCompress) {
        updateLoading(tr("loadingCompress"), tr("loadingCompressSub"));
        const origSize = builtBytes.length;
        let finalBytes = builtBytes;
        try {
          if (state.apiStatus.online) {
            const res = await ApiClient.compressPdf(builtBytes, finalFileName);
            finalBytes = res.bytes && res.bytes.length < origSize ? res.bytes : builtBytes;
          } else {
            finalBytes = await PdfHandler.compressPdfInBrowser(builtBytes);
          }
        } catch (_) {
          finalBytes = await PdfHandler.compressPdfInBrowser(builtBytes);
        }

        triggerBlobDownload(finalBytes, finalFileName);
        const pct = Math.round((1 - finalBytes.length / Math.max(origSize, 1)) * 100);
        if (pct >= 1) {
          showToast(
            tr("toastCompressedDownloaded", {
              name: finalFileName,
              orig: formatBytes(origSize),
              comp: formatBytes(finalBytes.length),
              pct,
            }),
            "success"
          );
        } else {
          showToast(
            tr("toastCompressedAlreadyOptimal", {
              name: finalFileName,
              comp: formatBytes(finalBytes.length),
            }),
            "success"
          );
        }
        return;
      }

      triggerBlobDownload(builtBytes, finalFileName);
      showToast(tr("toastDownloaded", { name: finalFileName }), "success");
    } catch (err) {
      console.error("PDF export hatası:", err);
      showToast(doPrint ? tr("toastPrintErr") : tr("toastExportErr"), "error");
    } finally {
      hideLoading();
    }
  }

  // Olay dinleyicileri
  function bindEvents() {
    els.langToggleBtn.addEventListener("click", toggleLanguage);
    els.themeToggleBtn.addEventListener("click", toggleTheme);
    els.undoBtn.addEventListener("click", undoLastAction);
    els.redoBtn.addEventListener("click", redoLastAction);
    els.logoResetBtn.addEventListener("click", (e) => { e.preventDefault(); if (state.pages.length) clearWorkspace(); });

    // Bölünmüş İndirme Butonu (İndir | ⌄: İndir / Sıkıştır ve İndir / Yazdır)
    els.downloadPdfBtn.addEventListener("click", () => {
      closeAllDropdowns();
      exportPdf(state.pages);
    });
    els.downloadMenuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDropdown(els.downloadMenuPanel);
    });
    els.menuDownloadBtn.addEventListener("click", () => {
      closeAllDropdowns();
      exportPdf(state.pages);
    });
    els.menuCompressDownloadBtn.addEventListener("click", () => {
      closeAllDropdowns();
      exportPdf(state.pages, "", { compress: true });
    });
    els.menuPrintBtn.addEventListener("click", () => {
      closeAllDropdowns();
      exportPdf(state.pages, "", { print: true });
    });

    // Sayfa arası "+" popover seçenekleri
    els.betweenAddDocBtn.addEventListener("click", () => {
      const targetId = state.betweenTargetPageId;
      closeBetweenPopover();
      openFilePicker(targetId);
    });
    els.betweenAddBlankBtn.addEventListener("click", () => {
      const targetId = state.betweenTargetPageId;
      closeBetweenPopover();
      insertBlankPage(targetId);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".dropdown") && !e.target.closest(".between-popover") && !e.target.closest(".between-add-btn")) {
        closeAllDropdowns();
      }
    });

    // Görünüm modu ve sol kenar panel aç/kapa şeridi
    els.normalModeBtn.addEventListener("click", () => setViewMode("normal"));
    els.gridModeBtn.addEventListener("click", () => setViewMode("grid"));
    els.sidebarEdgeToggle.addEventListener("click", toggleSidebar);

    // Izgara Tüm Sayfaları Sola / Sağa Döndür
    els.gridRotateAllLeftBtn.addEventListener("click", () => {
      if (!state.pages.length) return;
      pushUndoSnapshot();
      state.pages.forEach((p) => rotatePage(p.id, true, -90));
      showToast(tr("toastRotatedAllLeft"));
    });
    els.gridRotateAllRightBtn.addEventListener("click", () => {
      if (!state.pages.length) return;
      pushUndoSnapshot();
      state.pages.forEach((p) => rotatePage(p.id, true, 90));
      showToast(tr("toastRotatedAllRight"));
    });

    // Düzenleme araçları
    els.toolAddTextBtn.addEventListener("click", () => {
      AnnotationsEngine.setTool(AnnotationsEngine.getTool() === "text" ? "select" : "text");
    });

    // Draw dropdown (Pencil / Highlighter / Eraser)
    els.toolDrawBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleDropdown(els.drawMenuPanel); });
    els.drawMenuPanel.querySelectorAll("[data-draw-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.drawMode;
        closeAllDropdowns();
        AnnotationsEngine.setTool(`draw-${mode}`);
      });
    });

    // Text Markup dropdown (Highlight / Underline / Strikethrough / Squiggle)
    els.toolMarkupBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleDropdown(els.markupMenuPanel); });
    els.markupMenuPanel.querySelectorAll("[data-markup-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.markupKind;
        closeAllDropdowns();
        AnnotationsEngine.setTool(`markup-${kind}`);
      });
    });

    // Shape dropdown (7 şekil + konuşma balonu)
    els.toolShapeBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleDropdown(els.shapeMenuPanel); });
    els.shapeMenuPanel.querySelectorAll("[data-shape-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.shapeKind;
        closeAllDropdowns();
        AnnotationsEngine.setTool(`shape-${kind}`);
      });
    });

    // Redact
    els.toolRedactBtn.addEventListener("click", () => {
      AnnotationsEngine.setTool(AnnotationsEngine.getTool() === "redact" ? "select" : "redact");
    });

    // Add Image
    els.toolImageBtn.addEventListener("click", () => {
      if (!state.activePageId) return;
      els.overlayImageInput.dataset.mode = "add";
      els.overlayImageInput.value = "";
      els.overlayImageInput.click();
    });
    els.overlayImageInput.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (els.overlayImageInput.dataset.mode === "replace") {
        AnnotationsEngine.replaceImageOnSelected(file);
      } else if (state.activePageId) {
        AnnotationsEngine.addImageToPage(state.activePageId, file);
      }
    });

    // Yüzen Çizim Ayar Çubuğu (Renk / Kalınlık / Opaklık / Bitti)
    els.drawColorInput.addEventListener("input", () => {
      els.drawColorSwatch.style.background = els.drawColorInput.value;
      AnnotationsEngine.updateDrawOptions({ color: els.drawColorInput.value });
    });
    els.drawSizeInput.addEventListener("input", () => {
      const n = Math.min(Math.max(Number(els.drawSizeInput.value || 4), 1), 48);
      AnnotationsEngine.updateDrawOptions({ strokeWidth: n });
    });
    els.drawOpacityInput.addEventListener("input", () => {
      const n = Math.min(Math.max(Number(els.drawOpacityInput.value || 100), 10), 100);
      AnnotationsEngine.updateDrawOptions({ opacity: n / 100 });
    });
    els.exitToolModeBtn.addEventListener("click", () => AnnotationsEngine.setTool("select"));

    // Watermark Paneli
    els.toolWatermarkBtn.addEventListener("click", openWatermarkPanel);
    els.closeWmPanelBtn.addEventListener("click", () => els.watermarkPanel.classList.add("hidden"));
    els.watermarkPanel.addEventListener("click", (e) => {
      if (e.target === els.watermarkPanel) els.watermarkPanel.classList.add("hidden");
    });
    document.querySelectorAll(".wm-tab").forEach((tab) => {
      tab.addEventListener("click", () => setWatermarkModalTab(tab.dataset.wmType));
    });
    els.chooseWmImageBtn.addEventListener("click", () => {
      els.watermarkImageInput.value = "";
      els.watermarkImageInput.click();
    });
    els.watermarkImageInput.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.wmDraftImageDataUrl = reader.result;
        els.wmImgPreview.src = reader.result;
        els.wmImgPreviewBox.classList.remove("hidden");
      };
      reader.readAsDataURL(f);
    });
    els.wmAngleRange.addEventListener("input", () => { els.wmAngleVal.textContent = `${els.wmAngleRange.value}°`; });
    els.wmOpacityRange.addEventListener("input", () => { els.wmOpacityVal.textContent = `${els.wmOpacityRange.value}%`; });
    els.wmImgScaleRange.addEventListener("input", () => { els.wmImgScaleVal.textContent = `${els.wmImgScaleRange.value}%`; });
    els.applyWmBtn.addEventListener("click", applyWatermarkFromPanel);
    els.removeWmBtn.addEventListener("click", () => {
      AnnotationsEngine.setWatermarkConfig({ enabled: false });
      els.watermarkPanel.classList.add("hidden");
      showToast(tr("toastWmRemoved"));
    });

    // Dosya seçici & Dropzone
    els.fileInput.addEventListener("change", (e) => { if (e.target.files?.length) handleFiles(e.target.files); });
    els.browseFilesBtn.addEventListener("click", (e) => { e.stopPropagation(); openFilePicker(); });
    els.dropzone.addEventListener("click", () => openFilePicker());
    els.dropzone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openFilePicker(); } });
    ["dragenter", "dragover"].forEach((ev) => els.dropzone.addEventListener(ev, (e) => { e.preventDefault(); els.dropzone.classList.add("drag-active"); }));
    ["dragleave", "drop"].forEach((ev) => els.dropzone.addEventListener(ev, (e) => { e.preventDefault(); els.dropzone.classList.remove("drag-active"); }));
    els.dropzone.addEventListener("drop", (e) => { if (e.dataTransfer?.files.length) handleFiles(e.dataTransfer.files); });
    els.createSamplePdfBtn.addEventListener("click", loadSamplePdf);

    // Global sürükle-bırak
    const isFiles = (e) => Boolean(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));
    window.addEventListener("dragenter", (e) => { if (!state.pages.length || !isFiles(e)) return; e.preventDefault(); globalDragDepth++; els.globalDropOverlay.classList.remove("hidden"); });
    window.addEventListener("dragover", (e) => { if (!state.pages.length || !isFiles(e)) return; e.preventDefault(); });
    window.addEventListener("dragleave", (e) => { if (!state.pages.length || !isFiles(e)) return; globalDragDepth = Math.max(0, globalDragDepth - 1); if (globalDragDepth === 0) els.globalDropOverlay.classList.add("hidden"); });
    window.addEventListener("drop", (e) => { if (!state.pages.length || !isFiles(e)) return; e.preventDefault(); globalDragDepth = 0; els.globalDropOverlay.classList.add("hidden"); if (e.dataTransfer?.files.length) handleFiles(e.dataTransfer.files); });

    // Sayfa & Zoom kontrolleri
    els.prevPageBtn.addEventListener("click", () => navigatePage(-1));
    els.nextPageBtn.addEventListener("click", () => navigatePage(1));

    els.pageJumpInput.addEventListener("focus", () => els.pageJumpInput.select());
    els.pageJumpInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const n = parseInt(els.pageJumpInput.value, 10);
        if (!Number.isNaN(n) && n >= 1 && n <= state.pages.length) jumpToPageById(state.pages[n - 1].id, true);
        else updateViewerIndicators();
        els.pageJumpInput.blur();
      }
    });
    els.pageJumpInput.addEventListener("blur", updateViewerIndicators);

    els.zoomInBtn.addEventListener("click", () => setZoom(state.zoom + 0.18, true));
    els.zoomOutBtn.addEventListener("click", () => setZoom(state.zoom - 0.18, true));
    els.zoomResetBtn.addEventListener("click", () => setZoom(1.0, true));
    els.zoomFitBtn.addEventListener("click", fitPreviewToStage);

    els.previewStage.addEventListener("scroll", handlePreviewScroll, { passive: true });
    els.previewStage.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(state.zoom + (e.deltaY < 0 ? 0.15 : -0.15), false);
    }, { passive: false });

    // Arama
    els.searchToggleBtn.addEventListener("click", () => (state.search.open ? closeSearchBar() : openSearchBar()));
    els.searchCloseBtn.addEventListener("click", closeSearchBar);
    els.searchPrevBtn.addEventListener("click", () => stepSearchMatch(-1));
    els.searchNextBtn.addEventListener("click", () => stepSearchMatch(1));
    let searchDeb = null;
    els.searchInput.addEventListener("input", () => {
      clearTimeout(searchDeb);
      searchDeb = setTimeout(() => runDocumentSearch(els.searchInput.value), 160);
    });
    els.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); stepSearchMatch(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") closeSearchBar();
    });

    // Izgara toplu işlemleri
    els.gridSelectAllBtn.addEventListener("click", () => {
      const all = state.pages.every((p) => p.selected);
      state.pages.forEach((p) => { p.selected = !all; });
      renderGrid();
    });
    els.clearSelectionBtn.addEventListener("click", () => { state.pages.forEach((p) => { p.selected = false; }); renderGrid(); });
    els.batchRotateBtn.addEventListener("click", () => {
      const sel = state.pages.filter((p) => p.selected);
      if (!sel.length) return;
      pushUndoSnapshot();
      sel.forEach((p) => rotatePage(p.id, true));
      showToast(tr("toastBatchRotated", { n: sel.length }));
    });
    els.batchDeleteBtn.addEventListener("click", () => {
      const ids = new Set(state.pages.filter((p) => p.selected).map((p) => p.id));
      if (!ids.size) return;
      pushUndoSnapshot();
      ids.forEach((id) => AnnotationsEngine.deletePageAnnotations(id));
      state.pages = state.pages.filter((p) => !ids.has(p.id));
      refreshEntireWorkspace();
      showToast(tr("toastBatchDeleted", { n: ids.size }));
    });
    els.batchExportBtn.addEventListener("click", () => exportPdf(state.pages.filter((p) => p.selected), "_secili"));

    // Klavye kısayolları
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "1" && state.pages.length > 0 && state.viewMode === "normal") {
        e.preventDefault();
        toggleSidebar();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && state.pages.length > 0) {
        e.preventDefault();
        openSearchBar();
        return;
      }

      if (e.key === "Escape") {
        closeAllDropdowns();
        els.watermarkPanel.classList.add("hidden");
        if (state.search.open) closeSearchBar();
        AnnotationsEngine.selectObject(null);
        AnnotationsEngine.setTool("select");
        return;
      }

      const activeEl = document.activeElement;
      const isEditing =
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable);
      if (isEditing) return;
      if (state.pages.length === 0) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redoLastAction();
        else undoLastAction();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redoLastAction();
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        const selObj = AnnotationsEngine.getSelectedObject();
        if (selObj) {
          e.preventDefault();
          AnnotationsEngine.deleteObject(selObj.id);
          return;
        }
        if (e.key === "Delete" && state.viewMode === "normal") {
          e.preventDefault();
          deletePage(state.activePageId);
        }
        return;
      }

      if (state.viewMode !== "normal") return;
      if (e.key === "ArrowLeft") { e.preventDefault(); navigatePage(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); navigatePage(1); }
      else if (e.key.toLowerCase() === "r" && !e.ctrlKey) { e.preventDefault(); rotatePage(state.activePageId); }
      else if (e.key === "+" || e.key === "=") { e.preventDefault(); setZoom(state.zoom + 0.15, true); }
      else if (e.key === "-") { e.preventDefault(); setZoom(state.zoom - 0.15, true); }
      else if (e.key === "0") { e.preventDefault(); setZoom(1.0, true); }
    });
  }

  // Yardımcı fonksiyonlar
  function showLoading(title, sub = "") {
    els.loadingTitle.textContent = title;
    els.loadingSubtitle.textContent = sub;
    els.loadingOverlay.classList.remove("hidden");
  }

  function updateLoading(title, sub = "") {
    els.loadingTitle.textContent = title;
    els.loadingSubtitle.textContent = sub;
  }

  function hideLoading() {
    els.loadingOverlay.classList.add("hidden");
  }

  function showToast(msg, type = "info") {
    while (els.toastContainer.children.length >= 3) els.toastContainer.firstElementChild.remove();
    const t = document.createElement("div");
    t.className = `toast ${type}`;
    t.textContent = msg;
    els.toastContainer.appendChild(t);
    setTimeout(() => { t.classList.add("fade-out"); setTimeout(() => t.remove(), 240); }, 2600);
  }
});
