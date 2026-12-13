/**
 * TinyPDF Lite — İnteraktif Düzenleme & Filigran Motoru (annotations.js)
 * ----------------------------------------------------------------------
 * %100 tarayıcı içi 6 belge düzenleme aracını yönetir:
 *   1. Add Text   (Metin Ekle — satır içi düzenleme, font, boyut, renk, dolgu, kalın, hizalama)
 *   2. Draw       (Kalem / Fosforlu Kalem / Silgi — çizim sonrası taşınabilir, boyutlandırılabilir vektör nesne)
 *   3. Shape      (Dikdörtgen, Daire, Konuşma Balonu, Onay, Çarpı, Çizgi, Ok — içine metin yazılabilir)
 *   4. Redact     (Karala — tam siyah kapatır, fareyle üzerine gelince alttaki metni gösterir)
 *   5. Add Image  (Resim Ekle — taşı, boyutlandır, döndür, opaklık, değiştir, çoğalt, sil)
 *   6. Watermark  (Filigran — Metin veya Logo, Merkez / Köşe / Çapraz Tekrarlı Döşeme)
 *
 * Ayrıca PDF İndir aşamasında tüm eklemeleri ve filigranı 3x HiDPI şeffaf PNG
 * katmanı olarak (Türkçe UTF-8 tam destekli) derler.
 */

const AnnotationsEngine = (() => {
  let annotations = [];
  let selectedId = null;
  let activeTool = "select"; // 'select' | 'text' | 'draw-pencil' | 'draw-highlighter' | 'draw-eraser' | 'shape-*' | 'redact'
  let nextId = 1;

  // Varsayılan çizim / şekil parametreleri
  const drawOpts = {
    color: "#e5322d",
    strokeWidth: 4,
    opacity: 1.0,
  };

  // Filigran yapılandırması (canlı önizleme + PDF export)
  let watermark = {
    enabled: false,
    type: "text",       // 'text' | 'image'
    text: "TASLAK",
    fontSize: 48,
    color: "#64748b",
    bold: true,
    imageDataUrl: null,
    imageScale: 38,     // % genişlik
    layout: "center",   // 'center' | 'tiled' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
    angle: -45,
    opacity: 0.25,
    scope: "all",       // 'all' | 'current'
    targetPageId: null,
  };

  // Dış dünya geri çağrıları (app.js tarafından bağlanır)
  let hooks = {
    getPageById: () => null,
    getActivePageId: () => null,
    getPreviewStack: () => null,
    getZoom: () => 1,
    onStateChanged: () => {},
    onToolChanged: () => {},
    onBeforeMutate: () => {},
    showToast: () => {},
  };

  let propBarEl = null;
  let outsideClickBound = false;

  const tr = (key, vars = null) => (typeof I18n !== "undefined" ? I18n.t(key, vars) : key);

  const MINI_ICONS = {
    rotate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path></svg>`,
    dup: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
    del: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
    alignLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="17" y1="10" x2="3" y2="10"></line><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="14" x2="3" y2="14"></line><line x1="17" y1="18" x2="3" y2="18"></line></svg>`,
    alignCenter: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="10" x2="6" y2="10"></line><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="14" x2="3" y2="14"></line><line x1="18" y1="18" x2="6" y2="18"></line></svg>`,
    alignRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="21" y1="10" x2="7" y2="10"></line><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="14" x2="3" y2="14"></line><line x1="21" y1="18" x2="7" y2="18"></line></svg>`,
  };

  function init(configHooks, selectedPropBarElement) {
    hooks = { ...hooks, ...configHooks };
    propBarEl = selectedPropBarElement;

    // Seçili nesnenin (Metin, Çizim, Şekil, Karala, Resim) dışına — boş PDF alanına,
    // sahneye veya başka herhangi bir yere — tıklandığında seçimi anında kaldır!
    if (!outsideClickBound) {
      outsideClickBound = true;
      document.addEventListener("mousedown", (e) => {
        if (!selectedId) return;
        if (e.target.closest(".anno-obj")) return;
        if (e.target.closest("#selectedPropBar")) return;
        selectObject(null);
      });
    }
  }

  function refreshLanguage() {
    const obj = getSelectedObject();
    if (obj) renderPropBar(obj);
    const stack = hooks.getPreviewStack();
    if (stack) {
      stack.querySelectorAll(".anno-redact-fill").forEach((el) => {
        el.title = tr("propRedactHint");
      });
      stack.querySelectorAll(".anno-rotate-handle").forEach((el) => {
        el.title = tr("batchRotate");
      });
    }
  }

  // ================= DURUM YÖNETİMİ (UNDO / KLONLAMA) =================
  function getSnapshot() {
    return {
      annotations: annotations.map((a) => ({
        ...a,
        points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
      })),
      watermark: { ...watermark },
    };
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    annotations = (snap.annotations || []).map((a) => ({
      ...a,
      points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
    }));
    watermark = snap.watermark ? { ...snap.watermark } : watermark;
    selectedId = null;
    hidePropBar();
    rerenderAllPages();
  }

  function clearAll() {
    annotations = [];
    selectedId = null;
    watermark.enabled = false;
    hidePropBar();
  }

  function clonePageAnnotations(fromPageId, toPageId) {
    const src = annotations.filter((a) => a.pageId === fromPageId);
    src.forEach((a) => {
      annotations.push({
        ...a,
        id: `anno_${nextId++}`,
        pageId: toPageId,
        points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
      });
    });
  }

  function deletePageAnnotations(pageId) {
    annotations = annotations.filter((a) => a.pageId !== pageId);
    if (selectedId && !annotations.some((a) => a.id === selectedId)) {
      selectedId = null;
      hidePropBar();
    }
  }

  function getAnnotationsForPage(pageId) {
    return annotations.filter((a) => a.pageId === pageId);
  }

  function getWatermarkConfig() {
    return { ...watermark };
  }

  function setWatermarkConfig(nextCfg) {
    hooks.onBeforeMutate();
    watermark = { ...watermark, ...nextCfg };
    renderAllWatermarks();
    hooks.onStateChanged();
  }

  // ================= AKTİF ARAÇ & DRAW PARAMETRELERİ =================
  function setTool(tool) {
    activeTool = tool || "select";
    if (activeTool !== "select") {
      selectObject(null);
    }

    if (activeTool === "draw-highlighter") {
      drawOpts.color = "#facc15";
      drawOpts.strokeWidth = 18;
      drawOpts.opacity = 0.42;
    } else if (activeTool === "draw-pencil") {
      if (drawOpts.opacity < 0.6) drawOpts.opacity = 1.0;
      if (drawOpts.strokeWidth > 14) drawOpts.strokeWidth = 4;
      if (drawOpts.color === "#facc15") drawOpts.color = "#e5322d";
    } else if (activeTool.startsWith("shape-")) {
      if (drawOpts.opacity < 0.7) drawOpts.opacity = 1.0;
      if (drawOpts.strokeWidth > 12) drawOpts.strokeWidth = 3;
    }

    syncLayerCursors();
    hooks.onToolChanged(activeTool, { ...drawOpts });
  }

  function getTool() {
    return activeTool;
  }

  function updateDrawOptions(partial) {
    Object.assign(drawOpts, partial);
  }

  function getDrawOptions() {
    return { ...drawOpts };
  }

  function syncLayerCursors() {
    const stack = hooks.getPreviewStack();
    if (!stack) return;
    const isDrawing =
      activeTool === "draw-pencil" ||
      activeTool === "draw-highlighter" ||
      activeTool.startsWith("shape-") ||
      activeTool === "redact";
    const isTextPlace = activeTool === "text";
    const isEraser = activeTool === "draw-eraser";

    stack.querySelectorAll(".annotation-layer").forEach((layer) => {
      layer.classList.toggle("drawing-active", isDrawing);
      layer.classList.toggle("text-place-active", isTextPlace);
      layer.classList.toggle("eraser-active", isEraser);
    });

    stack.querySelectorAll(".textLayer").forEach((tl) => {
      tl.classList.toggle("disabled-for-tool", activeTool !== "select");
    });
  }

  // ================= DÖNMÜŞ SAYFA KOORDİNAT DÖNÜŞÜMÜ =================
  function getPageRotation(pageId) {
    const p = hooks.getPageById(pageId);
    return p ? (p.rotation || 0) % 360 : 0;
  }

  function clientToLocalNorm(layerEl, clientX, clientY, rot) {
    const r = layerEl.getBoundingClientRect();
    const rx = (clientX - r.left) / Math.max(r.width, 1);
    const ry = (clientY - r.top) / Math.max(r.height, 1);

    let u = rx;
    let v = ry;
    if (rot === 90) {
      u = ry;
      v = 1 - rx;
    } else if (rot === 180) {
      u = 1 - rx;
      v = 1 - ry;
    } else if (rot === 270) {
      u = 1 - ry;
      v = rx;
    }
    return {
      x: Math.min(Math.max(u, 0), 1),
      y: Math.min(Math.max(v, 0), 1),
    };
  }

  function clientDeltaToLocalNorm(layerEl, dxPx, dyPx, rot) {
    const r = layerEl.getBoundingClientRect();
    const sx = dxPx / Math.max(r.width, 1);
    const sy = dyPx / Math.max(r.height, 1);
    if (rot === 90) return { dx: sy, dy: -sx };
    if (rot === 180) return { dx: -sx, dy: -sy };
    if (rot === 270) return { dx: -sy, dy: sx };
    return { dx: sx, dy: sy };
  }

  // ================= SAYFA KATMANI BAĞLAMA (SLOTS) =================
  function attachToPageSlot(slotEl, pageId) {
    const layer = slotEl.querySelector(".annotation-layer");
    if (!layer || layer.dataset.bound === "1") {
      renderPageAnnotations(slotEl, pageId);
      renderPageWatermark(slotEl, pageId);
      return;
    }
    layer.dataset.bound = "1";

    layer.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;

      // Silgi aracı: üzerine tıklanan nesneyi sil
      if (activeTool === "draw-eraser") {
        const hitObj = e.target.closest(".anno-obj");
        if (hitObj) {
          e.preventDefault();
          e.stopPropagation();
          deleteObject(hitObj.dataset.annoId);
        }
        return;
      }

      // Boş alana tıklandıysa
      if (e.target !== layer) return;

      if (activeTool === "select") {
        selectObject(null);
        return;
      }

      const rot = getPageRotation(pageId);
      const startPt = clientToLocalNorm(layer, e.clientX, e.clientY, rot);

      // 1) Add Text — tıklanan yere "Insert text here" kutusu ekle ve doğrudan yazmaya aç!
      if (activeTool === "text") {
        e.preventDefault();
        e.stopPropagation();
        hooks.onBeforeMutate();
        const w = 0.32;
        const h = 0.085;
        const obj = {
          id: `anno_${nextId++}`,
          pageId,
          type: "text",
          x: Math.min(Math.max(startPt.x - 0.02, 0.02), 1 - w),
          y: Math.min(Math.max(startPt.y - 0.02, 0.02), 1 - h),
          w,
          h,
          rotation: 0,
          text: tr("defaultTextInsert"),
          fontFamily: "Inter, Arial, sans-serif",
          fontSize: 24,
          color: "#111827",
          bgColor: "transparent",
          opacity: 1.0,
          bold: false,
          align: "left",
        };
        annotations.push(obj);
        setTool("select");
        renderPageAnnotations(slotEl, pageId);
        selectObject(obj.id, true); // Anında metin düzenleme modunda aç!
        return;
      }

      // 2) Serbest Çizim (Kalem / Fosforlu Kalem)
      if (activeTool === "draw-pencil" || activeTool === "draw-highlighter") {
        e.preventDefault();
        e.stopPropagation();
        startFreehandDraw(layer, slotEl, pageId, startPt, rot);
        return;
      }

      // 3) Şekil (Shape) veya Karala (Redact) — sürükleyerek çiz!
      if (activeTool.startsWith("shape-") || activeTool === "redact") {
        e.preventDefault();
        e.stopPropagation();
        startDragBoxTool(layer, slotEl, pageId, startPt, rot);
      }
    });

    // Silgi sürükleyerek silme
    layer.addEventListener("mousemove", (e) => {
      if (activeTool !== "draw-eraser" || e.buttons !== 1) return;
      const hitObj = e.target.closest(".anno-obj");
      if (hitObj) {
        deleteObject(hitObj.dataset.annoId);
      }
    });

    renderPageAnnotations(slotEl, pageId);
    renderPageWatermark(slotEl, pageId);
    syncLayerCursors();
  }

  // ================= SERBEST ÇİZİM (PENCIL & HIGHLIGHTER) =================
  function startFreehandDraw(layer, slotEl, pageId, startPt, rot) {
    const isHighlighter = activeTool === "draw-highlighter";
    const pts = [startPt];

    const liveSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    liveSvg.setAttribute("class", "live-draw-svg");
    liveSvg.setAttribute("viewBox", "0 0 1000 1000");
    liveSvg.setAttribute("preserveAspectRatio", "none");

    const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    polyline.setAttribute("fill", "none");
    polyline.setAttribute("stroke", drawOpts.color);
    polyline.setAttribute("stroke-width", String(drawOpts.strokeWidth * 1.4));
    polyline.setAttribute("stroke-linecap", "round");
    polyline.setAttribute("stroke-linejoin", "round");
    polyline.setAttribute("stroke-opacity", String(drawOpts.opacity));
    if (isHighlighter) {
      polyline.style.mixBlendMode = "multiply";
    }
    liveSvg.appendChild(polyline);
    layer.appendChild(liveSvg);

    const updatePolyline = () => {
      polyline.setAttribute(
        "points",
        pts.map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`).join(" ")
      );
    };
    updatePolyline();

    const onMove = (me) => {
      const pt = clientToLocalNorm(layer, me.clientX, me.clientY, rot);
      const last = pts[pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0025) {
        pts.push(pt);
        updatePolyline();
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      liveSvg.remove();

      if (pts.length < 2) return;

      // Sıkı sınırlayıcı kutu hesapla (çizim sonrası bağımsız taşınabilir/boyutlandırılabilir nesne!)
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      pts.forEach((p) => {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      });

      const padX = Math.max(0.012, drawOpts.strokeWidth * 0.0018);
      const padY = Math.max(0.01, drawOpts.strokeWidth * 0.0014);
      minX = Math.max(0, minX - padX);
      minY = Math.max(0, minY - padY);
      maxX = Math.min(1, maxX + padX);
      maxY = Math.min(1, maxY + padY);

      const boxW = Math.max(maxX - minX, 0.025);
      const boxH = Math.max(maxY - minY, 0.02);

      const normPts = pts.map((p) => ({
        x: (p.x - minX) / boxW,
        y: (p.y - minY) / boxH,
      }));

      hooks.onBeforeMutate();
      const obj = {
        id: `anno_${nextId++}`,
        pageId,
        type: "draw",
        x: minX,
        y: minY,
        w: boxW,
        h: boxH,
        rotation: 0,
        points: normPts,
        color: drawOpts.color,
        strokeWidth: drawOpts.strokeWidth,
        opacity: drawOpts.opacity,
        isHighlighter,
      };
      annotations.push(obj);
      renderPageAnnotations(slotEl, pageId);
      hooks.onStateChanged();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // ================= ŞEKİL (SHAPE) & KARALA (REDACT) SÜRÜKLEYEREK ÇİZME =================
  function startDragBoxTool(layer, slotEl, pageId, startPt, rot) {
    const isRedact = activeTool === "redact";
    const shapeKind = isRedact ? null : activeTool.replace("shape-", "");

    const preview = document.createElement("div");
    preview.style.position = "absolute";
    preview.style.border = isRedact ? "1.5px solid #000" : `2px dashed ${drawOpts.color}`;
    preview.style.background = isRedact ? "rgba(0,0,0,0.75)" : "rgba(59,130,246,0.08)";
    preview.style.pointerEvents = "none";
    preview.style.zIndex = "12";
    layer.appendChild(preview);

    let endPt = { ...startPt };
    const updatePreview = () => {
      const x = Math.min(startPt.x, endPt.x);
      const y = Math.min(startPt.y, endPt.y);
      const w = Math.abs(endPt.x - startPt.x);
      const h = Math.abs(endPt.y - startPt.y);
      preview.style.left = `${x * 100}%`;
      preview.style.top = `${y * 100}%`;
      preview.style.width = `${w * 100}%`;
      preview.style.height = `${h * 100}%`;
    };
    updatePreview();

    const onMove = (me) => {
      endPt = clientToLocalNorm(layer, me.clientX, me.clientY, rot);
      updatePreview();
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      preview.remove();

      let x = Math.min(startPt.x, endPt.x);
      let y = Math.min(startPt.y, endPt.y);
      let w = Math.abs(endPt.x - startPt.x);
      let h = Math.abs(endPt.y - startPt.y);

      // Eğer kullanıcı sürüklemeden tek tıkladıysa güzel varsayılan boyut oluştur
      if (w < 0.02 && h < 0.02) {
        w = isRedact ? 0.28 : shapeKind === "check" || shapeKind === "cross" ? 0.09 : 0.24;
        h = isRedact ? 0.05 : shapeKind === "check" || shapeKind === "cross" ? 0.07 : 0.14;
        x = Math.min(Math.max(startPt.x - w / 2, 0.02), 1 - w);
        y = Math.min(Math.max(startPt.y - h / 2, 0.02), 1 - h);
      } else {
        w = Math.max(w, 0.03);
        h = Math.max(h, 0.02);
      }

      hooks.onBeforeMutate();
      let obj;
      if (isRedact) {
        obj = {
          id: `anno_${nextId++}`,
          pageId,
          type: "redact",
          x, y, w, h,
          rotation: 0,
          fillColor: "#000000",
          opacity: 1.0,
        };
      } else {
        obj = {
          id: `anno_${nextId++}`,
          pageId,
          type: "shape",
          shapeKind,
          x, y, w, h,
          rotation: 0,
          strokeColor: drawOpts.color,
          fillColor: shapeKind === "bubble" ? "#ffffff" : "transparent",
          strokeWidth: Math.max(2, Math.min(drawOpts.strokeWidth, 14)),
          opacity: drawOpts.opacity,
          text: shapeKind === "bubble" ? tr("defaultBubbleText") : "",
          textColor: "#111827",
          fontSize: 15,
          bold: false,
        };
      }

      annotations.push(obj);
      setTool("select");
      renderPageAnnotations(slotEl, pageId);
      selectObject(obj.id);
      hooks.onStateChanged();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // ================= RESİM EKLEME (ADD IMAGE) =================
  function addImageToPage(pageId, file) {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const probe = new Image();
      probe.onload = () => {
        const aspect = (probe.naturalWidth || 400) / Math.max(probe.naturalHeight || 300, 1);
        const page = hooks.getPageById(pageId);
        const pageAspect = ((page && page.baseWidth) || 595) / Math.max((page && page.baseHeight) || 842, 1);

        let w = 0.36;
        let h = (w * pageAspect) / aspect;
        if (h > 0.45) {
          h = 0.45;
          w = (h * aspect) / pageAspect;
        }

        hooks.onBeforeMutate();
        const obj = {
          id: `anno_${nextId++}`,
          pageId,
          type: "image",
          x: (1 - w) / 2,
          y: Math.max(0.12, (1 - h) / 2 - 0.05),
          w,
          h,
          rotation: 0,
          opacity: 1.0,
          dataUrl,
        };
        annotations.push(obj);
        setTool("select");
        const slot = hooks.getPreviewStack()?.querySelector(`[data-page-id="${pageId}"]`);
        if (slot) renderPageAnnotations(slot, pageId);
        selectObject(obj.id);
        hooks.onStateChanged();
        hooks.showToast(tr("toastImgAdded"), "success");
      };
      probe.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  function replaceImageOnSelected(file) {
    const obj = annotations.find((a) => a.id === selectedId && a.type === "image");
    if (!obj) return;
    const reader = new FileReader();
    reader.onload = () => {
      hooks.onBeforeMutate();
      obj.dataUrl = reader.result;
      rerenderObject(obj);
      hooks.onStateChanged();
      hooks.showToast(tr("toastImgUpdated"), "success");
    };
    reader.readAsDataURL(file);
  }

  // ================= SAYFA NESNELERİNİ RENDER ETME =================
  function rerenderAllPages() {
    const stack = hooks.getPreviewStack();
    if (!stack) return;
    stack.querySelectorAll(".preview-page-item").forEach((slot) => {
      renderPageAnnotations(slot, slot.dataset.pageId);
      renderPageWatermark(slot, slot.dataset.pageId);
    });
  }

  function rerenderObject(obj) {
    const stack = hooks.getPreviewStack();
    if (!stack) return;
    const slot = stack.querySelector(`[data-page-id="${obj.pageId}"]`);
    if (slot) renderPageAnnotations(slot, obj.pageId);
  }

  function renderPageAnnotations(slotEl, pageId) {
    const layer = slotEl.querySelector(".annotation-layer");
    if (!layer) return;
    layer.querySelectorAll(".anno-obj").forEach((el) => el.remove());

    const zoom = hooks.getZoom();
    const list = annotations.filter((a) => a.pageId === pageId);

    list.forEach((obj) => {
      const el = document.createElement("div");
      el.className = `anno-obj type-${obj.type}${obj.id === selectedId ? " selected" : ""}`;
      el.dataset.annoId = obj.id;
      el.style.left = `${obj.x * 100}%`;
      el.style.top = `${obj.y * 100}%`;
      el.style.width = `${obj.w * 100}%`;
      el.style.height = `${obj.h * 100}%`;
      el.style.transform = `rotate(${obj.rotation || 0}deg)`;

      // İçerik oluştur
      if (obj.type === "text") {
        const textDiv = document.createElement("div");
        textDiv.className = "anno-text-content";
        textDiv.textContent = obj.text;
        textDiv.style.fontFamily = obj.fontFamily;
        textDiv.style.fontSize = `${Math.max(8, obj.fontSize * zoom)}px`;
        textDiv.style.color = obj.color;
        textDiv.style.backgroundColor = obj.bgColor === "transparent" ? "transparent" : obj.bgColor;
        textDiv.style.opacity = String(obj.opacity);
        textDiv.style.fontWeight = obj.bold ? "700" : "400";
        textDiv.style.textAlign = obj.align || "left";
        textDiv.addEventListener("input", () => {
          obj.text = textDiv.innerText;
        });
        textDiv.addEventListener("blur", () => {
          el.classList.remove("editing-text");
          textDiv.contentEditable = "false";
        });
        el.appendChild(textDiv);
      } else if (obj.type === "draw") {
        el.innerHTML = buildDrawSvgMarkup(obj);
      } else if (obj.type === "shape") {
        el.innerHTML = buildShapeSvgMarkup(obj);
        if (obj.shapeKind === "rect" || obj.shapeKind === "circle" || obj.shapeKind === "bubble") {
          const label = document.createElement("div");
          label.className = "anno-shape-label";
          label.textContent = obj.text || "";
          label.style.color = obj.textColor || "#111827";
          label.style.fontSize = `${Math.max(8, (obj.fontSize || 15) * zoom)}px`;
          label.style.fontWeight = obj.bold ? "700" : "500";
          if (obj.shapeKind === "bubble") label.style.paddingBottom = "18%";
          label.addEventListener("input", () => {
            obj.text = label.innerText;
          });
          label.addEventListener("blur", () => {
            el.classList.remove("editing-text");
            label.contentEditable = "false";
          });
          el.appendChild(label);
        }
      } else if (obj.type === "redact") {
        const fill = document.createElement("div");
        fill.className = "anno-redact-fill";
        fill.style.backgroundColor = obj.fillColor || "#000000";
        fill.title = tr("propRedactHint");
        el.appendChild(fill);
      } else if (obj.type === "image") {
        const img = document.createElement("img");
        img.className = "anno-img-el";
        img.src = obj.dataUrl;
        img.style.opacity = String(obj.opacity);
        el.appendChild(img);
      }

      // 8 Boyutlandırma Noktası + Döndürme Tutamacı
      ["nw", "n", "ne", "e", "se", "s", "sw", "w"].forEach((dir) => {
        const h = document.createElement("div");
        h.className = `anno-handle ${dir}`;
        h.dataset.handle = dir;
        el.appendChild(h);
      });

      const rotHandle = document.createElement("div");
      rotHandle.className = "anno-rotate-handle";
      rotHandle.title = tr("batchRotate");
      rotHandle.innerHTML = MINI_ICONS.rotate;
      el.appendChild(rotHandle);

      bindObjectInteractions(el, obj, layer, pageId);
      layer.appendChild(el);
    });
  }

  function buildDrawSvgMarkup(obj) {
    const ptsAttr = (obj.points || [])
      .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
      .join(" ");
    const blend = obj.isHighlighter ? 'style="mix-blend-mode:multiply;"' : "";
    const sw = Math.max(1.5, obj.strokeWidth * 1.4);
    return `
      <svg class="anno-svg-wrap" viewBox="0 0 1000 1000" preserveAspectRatio="none" ${blend}>
        <polyline
          points="${ptsAttr}"
          fill="none"
          stroke="${obj.color}"
          stroke-width="${sw}"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-opacity="${obj.opacity}"
          vector-effect="non-scaling-stroke"
        />
      </svg>
    `;
  }

  function buildShapeSvgMarkup(obj) {
    const sc = obj.strokeColor || "#e5322d";
    const fc = obj.fillColor && obj.fillColor !== "transparent" ? obj.fillColor : "none";
    const sw = Math.max(1.5, obj.strokeWidth || 3);
    const op = obj.opacity ?? 1;
    let body = "";

    if (obj.shapeKind === "rect") {
      body = `<rect x="4" y="4" width="92" height="92" rx="3" fill="${fc}" stroke="${sc}" stroke-width="${sw}" vector-effect="non-scaling-stroke" />`;
    } else if (obj.shapeKind === "circle") {
      body = `<ellipse cx="50" cy="50" rx="46" ry="46" fill="${fc}" stroke="${sc}" stroke-width="${sw}" vector-effect="non-scaling-stroke" />`;
    } else if (obj.shapeKind === "bubble") {
      body = `<path d="M 10 8 H 90 A 6 6 0 0 1 96 14 V 68 A 6 6 0 0 1 90 74 H 34 L 16 92 V 74 H 10 A 6 6 0 0 1 4 68 V 14 A 6 6 0 0 1 10 8 Z" fill="${fc}" stroke="${sc}" stroke-width="${sw}" stroke-linejoin="round" vector-effect="non-scaling-stroke" />`;
    } else if (obj.shapeKind === "check") {
      body = `<polyline points="12,55 40,82 88,18" fill="none" stroke="${sc}" stroke-width="${sw + 1.5}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />`;
    } else if (obj.shapeKind === "cross") {
      body = `<line x1="14" y1="14" x2="86" y2="86" stroke="${sc}" stroke-width="${sw + 1}" stroke-linecap="round" vector-effect="non-scaling-stroke" />
              <line x1="86" y1="14" x2="14" y2="86" stroke="${sc}" stroke-width="${sw + 1}" stroke-linecap="round" vector-effect="non-scaling-stroke" />`;
    } else if (obj.shapeKind === "line") {
      body = `<line x1="5" y1="92" x2="95" y2="8" stroke="${sc}" stroke-width="${sw}" stroke-linecap="round" vector-effect="non-scaling-stroke" />`;
    } else if (obj.shapeKind === "arrow") {
      body = `<line x1="8" y1="90" x2="88" y2="12" stroke="${sc}" stroke-width="${sw}" stroke-linecap="round" vector-effect="non-scaling-stroke" />
              <polyline points="56,12 88,12 88,44" fill="none" stroke="${sc}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />`;
    }

    return `<svg class="anno-svg-wrap" viewBox="0 0 100 100" preserveAspectRatio="none" style="opacity:${op};">${body}</svg>`;
  }

  // ================= TAŞIMA, BOYUTLANDIRMA, DÖNDÜRME & SATIR İÇİ METİN =================
  function bindObjectInteractions(el, obj, layer, pageId) {
    // Çift tıklama -> Metin veya Şekil içine yazma!
    el.addEventListener("dblclick", (e) => {
      if (activeTool === "draw-eraser") return;
      e.stopPropagation();
      enterInlineTextEdit(el, obj);
    });

    el.addEventListener("mousedown", (e) => {
      if (activeTool === "draw-eraser") {
        e.preventDefault();
        e.stopPropagation();
        deleteObject(obj.id);
        return;
      }
      if (activeTool !== "select") {
        // Çizim yaparken eski bir nesnenin üstünden geçiyorsa engelleme
        return;
      }

      if (el.classList.contains("editing-text") && !e.target.dataset.handle && !e.target.closest(".anno-rotate-handle")) {
        e.stopPropagation();
        return;
      }

      e.stopPropagation();
      selectObject(obj.id);

      const rot = getPageRotation(pageId);

      // A) Döndürme Tutamacı
      if (e.target.closest(".anno-rotate-handle")) {
        e.preventDefault();
        hooks.onBeforeMutate();
        const boxRect = el.getBoundingClientRect();
        const cx = boxRect.left + boxRect.width / 2;
        const cy = boxRect.top + boxRect.height / 2;
        const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
        const initRot = obj.rotation || 0;

        const onMove = (me) => {
          const curAngle = Math.atan2(me.clientY - cy, me.clientX - cx);
          const deg = Math.round(initRot + ((curAngle - startAngle) * 180) / Math.PI);
          obj.rotation = ((deg % 360) + 360) % 360;
          el.style.transform = `rotate(${obj.rotation}deg)`;
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        return;
      }

      // B) 8 Yönlü Boyutlandırma Tutamacı
      const handleDir = e.target.dataset.handle;
      if (handleDir) {
        e.preventDefault();
        hooks.onBeforeMutate();
        const startX = e.clientX;
        const startY = e.clientY;
        const init = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };

        const onMove = (me) => {
          const { dx, dy } = clientDeltaToLocalNorm(layer, me.clientX - startX, me.clientY - startY, rot);
          let { x, y, w, h } = init;

          if (handleDir.includes("e")) w = Math.max(0.03, Math.min(1 - x, init.w + dx));
          if (handleDir.includes("s")) h = Math.max(0.02, Math.min(1 - y, init.h + dy));
          if (handleDir.includes("w")) {
            const newX = Math.max(0, Math.min(init.x + init.w - 0.03, init.x + dx));
            w = init.w + (init.x - newX);
            x = newX;
          }
          if (handleDir.includes("n")) {
            const newY = Math.max(0, Math.min(init.y + init.h - 0.02, init.y + dy));
            h = init.h + (init.y - newY);
            y = newY;
          }

          obj.x = x; obj.y = y; obj.w = w; obj.h = h;
          el.style.left = `${x * 100}%`;
          el.style.top = `${y * 100}%`;
          el.style.width = `${w * 100}%`;
          el.style.height = `${h * 100}%`;
        };
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
        return;
      }

      // C) Serbest Taşıma (Drag)
      e.preventDefault();
      let moved = false;
      const startX = e.clientX;
      const startY = e.clientY;
      const initX = obj.x;
      const initY = obj.y;

      const onMove = (me) => {
        if (!moved && Math.hypot(me.clientX - startX, me.clientY - startY) > 3) {
          moved = true;
          hooks.onBeforeMutate();
        }
        if (!moved) return;
        const { dx, dy } = clientDeltaToLocalNorm(layer, me.clientX - startX, me.clientY - startY, rot);
        obj.x = Math.min(Math.max(initX + dx, 0), 1 - obj.w);
        obj.y = Math.min(Math.max(initY + dy, 0), 1 - obj.h);
        el.style.left = `${obj.x * 100}%`;
        el.style.top = `${obj.y * 100}%`;
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  function enterInlineTextEdit(el, obj) {
    const editable = el.querySelector(".anno-text-content") || el.querySelector(".anno-shape-label");
    if (!editable) return;
    el.classList.add("editing-text");
    editable.contentEditable = "true";
    editable.focus();

    // Tüm metni seç (hemen üstüne yazılabilsin!)
    const range = document.createRange();
    range.selectNodeContents(editable);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // ================= SEÇİM VE BAĞLAMSAL ÖZELLİK ÇUBUĞU =================
  function selectObject(annoId, openTextImmediately = false) {
    selectedId = annoId;
    const stack = hooks.getPreviewStack();
    if (stack) {
      stack.querySelectorAll(".anno-obj").forEach((el) => {
        const isMatch = el.dataset.annoId === annoId;
        el.classList.toggle("selected", isMatch);
        // Başka bir nesneye geçildiyse veya seçim kaldırıldıysa açık metin düzenlemeyi temiz kapat
        if (!isMatch && el.classList.contains("editing-text")) {
          el.classList.remove("editing-text");
          const editable = el.querySelector(".anno-text-content, .anno-shape-label");
          if (editable) {
            editable.contentEditable = "false";
            if (document.activeElement === editable) editable.blur();
          }
        }
      });
    }

    const obj = annotations.find((a) => a.id === annoId);
    if (!obj) {
      hidePropBar();
      return;
    }

    renderPropBar(obj);

    if (openTextImmediately && stack) {
      const el = stack.querySelector(`.anno-obj[data-anno-id="${obj.id}"]`);
      if (el) enterInlineTextEdit(el, obj);
    }
  }

  function getSelectedObject() {
    return annotations.find((a) => a.id === selectedId) || null;
  }

  function hidePropBar() {
    if (propBarEl) propBarEl.classList.add("hidden");
  }

  function duplicateObject(annoId) {
    const src = annotations.find((a) => a.id === annoId);
    if (!src) return;
    hooks.onBeforeMutate();
    const clone = {
      ...src,
      id: `anno_${nextId++}`,
      x: Math.min(src.x + 0.03, 1 - src.w),
      y: Math.min(src.y + 0.03, 1 - src.h),
      points: src.points ? src.points.map((pt) => ({ ...pt })) : undefined,
    };
    annotations.push(clone);
    rerenderObject(clone);
    selectObject(clone.id);
    hooks.onStateChanged();
  }

  function deleteObject(annoId) {
    const idx = annotations.findIndex((a) => a.id === annoId);
    if (idx < 0) return;
    hooks.onBeforeMutate();
    const pageId = annotations[idx].pageId;
    annotations.splice(idx, 1);
    if (selectedId === annoId) {
      selectedId = null;
      hidePropBar();
    }
    const slot = hooks.getPreviewStack()?.querySelector(`[data-page-id="${pageId}"]`);
    if (slot) renderPageAnnotations(slot, pageId);
    hooks.onStateChanged();
  }

  function renderPropBar(obj) {
    if (!propBarEl) return;
    propBarEl.innerHTML = "";
    propBarEl.classList.remove("hidden");

    const addSep = () => {
      const s = document.createElement("div");
      s.className = "mini-sep";
      propBarEl.appendChild(s);
    };

    const addColorSwatch = (val, title, onChange, isTransparent = false) => {
      const lbl = document.createElement("label");
      lbl.className = "swatch-btn";
      lbl.title = title;
      const inp = document.createElement("input");
      inp.type = "color";
      inp.value = val && val !== "transparent" ? val : "#ffffff";
      const circ = document.createElement("span");
      circ.className = `swatch-circle${isTransparent ? " none-fill" : ""}`;
      if (!isTransparent) circ.style.background = val;
      inp.addEventListener("input", () => {
        circ.classList.remove("none-fill");
        circ.style.background = inp.value;
        onChange(inp.value);
      });
      lbl.appendChild(inp);
      lbl.appendChild(circ);
      propBarEl.appendChild(lbl);
      return circ;
    };

    const addNumField = (val, min, max, step, title, onChange) => {
      const wrap = document.createElement("div");
      wrap.className = "ftb-field";
      wrap.title = title;
      const inp = document.createElement("input");
      inp.type = "number";
      inp.value = String(val);
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.addEventListener("input", () => {
        const n = Number(inp.value);
        if (!Number.isNaN(n)) onChange(Math.min(Math.max(n, min), max));
      });
      wrap.appendChild(inp);
      propBarEl.appendChild(wrap);
    };

    const addActionBtn = (html, title, cls, onClick) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `tool-btn ${cls || ""}`;
      b.title = title;
      b.innerHTML = html;
      b.addEventListener("click", onClick);
      propBarEl.appendChild(b);
      return b;
    };

    // 1) TEXT ÖZELLİKLERİ
    if (obj.type === "text") {
      const sel = document.createElement("select");
      sel.className = "prop-select";
      sel.title = tr("propFont");
      [
        ["Inter, Arial, sans-serif", "Inter / Arial"],
        ["Georgia, serif", "Georgia / Serif"],
        ["'Courier New', monospace", "Courier / Mono"],
      ].forEach(([v, t]) => {
        const o = document.createElement("option");
        o.value = v; o.textContent = t;
        if (obj.fontFamily === v) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener("change", () => { obj.fontFamily = sel.value; rerenderObject(obj); });
      propBarEl.appendChild(sel);

      addNumField(obj.fontSize, 8, 96, 2, tr("propFontSize"), (n) => { obj.fontSize = n; rerenderObject(obj); });
      addColorSwatch(obj.color, tr("propTextColor"), (c) => { obj.color = c; rerenderObject(obj); });

      const bgCirc = addColorSwatch(
        obj.bgColor,
        tr("propBgColor"),
        (c) => { obj.bgColor = c; rerenderObject(obj); },
        obj.bgColor === "transparent"
      );
      bgCirc.parentElement.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        obj.bgColor = "transparent";
        bgCirc.classList.add("none-fill");
        rerenderObject(obj);
      });

      addSep();
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => {
        obj.opacity = n / 100;
        rerenderObject(obj);
      });

      const boldBtn = addActionBtn("<strong>B</strong>", tr("propBold"), obj.bold ? "active" : "", () => {
        obj.bold = !obj.bold;
        boldBtn.classList.toggle("active", obj.bold);
        rerenderObject(obj);
      });

      const aligns = ["left", "center", "right"];
      const alignIcons = { left: MINI_ICONS.alignLeft, center: MINI_ICONS.alignCenter, right: MINI_ICONS.alignRight };
      const alignBtn = addActionBtn(alignIcons[obj.align || "left"], tr("propAlign"), "", () => {
        const next = aligns[(aligns.indexOf(obj.align || "left") + 1) % aligns.length];
        obj.align = next;
        alignBtn.innerHTML = alignIcons[next];
        rerenderObject(obj);
      });
    }

    // 2) DRAW ÖZELLİKLERİ
    else if (obj.type === "draw") {
      addColorSwatch(obj.color, tr("propStrokeColor"), (c) => { obj.color = c; rerenderObject(obj); });
      addSep();
      addNumField(obj.strokeWidth, 1, 48, 1, tr("propStrokeWidth"), (n) => { obj.strokeWidth = n; rerenderObject(obj); });
      addSep();
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => { obj.opacity = n / 100; rerenderObject(obj); });
    }

    // 3) SHAPE ÖZELLİKLERİ
    else if (obj.type === "shape") {
      addColorSwatch(obj.strokeColor, tr("propStrokeColor"), (c) => { obj.strokeColor = c; rerenderObject(obj); });

      if (obj.shapeKind === "rect" || obj.shapeKind === "circle" || obj.shapeKind === "bubble") {
        const fillCirc = addColorSwatch(
          obj.fillColor,
          tr("propFillColor"),
          (c) => { obj.fillColor = c; rerenderObject(obj); },
          !obj.fillColor || obj.fillColor === "transparent"
        );
        fillCirc.parentElement.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          obj.fillColor = "transparent";
          fillCirc.classList.add("none-fill");
          rerenderObject(obj);
        });
      }

      addSep();
      addNumField(obj.strokeWidth, 1, 24, 1, tr("propStrokeWidth"), (n) => { obj.strokeWidth = n; rerenderObject(obj); });
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => { obj.opacity = n / 100; rerenderObject(obj); });

      if (obj.shapeKind === "rect" || obj.shapeKind === "circle" || obj.shapeKind === "bubble") {
        addSep();
        addActionBtn(`<span>${tr("propEditInside")}</span>`, tr("propEditInside"), "", () => {
          const el = hooks.getPreviewStack()?.querySelector(`.anno-obj[data-anno-id="${obj.id}"]`);
          if (el) enterInlineTextEdit(el, obj);
        });
        const bBtn = addActionBtn("<strong>B</strong>", tr("propBold"), obj.bold ? "active" : "", () => {
          obj.bold = !obj.bold;
          bBtn.classList.toggle("active", obj.bold);
          rerenderObject(obj);
        });
      }
    }

    // 4) REDACT ÖZELLİKLERİ
    else if (obj.type === "redact") {
      addColorSwatch(obj.fillColor || "#000000", tr("propRedactColor"), (c) => { obj.fillColor = c; rerenderObject(obj); });
      const hint = document.createElement("span");
      hint.className = "ftb-hint";
      hint.textContent = tr("propRedactHint");
      propBarEl.appendChild(hint);
    }

    // 5) IMAGE ÖZELLİKLERİ
    else if (obj.type === "image") {
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => { obj.opacity = n / 100; rerenderObject(obj); });
      addSep();
      addActionBtn(`<span>${tr("propReplaceImg")}</span>`, tr("propReplaceImg"), "", () => {
        const inp = document.getElementById("overlayImageInput");
        if (inp) {
          inp.dataset.mode = "replace";
          inp.value = "";
          inp.click();
        }
      });
    }

    // Ortak: Çoğalt & Sil
    addSep();
    addActionBtn(MINI_ICONS.dup, tr("actionDuplicate"), "", () => duplicateObject(obj.id));
    addActionBtn(MINI_ICONS.del, `${tr("actionDelete")} (Delete)`, "danger", () => deleteObject(obj.id));
  }

  // ================= FİLİGRAN (WATERMARK) CANLI ÖNİZLEME =================
  function shouldApplyWatermarkToPage(pageId) {
    if (!watermark.enabled) return false;
    if (watermark.type === "text" && !watermark.text.trim()) return false;
    if (watermark.type === "image" && !watermark.imageDataUrl) return false;
    if (watermark.scope === "current") {
      return pageId === watermark.targetPageId || pageId === hooks.getActivePageId();
    }
    return true;
  }

  function renderAllWatermarks() {
    const stack = hooks.getPreviewStack();
    if (!stack) return;
    stack.querySelectorAll(".preview-page-item").forEach((slot) => {
      renderPageWatermark(slot, slot.dataset.pageId);
    });
  }

  function renderPageWatermark(slotEl, pageId) {
    const wmLayer = slotEl.querySelector(".watermark-layer");
    if (!wmLayer) return;
    wmLayer.innerHTML = "";
    if (!shouldApplyWatermarkToPage(pageId)) return;

    const zoom = hooks.getZoom();
    const positions = getWatermarkPositions(watermark.layout);

    positions.forEach(([px, py]) => {
      const item = document.createElement("div");
      item.className = "wm-item";
      item.style.left = `${px * 100}%`;
      item.style.top = `${py * 100}%`;
      item.style.opacity = String(watermark.opacity);
      item.style.transform = `translate(-50%, -50%) rotate(${watermark.angle}deg)`;

      if (watermark.type === "text") {
        item.textContent = watermark.text;
        item.style.color = watermark.color;
        item.style.fontWeight = watermark.bold ? "800" : "500";
        const scaleFactor = watermark.layout === "tiled" ? 0.62 : 1;
        item.style.fontSize = `${Math.max(10, watermark.fontSize * scaleFactor * zoom)}px`;
      } else if (watermark.imageDataUrl) {
        const img = document.createElement("img");
        img.src = watermark.imageDataUrl;
        const wPct = watermark.layout === "tiled" ? watermark.imageScale * 0.55 : watermark.imageScale;
        item.style.width = `${wPct}%`;
        item.appendChild(img);
      }
      wmLayer.appendChild(item);
    });
  }

  function getWatermarkPositions(layout) {
    if (layout === "tiled") {
      const pts = [];
      for (const y of [0.17, 0.5, 0.83]) {
        for (const x of [0.22, 0.5, 0.78]) {
          pts.push([x, y]);
        }
      }
      return pts;
    }
    if (layout === "top-left") return [[0.22, 0.14]];
    if (layout === "top-right") return [[0.78, 0.14]];
    if (layout === "bottom-left") return [[0.22, 0.86]];
    if (layout === "bottom-right") return [[0.78, 0.86]];
    return [[0.5, 0.5]];
  }

  // ================= PDF EXPORT İÇİN 3x HIDPI ŞEFFAF PNG KATMANI =================
  /**
   * Bir sayfanın tüm düzenlemelerini (Text, Draw, Shape, Redact, Image) ve
   * Filigranını 3x çözünürlüklü şeffaf bir PNG olarak üretir.
   * Bu sayede Türkçe UTF-8 metin, konuşma balonları, çizimler ve filigranlar
   * orijinal vektörel PDF üzerine birebir ve sıfır font hatasıyla işlenir!
   */
  async function renderOverlayPngBytesForPage(pageId, pageW, pageH) {
    const pageAnns = annotations.filter((a) => a.pageId === pageId);
    const hasWm = shouldApplyWatermarkToPage(pageId);
    if (pageAnns.length === 0 && !hasWm) return null;

    // Belge önizlemesindeki kanonik A4 uzun kenar (841.89 pt) ölçeğiyle birebir eşleştir;
    // böylece yüksek-DPI taranmış PDF'lerde de metin ve çizim boyutları ekrandakiyle aynı basılır!
    const refScale = Math.max(pageW, pageH) / 841.89;
    const logicalW = pageW / refScale;
    const logicalH = pageH / refScale;

    const scale = 3; // ~216 DPI baskı kalitesi
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(logicalW * scale));
    canvas.height = Math.max(1, Math.round(logicalH * scale));
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);

    // 1) Önce Filigran (metin ve şekillerin altında kalır)
    if (hasWm) {
      await drawWatermarkOnCanvas(ctx, logicalW, logicalH);
    }

    // 2) Ardından tüm kullanıcı eklemeleri
    for (const obj of pageAnns) {
      await drawAnnotationOnCanvas(ctx, obj, logicalW, logicalH);
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  }

  function loadImageEl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function drawWatermarkOnCanvas(ctx, pageW, pageH) {
    const positions = getWatermarkPositions(watermark.layout);
    let wmImg = null;
    if (watermark.type === "image" && watermark.imageDataUrl) {
      wmImg = await loadImageEl(watermark.imageDataUrl);
    }

    positions.forEach(([px, py]) => {
      ctx.save();
      ctx.globalAlpha = watermark.opacity;
      ctx.translate(px * pageW, py * pageH);
      ctx.rotate((watermark.angle * Math.PI) / 180);

      if (watermark.type === "text") {
        const fs = watermark.fontSize * (watermark.layout === "tiled" ? 0.62 : 1);
        ctx.font = `${watermark.bold ? "700" : "400"} ${fs}px Inter, Arial, sans-serif`;
        ctx.fillStyle = watermark.color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(watermark.text, 0, 0);
      } else if (wmImg) {
        const wPct = (watermark.layout === "tiled" ? watermark.imageScale * 0.55 : watermark.imageScale) / 100;
        const drawW = pageW * wPct;
        const drawH = drawW * ((wmImg.naturalHeight || 1) / Math.max(wmImg.naturalWidth || 1, 1));
        ctx.drawImage(wmImg, -drawW / 2, -drawH / 2, drawW, drawH);
      }
      ctx.restore();
    });
  }

  async function drawAnnotationOnCanvas(ctx, obj, pageW, pageH) {
    const bx = obj.x * pageW;
    const by = obj.y * pageH;
    const bw = obj.w * pageW;
    const bh = obj.h * pageH;

    ctx.save();
    ctx.translate(bx + bw / 2, by + bh / 2);
    if (obj.rotation) ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-bw / 2, -bh / 2);
    ctx.globalAlpha = obj.opacity ?? 1;

    if (obj.type === "redact") {
      // Export sırasında tam opak siyah/seçili renk!
      ctx.globalAlpha = 1;
      ctx.fillStyle = obj.fillColor || "#000000";
      ctx.fillRect(0, 0, bw, bh);
    } else if (obj.type === "image" && obj.dataUrl) {
      const img = await loadImageEl(obj.dataUrl);
      ctx.drawImage(img, 0, 0, bw, bh);
    } else if (obj.type === "draw" && obj.points && obj.points.length > 1) {
      if (obj.isHighlighter) ctx.globalCompositeOperation = "multiply";
      ctx.strokeStyle = obj.color;
      ctx.lineWidth = Math.max(1.5, obj.strokeWidth);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      obj.points.forEach((pt, idx) => {
        const x = pt.x * bw;
        const y = pt.y * bh;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    } else if (obj.type === "text") {
      if (obj.bgColor && obj.bgColor !== "transparent") {
        ctx.fillStyle = obj.bgColor;
        ctx.fillRect(0, 0, bw, bh);
      }
      drawWrappedText(ctx, obj.text || "", 4, 4, bw - 8, obj.fontSize, obj.fontFamily, obj.bold, obj.color, obj.align || "left");
    } else if (obj.type === "shape") {
      drawShapeGeometry(ctx, obj, bw, bh);
      if (obj.text && (obj.shapeKind === "rect" || obj.shapeKind === "circle" || obj.shapeKind === "bubble")) {
        const fs = obj.fontSize || 15;
        const textAreaH = obj.shapeKind === "bubble" ? bh * 0.72 : bh;
        drawWrappedText(ctx, obj.text, bw * 0.1, textAreaH * 0.35, bw * 0.8, fs, "Inter, Arial, sans-serif", obj.bold, obj.textColor || "#111827", "center");
      }
    }

    ctx.restore();
  }

  function drawShapeGeometry(ctx, obj, bw, bh) {
    ctx.strokeStyle = obj.strokeColor || "#e5322d";
    ctx.lineWidth = Math.max(1.5, obj.strokeWidth || 3);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const hasFill = obj.fillColor && obj.fillColor !== "transparent";
    if (hasFill) ctx.fillStyle = obj.fillColor;

    if (obj.shapeKind === "rect") {
      if (hasFill) ctx.fillRect(2, 2, bw - 4, bh - 4);
      ctx.strokeRect(2, 2, bw - 4, bh - 4);
    } else if (obj.shapeKind === "circle") {
      ctx.beginPath();
      ctx.ellipse(bw / 2, bh / 2, Math.max(1, bw / 2 - 2), Math.max(1, bh / 2 - 2), 0, 0, Math.PI * 2);
      if (hasFill) ctx.fill();
      ctx.stroke();
    } else if (obj.shapeKind === "bubble") {
      const r = Math.min(bw, bh) * 0.08;
      const bodyH = bh * 0.74;
      ctx.beginPath();
      ctx.moveTo(r + 2, 2);
      ctx.lineTo(bw - r - 2, 2);
      ctx.quadraticCurveTo(bw - 2, 2, bw - 2, r + 2);
      ctx.lineTo(bw - 2, bodyH - r);
      ctx.quadraticCurveTo(bw - 2, bodyH, bw - r - 2, bodyH);
      ctx.lineTo(bw * 0.34, bodyH);
      ctx.lineTo(bw * 0.16, bh - 2);
      ctx.lineTo(bw * 0.16, bodyH);
      ctx.lineTo(r + 2, bodyH);
      ctx.quadraticCurveTo(2, bodyH, 2, bodyH - r);
      ctx.lineTo(2, r + 2);
      ctx.quadraticCurveTo(2, 2, r + 2, 2);
      ctx.closePath();
      if (hasFill) ctx.fill();
      ctx.stroke();
    } else if (obj.shapeKind === "check") {
      ctx.beginPath();
      ctx.moveTo(bw * 0.12, bh * 0.55);
      ctx.lineTo(bw * 0.4, bh * 0.82);
      ctx.lineTo(bw * 0.88, bh * 0.18);
      ctx.stroke();
    } else if (obj.shapeKind === "cross") {
      ctx.beginPath();
      ctx.moveTo(bw * 0.14, bh * 0.14);
      ctx.lineTo(bw * 0.86, bh * 0.86);
      ctx.moveTo(bw * 0.86, bh * 0.14);
      ctx.lineTo(bw * 0.14, bh * 0.86);
      ctx.stroke();
    } else if (obj.shapeKind === "line") {
      ctx.beginPath();
      ctx.moveTo(bw * 0.05, bh * 0.92);
      ctx.lineTo(bw * 0.95, bh * 0.08);
      ctx.stroke();
    } else if (obj.shapeKind === "arrow") {
      ctx.beginPath();
      ctx.moveTo(bw * 0.08, bh * 0.9);
      ctx.lineTo(bw * 0.88, bh * 0.12);
      ctx.moveTo(bw * 0.56, bh * 0.12);
      ctx.lineTo(bw * 0.88, bh * 0.12);
      ctx.lineTo(bw * 0.88, bh * 0.44);
      ctx.stroke();
    }
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, fontSize, fontFamily, bold, color, align) {
    ctx.font = `${bold ? "700" : "400"} ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = color || "#111827";
    ctx.textBaseline = "top";
    ctx.textAlign = align;

    const drawX = align === "center" ? x + maxWidth / 2 : align === "right" ? x + maxWidth : x;
    const lineHeight = fontSize * 1.24;
    let curY = y;

    const paragraphs = String(text).split("\n");
    paragraphs.forEach((para) => {
      const words = para.split(" ");
      let line = "";
      words.forEach((word) => {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          ctx.fillText(line, drawX, curY);
          line = word;
          curY += lineHeight;
        } else {
          line = test;
        }
      });
      ctx.fillText(line, drawX, curY);
      curY += lineHeight;
    });
  }

  return {
    init,
    refreshLanguage,
    getSnapshot,
    restoreSnapshot,
    clearAll,
    clonePageAnnotations,
    deletePageAnnotations,
    getAnnotationsForPage,
    getWatermarkConfig,
    setWatermarkConfig,
    setTool,
    getTool,
    updateDrawOptions,
    getDrawOptions,
    attachToPageSlot,
    rerenderAllPages,
    renderAllWatermarks,
    selectObject,
    getSelectedObject,
    duplicateObject,
    deleteObject,
    addImageToPage,
    replaceImageOnSelected,
    renderOverlayPngBytesForPage,
  };
})();
