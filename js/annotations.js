/**
 * TinyPDF LITE v1.1 — İnteraktif Düzenleme ve Filigran Motoru (annotations.js)
 * ---------------------------------------------------------------------------
 * Tarayıcı içi 7 düzenleme aracını yönetir:
 *   1. Metin Ekle       (satır içi düzenleme, font, boyut, renk, dolgu, kalın, hizalama)
 *   2. Çiz              (Kalem / Fosforlu Kalem / Silgi — taşınabilir vektör nesne)
 *   3. Metin İşaretleme (Vurgula / Altını Çiz / Üstünü Çiz / Dalgalı Çizgi; tekrar çizimde kalınlaşmaz)
 *   4. Şekil            (Dikdörtgen, Daire, Konuşma Balonu, Onay, Çarpı, Çizgi, Ok)
 *   5. Karala           (düzenlerken üzerine gelince önizler, çıktıda kalıcı siyah basar)
 *   6. Resim Ekle       (taşı, boyutlandır, döndür, opaklık, değiştir, çoğalt, sil)
 *   7. Filigran         (Metin veya Logo — Merkez, Köşe veya Çapraz Döşeme)
 *
 * Çıktı ve küçük resim (Izgara / Sol Panel) önizlemelerini iki katmana ayırır:
 *   - multiply katmanı: vurgulamalar (BlendMode.Multiply ile siyah metin hep net kalır)
 *   - normal katman   : metin, çizgi, şekil, karalama, resim ve filigran
 */

const AnnotationsEngine = (() => {
  let annotations = [];
  let selectedId = null;
  let activeTool = "select"; // 'select' | 'text' | 'draw-*' | 'markup-*' | 'shape-*' | 'redact'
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
  // Her görsel değişiklikte artırılır; Izgara ve Sol Panel mini katman önbelleğini tazelemek için kullanılır.
  let overlayVersion = 0;
  const miniOverlayCache = new Map();

  function bumpOverlayVersion() {
    overlayVersion++;
    miniOverlayCache.clear();
  }

  function notifyVisualChange() {
    bumpOverlayVersion();
    hooks.onStateChanged();
  }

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
    // sahneye veya başka herhangi bir yere — tıklandığında seçimi kaldır.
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

  // Durum yönetimi (undo / klonlama)
  function getSnapshot() {
    return {
      annotations: annotations.map((a) => ({
        ...a,
        points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
        rects: a.rects ? a.rects.map((r) => ({ ...r })) : undefined,
      })),
      watermark: { ...watermark },
    };
  }

  function restoreSnapshot(snap) {
    if (!snap) return;
    annotations = (snap.annotations || []).map((a) => ({
      ...a,
      points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
      rects: a.rects ? a.rects.map((r) => ({ ...r })) : undefined,
    }));
    watermark = snap.watermark ? { ...snap.watermark } : watermark;
    selectedId = null;
    hidePropBar();
    bumpOverlayVersion();
    rerenderAllPages();
    hooks.onStateChanged();
  }

  function clearAll() {
    annotations = [];
    selectedId = null;
    watermark.enabled = false;
    bumpOverlayVersion();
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
        rects: a.rects ? a.rects.map((r) => ({ ...r })) : undefined,
      });
    });
    if (src.length) bumpOverlayVersion();
  }

  function deletePageAnnotations(pageId) {
    const before = annotations.length;
    annotations = annotations.filter((a) => a.pageId !== pageId);
    if (selectedId && !annotations.some((a) => a.id === selectedId)) {
      selectedId = null;
      hidePropBar();
    }
    if (annotations.length !== before) bumpOverlayVersion();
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
    bumpOverlayVersion();
    renderAllWatermarks();
    hooks.onStateChanged();
  }

  // Aktif araç ve çizim ayarları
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
    } else if (activeTool === "markup-highlight") {
      drawOpts.color = "#facc15";
      drawOpts.strokeWidth = 2;
      drawOpts.opacity = 0.38;
    } else if (activeTool === "markup-underline") {
      drawOpts.color = "#2563eb";
      drawOpts.strokeWidth = 2;
      drawOpts.opacity = 1.0;
    } else if (activeTool === "markup-strikethrough" || activeTool === "markup-squiggle") {
      drawOpts.color = "#e5322d";
      drawOpts.strokeWidth = 2;
      drawOpts.opacity = 1.0;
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
    const isMarkup = activeTool.startsWith("markup-");
    const isTextPlace = activeTool === "text";
    const isEraser = activeTool === "draw-eraser";

    stack.querySelectorAll(".preview-page-item").forEach((slot) => {
      const layer = slot.querySelector(".annotation-layer");
      const tl = slot.querySelector(".textLayer");
      const hasText = Boolean(tl && tl.children.length > 0);
      if (layer) {
        layer.classList.toggle("drawing-active", isDrawing || (isMarkup && !hasText));
        layer.classList.toggle("text-place-active", isTextPlace);
        layer.classList.toggle("eraser-active", isEraser);
        layer.classList.toggle("markup-text-mode", isMarkup && hasText);
      }
      if (tl) {
        tl.classList.toggle("disabled-for-tool", activeTool !== "select" && !(isMarkup && hasText));
      }
    });
  }

  // Dönmüş sayfa koordinat dönüşümü
  function getPageRotation(pageId) {
    const p = hooks.getPageById(pageId);
    return p ? (p.rotation || 0) % 360 : 0;
  }

  // Fare koordinatını, sayfa 90/180/270° dönmüş olsa bile döndürülmemiş [0..1] sayfa koordinatına çevirir.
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

  // Sayfa katmanı bağlama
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

      // 1) Add Text — tıklanan yere "Insert text here" kutusu ekle ve doğrudan yazmaya aç.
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
        bumpOverlayVersion();
        setTool("select");
        renderPageAnnotations(slotEl, pageId);
        selectObject(obj.id, true); // Anında metin düzenleme modunda aç!
        hooks.onStateChanged();
        return;
      }

      // 2) Serbest Çizim (Kalem / Fosforlu Kalem)
      if (activeTool === "draw-pencil" || activeTool === "draw-highlighter") {
        e.preventDefault();
        e.stopPropagation();
        startFreehandDraw(layer, slotEl, pageId, startPt, rot);
        return;
      }

      // 3) Şekil (Shape), Karala (Redact) veya metinsiz/taranmış sayfada İşaretleme (Markup) — sürükleyerek çiz.
      if (activeTool.startsWith("shape-") || activeTool === "redact" || activeTool.startsWith("markup-")) {
        e.preventDefault();
        e.stopPropagation();
        startDragBoxTool(layer, slotEl, pageId, startPt, rot);
      }
    });

    // Seçili metin üzerinde Vurgula / Altını Çiz / Üstünü Çiz / Dalgalı Çizgi (PDF.js TextLayer)
    const rotator = slotEl.querySelector(".preview-canvas-rotator");
    if (rotator) {
      rotator.addEventListener("mouseup", () => {
        if (!activeTool.startsWith("markup-")) return;
        const tl = slotEl.querySelector(".textLayer");
        if (!tl || tl.children.length === 0) return;
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (!tl.contains(range.commonAncestorContainer) && !range.intersectsNode(tl)) return;
        const rot = getPageRotation(pageId);
        const created = createMarkupFromRange(range, layer, pageId, rot, activeTool.replace("markup-", ""));
        if (created) {
          sel.removeAllRanges();
          renderPageAnnotations(slotEl, pageId);
          notifyVisualChange();
        }
      });
    }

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

  // Serbest çizim (kalem ve fosforlu)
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

      // Sıkı sınırlayıcı kutu hesapla (çizim sonrası bağımsız taşınabilir/boyutlandırılabilir nesne).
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
      notifyVisualChange();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // Metin işaretleme (vurgula, altını çiz, üstünü çiz, dalgalı)
  function expandMarkupRectsToPage(anno) {
    const rects = anno.rects && anno.rects.length ? anno.rects : [{ rx: 0, ry: 0, rw: 1, rh: 1 }];
    return rects.map((r) => ({
      x: anno.x + r.rx * anno.w,
      y: anno.y + r.ry * anno.h,
      w: r.rw * anno.w,
      h: r.rh * anno.h,
    }));
  }

  function packPageRectsIntoMarkup(anno, pageRects) {
    const minX = Math.min(...pageRects.map((m) => m.x));
    const minY = Math.min(...pageRects.map((m) => m.y));
    const maxX = Math.max(...pageRects.map((m) => m.x + m.w));
    const maxY = Math.max(...pageRects.map((m) => m.y + m.h));
    const bw = Math.max(maxX - minX, 0.005);
    const bh = Math.max(maxY - minY, 0.005);
    anno.x = minX;
    anno.y = minY;
    anno.w = bw;
    anno.h = bh;
    anno.rects = pageRects.map((m) => ({
      rx: (m.x - minX) / bw,
      ry: (m.y - minY) / bh,
      rw: m.w / bw,
      rh: m.h / bh,
    }));
  }

  function mergeSameLinePageRects(rects) {
    const copy = rects.map((r) => ({ ...r }));
    copy.sort((a, b) => {
      const aMid = a.y + a.h / 2;
      const bMid = b.y + b.h / 2;
      return Math.abs(aMid - bMid) < Math.min(a.h, b.h) * 0.58 ? a.x - b.x : aMid - bMid;
    });
    const merged = [];
    for (const nr of copy) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        Math.abs((prev.y + prev.h / 2) - (nr.y + nr.h / 2)) < Math.max(prev.h, nr.h) * 0.58 &&
        nr.x <= prev.x + prev.w + 0.012
      ) {
        const minX = Math.min(prev.x, nr.x);
        const minY = Math.min(prev.y, nr.y);
        const maxX = Math.max(prev.x + prev.w, nr.x + nr.w);
        const maxY = Math.max(prev.y + prev.h, nr.y + nr.h);
        prev.x = minX;
        prev.y = minY;
        prev.w = maxX - minX;
        prev.h = maxY - minY;
      } else {
        merged.push(nr);
      }
    }
    return merged;
  }

  function subtractHorizontalIntervals(nr, coverIntervals) {
    let segs = [{ start: nr.x, end: nr.x + nr.w }];
    for (const c of coverIntervals) {
      const next = [];
      for (const s of segs) {
        if (c.end <= s.start + 0.002 || c.start >= s.end - 0.002) {
          next.push(s);
        } else {
          if (c.start > s.start + 0.005) next.push({ start: s.start, end: c.start });
          if (c.end < s.end - 0.005) next.push({ start: c.end, end: s.end });
        }
      }
      segs = next;
      if (segs.length === 0) break;
    }
    return segs
      .filter((s) => s.end - s.start >= 0.005)
      .map((s) => ({ x: s.start, y: nr.y, w: s.end - s.start, h: nr.h }));
  }

  /**
   * Altını Çiz, Üstünü Çiz ve Dalgalı Çizgi için akıllı tekilleştirme ve birleştirme:
   * - Tamamen çizili satır tekrar çizilmez (kalınlaşma olmaz).
   * - Aynı renkle çakışan/bitişik parçalar tek çizgide birleşir.
   * - Farklı renkle çakışan kısımlar çıkarılır, üst üste binip kalınlaşmaz.
   */
  function applyNonHighlightMarkup(pageId, markupKind, candidatePageRects) {
    const newColor = drawOpts.color;
    const sameKindAnnos = annotations.filter(
      (a) => a.pageId === pageId && a.type === "markup" && a.markupKind === markupKind
    );

    const expanded = sameKindAnnos.map((anno) => ({
      anno,
      rects: expandMarkupRectsToPage(anno),
    }));

    // Önce hiçbir değişiklik yapmadan neyin yeni/eklenecek olduğunu belirle
    const planMergeTo = new Map(); // primaryAnno -> array of added pageRects
    const planRemoveIds = new Set();
    const freshRects = [];

    for (const nr of candidatePageRects) {
      const nrMid = nr.y + nr.h / 2;
      const sameLineAll = [];
      const sameColorTouching = [];

      for (const item of expanded) {
        if (planRemoveIds.has(item.anno.id)) continue;
        for (const er of item.rects) {
          const erMid = er.y + er.h / 2;
          if (Math.abs(erMid - nrMid) < Math.max(er.h, nr.h) * 0.60) {
            sameLineAll.push({ anno: item.anno, rect: er });
            if (
              item.anno.color === newColor &&
              nr.x <= er.x + er.w + 0.01 &&
              nr.x + nr.w >= er.x - 0.01
            ) {
              sameColorTouching.push(item);
            }
          }
        }
      }

      // 1) Aynı satırda zaten tamamen kaplayan bir çizgi varsa hiçbir şey ekleme
      const alreadyCovered = sameLineAll.some(
        (e) => e.rect.x <= nr.x + 0.004 && e.rect.x + e.rect.w >= nr.x + nr.w - 0.004
      );
      if (alreadyCovered) continue;

      // 2) Farklı renkte çakışan bölümleri çıkar (çizgiler üst üste binip kalınlaşmasın)
      const diffColorIntervals = sameLineAll
        .filter((e) => e.anno.color !== newColor)
        .map((e) => ({ start: e.rect.x, end: e.rect.x + e.rect.w }));
      const uncoveredSegments = diffColorIntervals.length
        ? subtractHorizontalIntervals(nr, diffColorIntervals)
        : [nr];
      if (uncoveredSegments.length === 0) continue;

      // 3) Aynı renkten dokunan/çakışan çizgi varsa ona ekle ve köprü kurulanları birleştir
      const uniqueTouching = Array.from(new Set(sameColorTouching)).filter(
        (item) => !planRemoveIds.has(item.anno.id)
      );
      if (uniqueTouching.length > 0 && diffColorIntervals.length === 0) {
        const primary = uniqueTouching[0];
        if (!planMergeTo.has(primary)) planMergeTo.set(primary, []);
        planMergeTo.get(primary).push(...uncoveredSegments);
        for (let i = 1; i < uniqueTouching.length; i++) {
          const sec = uniqueTouching[i];
          planMergeTo.get(primary).push(...sec.rects);
          planRemoveIds.add(sec.anno.id);
        }
      } else {
        freshRects.push(...uncoveredSegments);
      }
    }

    if (planMergeTo.size === 0 && planRemoveIds.size === 0 && freshRects.length === 0) {
      return null;
    }

    hooks.onBeforeMutate();
    let resultAnno = null;

    for (const [primary, addedRects] of planMergeTo.entries()) {
      const merged = mergeSameLinePageRects([...primary.rects, ...addedRects]);
      packPageRectsIntoMarkup(primary.anno, merged);
      resultAnno = primary.anno;
    }

    if (planRemoveIds.size > 0) {
      annotations = annotations.filter((a) => !planRemoveIds.has(a.id));
    }

    if (freshRects.length > 0) {
      const mergedFresh = mergeSameLinePageRects(freshRects);
      const obj = {
        id: `anno_${nextId++}`,
        pageId,
        type: "markup",
        markupKind,
        x: 0, y: 0, w: 0.1, h: 0.02,
        rotation: 0,
        color: newColor,
        opacity: 1.0,
        strokeWidth: Math.max(1.5, Math.min(drawOpts.strokeWidth, 8)),
        rects: [],
      };
      packPageRectsIntoMarkup(obj, mergedFresh);
      annotations.push(obj);
      resultAnno = obj;
    }

    bumpOverlayVersion();
    return resultAnno;
  }

  function createMarkupFromRange(range, layer, pageId, rot, markupKind) {
    const rawRects = Array.from(range.getClientRects() || []).filter((r) => r.width >= 2 && r.height >= 2);
    if (rawRects.length === 0) return null;

    const layerRect = layer.getBoundingClientRect();
    const normRects = [];
    for (const r of rawRects) {
      // Sadece bu sayfa sınırları içinde kalan kutucukları al
      if (r.right < layerRect.left || r.left > layerRect.right || r.bottom < layerRect.top || r.top > layerRect.bottom) {
        continue;
      }
      const p1 = clientToLocalNorm(layer, r.left, r.top, rot);
      const p2 = clientToLocalNorm(layer, r.right, r.bottom, rot);
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);
      if (w < 0.002 || h < 0.002) continue;
      normRects.push({ x, y, w, h });
    }
    if (normRects.length === 0) return null;

    const merged = mergeSameLinePageRects(normRects);

    // Altını çiz / Üstünü çiz / Dalgalı çizgi için tekilleştirme & birleştirme
    if (markupKind !== "highlight") {
      return applyNonHighlightMarkup(pageId, markupKind, merged);
    }

    hooks.onBeforeMutate();
    const obj = {
      id: `anno_${nextId++}`,
      pageId,
      type: "markup",
      markupKind,
      x: 0, y: 0, w: 0.1, h: 0.02,
      rotation: 0,
      color: drawOpts.color,
      opacity: drawOpts.opacity,
      strokeWidth: Math.max(1.5, Math.min(drawOpts.strokeWidth, 8)),
      rects: [],
    };
    packPageRectsIntoMarkup(obj, merged);
    annotations.push(obj);
    bumpOverlayVersion();
    return obj;
  }

  function buildMarkupSvgMarkup(obj, pixelW, pixelH) {
    const rects = obj.rects && obj.rects.length ? obj.rects : [{ rx: 0, ry: 0, rw: 1, rh: 1 }];
    const sw = Math.max(1.4, obj.strokeWidth || 2);
    const color = obj.color || (obj.markupKind === "highlight" ? "#facc15" : "#e5322d");
    const op = obj.markupKind === "highlight" ? (obj.opacity ?? 0.38) : 1;
    const vbW = Math.max(10, Math.round(pixelW || 200));
    const vbH = Math.max(10, Math.round(pixelH || 40));

    const parts = rects.map((r) => {
      const rx = r.rx * vbW;
      const ry = r.ry * vbH;
      const rw = Math.max(2, r.rw * vbW);
      const rh = Math.max(2, r.rh * vbH);

      if (obj.markupKind === "highlight") {
        return `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="2" fill="${color}" fill-opacity="${op}" />`;
      }
      if (obj.markupKind === "underline") {
        const y = ry + rh * 0.94;
        return `<line x1="${rx.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(rx + rw).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" />`;
      }
      if (obj.markupKind === "strikethrough") {
        const y = ry + rh * 0.52;
        return `<line x1="${rx.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(rx + rw).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" />`;
      }
      // squiggle (dalgalı çizgi — sabit piksel adımlı düzgün sinüs dalgası)
      const baseY = ry + rh * 0.92;
      const amp = Math.max(1.6, Math.min(2.8, sw * 1.15));
      const step = 4.2;
      let d = `M ${rx.toFixed(1)} ${baseY.toFixed(1)}`;
      let cx = rx;
      let up = true;
      while (cx < rx + rw) {
        const nx = Math.min(cx + step, rx + rw);
        const mx = (cx + nx) / 2;
        const py = baseY + (up ? -amp : amp);
        d += ` Q ${mx.toFixed(1)} ${py.toFixed(1)} ${nx.toFixed(1)} ${baseY.toFixed(1)}`;
        cx = nx;
        up = !up;
      }
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${Math.max(1.2, sw * 0.78).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />`;
    });

    return `<svg class="anno-svg-wrap" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="none">${parts.join("")}</svg>`;
  }

  // Sürükleyerek kutu çizme (şekil, karala, işaretleme)
  function startDragBoxTool(layer, slotEl, pageId, startPt, rot) {
    const isRedact = activeTool === "redact";
    const isMarkup = activeTool.startsWith("markup-");
    const shapeKind = isRedact || isMarkup ? null : activeTool.replace("shape-", "");
    const markupKind = isMarkup ? activeTool.replace("markup-", "") : null;

    const preview = document.createElement("div");
    preview.style.position = "absolute";
    preview.style.border = isRedact ? "1.5px solid #000" : `2px dashed ${drawOpts.color}`;
    preview.style.background = isRedact
      ? "rgba(0,0,0,0.75)"
      : isMarkup && markupKind === "highlight"
        ? "rgba(250,204,21,0.35)"
        : "rgba(59,130,246,0.08)";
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
        w = isRedact ? 0.28 : isMarkup ? 0.26 : shapeKind === "check" || shapeKind === "cross" ? 0.09 : 0.24;
        h = isRedact ? 0.05 : isMarkup ? 0.032 : shapeKind === "check" || shapeKind === "cross" ? 0.07 : 0.14;
        x = Math.min(Math.max(startPt.x - w / 2, 0.02), 1 - w);
        y = Math.min(Math.max(startPt.y - h / 2, 0.02), 1 - h);
      } else {
        w = Math.max(w, 0.02);
        h = Math.max(h, 0.015);
      }

      if (isMarkup && markupKind !== "highlight") {
        const applied = applyNonHighlightMarkup(pageId, markupKind, [{ x, y, w, h }]);
        setTool("select");
        renderPageAnnotations(slotEl, pageId);
        if (applied) {
          selectObject(applied.id);
          hooks.onStateChanged();
        }
        return;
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
      } else if (isMarkup) {
        obj = {
          id: `anno_${nextId++}`,
          pageId,
          type: "markup",
          markupKind,
          x, y, w, h,
          rotation: 0,
          color: drawOpts.color,
          opacity: drawOpts.opacity,
          strokeWidth: Math.max(1.5, Math.min(drawOpts.strokeWidth, 8)),
          rects: [{ rx: 0, ry: 0, rw: 1, rh: 1 }],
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
      notifyVisualChange();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // Resim ekleme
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
        bumpOverlayVersion();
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
      notifyVisualChange();
      hooks.showToast(tr("toastImgUpdated"), "success");
    };
    reader.readAsDataURL(file);
  }

  // Sayfa nesnelerini çizme
  function rerenderAllPages() {
    const stack = hooks.getPreviewStack();
    if (!stack) return;
    stack.querySelectorAll(".preview-page-item").forEach((slot) => {
      renderPageAnnotations(slot, slot.dataset.pageId);
      renderPageWatermark(slot, slot.dataset.pageId);
    });
  }

  function rerenderObject(obj, markDirty = false) {
    const stack = hooks.getPreviewStack();
    if (stack) {
      const slot = stack.querySelector(`[data-page-id="${obj.pageId}"]`);
      if (slot) renderPageAnnotations(slot, obj.pageId);
    }
    if (markDirty) notifyVisualChange();
  }

  function renderPageAnnotations(slotEl, pageId) {
    const layer = slotEl.querySelector(".annotation-layer");
    if (!layer) return;
    layer.querySelectorAll(".anno-obj").forEach((el) => el.remove());

    const zoom = hooks.getZoom();
    const list = annotations.filter((a) => a.pageId === pageId);

    list.forEach((obj) => {
      const el = document.createElement("div");
      const extraCls =
        obj.type === "markup"
          ? ` markup-${obj.markupKind}`
          : obj.type === "draw" && obj.isHighlighter
            ? " draw-highlighter"
            : "";
      el.className = `anno-obj type-${obj.type}${extraCls}${obj.id === selectedId ? " selected" : ""}`;
      el.dataset.annoId = obj.id;
      el.style.left = `${obj.x * 100}%`;
      el.style.top = `${obj.y * 100}%`;
      el.style.width = `${obj.w * 100}%`;
      el.style.height = `${obj.h * 100}%`;
      if (obj.rotation) el.style.transform = `rotate(${obj.rotation}deg)`;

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
          notifyVisualChange();
        });
        textDiv.addEventListener("blur", () => {
          el.classList.remove("editing-text");
          textDiv.contentEditable = "false";
          notifyVisualChange();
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
            notifyVisualChange();
          });
          label.addEventListener("blur", () => {
            el.classList.remove("editing-text");
            label.contentEditable = "false";
            notifyVisualChange();
          });
          el.appendChild(label);
        }
      } else if (obj.type === "redact") {
        const fill = document.createElement("div");
        fill.className = "anno-redact-fill";
        fill.style.backgroundColor = obj.fillColor || "#000000";
        fill.title = tr("propRedactHint");
        el.appendChild(fill);
      } else if (obj.type === "markup") {
        const layerRect = layer.getBoundingClientRect();
        const pxW = (layerRect.width || 600) * obj.w;
        const pxH = (layerRect.height || 840) * obj.h;
        el.innerHTML = buildMarkupSvgMarkup(obj, pxW, pxH);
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

  // Taşıma, boyutlandırma, döndürme ve metin düzenleme
  function bindObjectInteractions(el, obj, layer, pageId) {
    // Çift tıklama -> metin veya şekil içine yazma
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
          notifyVisualChange();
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
          notifyVisualChange();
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
        if (moved) notifyVisualChange();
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

    // Tüm metni seç (hemen üstüne yazılabilsin).
    const range = document.createRange();
    range.selectNodeContents(editable);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // Seçim ve özellik çubuğu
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
      rects: src.rects ? src.rects.map((r) => ({ ...r })) : undefined,
    };
    annotations.push(clone);
    bumpOverlayVersion();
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
    bumpOverlayVersion();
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
      sel.addEventListener("change", () => { obj.fontFamily = sel.value; rerenderObject(obj, true); });
      propBarEl.appendChild(sel);

      addNumField(obj.fontSize, 8, 96, 2, tr("propFontSize"), (n) => { obj.fontSize = n; rerenderObject(obj, true); });
      addColorSwatch(obj.color, tr("propTextColor"), (c) => { obj.color = c; rerenderObject(obj, true); });

      const bgCirc = addColorSwatch(
        obj.bgColor,
        tr("propBgColor"),
        (c) => { obj.bgColor = c; rerenderObject(obj, true); },
        obj.bgColor === "transparent"
      );
      bgCirc.parentElement.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        obj.bgColor = "transparent";
        bgCirc.classList.add("none-fill");
        rerenderObject(obj, true);
      });

      addSep();
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => {
        obj.opacity = n / 100;
        rerenderObject(obj, true);
      });

      const boldBtn = addActionBtn("<strong>B</strong>", tr("propBold"), obj.bold ? "active" : "", () => {
        obj.bold = !obj.bold;
        boldBtn.classList.toggle("active", obj.bold);
        rerenderObject(obj, true);
      });

      const aligns = ["left", "center", "right"];
      const alignIcons = { left: MINI_ICONS.alignLeft, center: MINI_ICONS.alignCenter, right: MINI_ICONS.alignRight };
      const alignBtn = addActionBtn(alignIcons[obj.align || "left"], tr("propAlign"), "", () => {
        const next = aligns[(aligns.indexOf(obj.align || "left") + 1) % aligns.length];
        obj.align = next;
        alignBtn.innerHTML = alignIcons[next];
        rerenderObject(obj, true);
      });
    }

    // 2) DRAW ÖZELLİKLERİ
    else if (obj.type === "draw") {
      addColorSwatch(obj.color, tr("propStrokeColor"), (c) => { obj.color = c; rerenderObject(obj, true); });
      addSep();
      addNumField(obj.strokeWidth, 1, 48, 1, tr("propStrokeWidth"), (n) => { obj.strokeWidth = n; rerenderObject(obj, true); });
      addSep();
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => { obj.opacity = n / 100; rerenderObject(obj, true); });
    }

    // 3) SHAPE ÖZELLİKLERİ
    else if (obj.type === "shape") {
      addColorSwatch(obj.strokeColor, tr("propStrokeColor"), (c) => { obj.strokeColor = c; rerenderObject(obj, true); });

      if (obj.shapeKind === "rect" || obj.shapeKind === "circle" || obj.shapeKind === "bubble") {
        const fillCirc = addColorSwatch(
          obj.fillColor,
          tr("propFillColor"),
          (c) => { obj.fillColor = c; rerenderObject(obj, true); },
          !obj.fillColor || obj.fillColor === "transparent"
        );
        fillCirc.parentElement.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          obj.fillColor = "transparent";
          fillCirc.classList.add("none-fill");
          rerenderObject(obj, true);
        });
      }

      addSep();
      addNumField(obj.strokeWidth, 1, 24, 1, tr("propStrokeWidth"), (n) => { obj.strokeWidth = n; rerenderObject(obj, true); });
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => { obj.opacity = n / 100; rerenderObject(obj, true); });

      if (obj.shapeKind === "rect" || obj.shapeKind === "circle" || obj.shapeKind === "bubble") {
        addSep();
        addActionBtn(`<span>${tr("propEditInside")}</span>`, tr("propEditInside"), "", () => {
          const el = hooks.getPreviewStack()?.querySelector(`.anno-obj[data-anno-id="${obj.id}"]`);
          if (el) enterInlineTextEdit(el, obj);
        });
        const bBtn = addActionBtn("<strong>B</strong>", tr("propBold"), obj.bold ? "active" : "", () => {
          obj.bold = !obj.bold;
          bBtn.classList.toggle("active", obj.bold);
          rerenderObject(obj, true);
        });
      }
    }

    // 4) REDACT ÖZELLİKLERİ
    else if (obj.type === "redact") {
      addColorSwatch(obj.fillColor || "#000000", tr("propRedactColor"), (c) => { obj.fillColor = c; rerenderObject(obj, true); });
      const hint = document.createElement("span");
      hint.className = "ftb-hint";
      hint.textContent = tr("propRedactHint");
      propBarEl.appendChild(hint);
    }

    // 5) IMAGE ÖZELLİKLERİ
    else if (obj.type === "image") {
      addNumField(Math.round(obj.opacity * 100), 10, 100, 5, tr("propOpacity"), (n) => { obj.opacity = n / 100; rerenderObject(obj, true); });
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

    // 6) MARKUP ÖZELLİKLERİ (Vurgula / Altını Çiz / Üstünü Çiz / Dalgalı Çizgi)
    else if (obj.type === "markup") {
      const styleSel = document.createElement("select");
      styleSel.className = "prop-select";
      styleSel.title = tr("propMarkupStyle");
      [
        ["highlight", tr("markupHighlight")],
        ["underline", tr("markupUnderline")],
        ["strikethrough", tr("markupStrikethrough")],
        ["squiggle", tr("markupSquiggle")],
      ].forEach(([val, label]) => {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = label;
        if (obj.markupKind === val) opt.selected = true;
        styleSel.appendChild(opt);
      });
      styleSel.addEventListener("change", () => {
        obj.markupKind = styleSel.value;
        if (obj.markupKind === "highlight" && (obj.opacity ?? 1) > 0.85) obj.opacity = 0.38;
        if (obj.markupKind !== "highlight") obj.opacity = 1.0;
        rerenderObject(obj, true);
        renderPropBar(obj);
      });
      propBarEl.appendChild(styleSel);
      addColorSwatch(obj.color, tr("propStrokeColor"), (c) => { obj.color = c; rerenderObject(obj, true); });
      addSep();
      if (obj.markupKind === "highlight") {
        addNumField(Math.round((obj.opacity ?? 0.38) * 100), 10, 90, 5, tr("propOpacity"), (n) => {
          obj.opacity = n / 100;
          rerenderObject(obj, true);
        });
      } else {
        addNumField(obj.strokeWidth || 2, 1, 8, 0.5, tr("propStrokeWidth"), (n) => {
          obj.strokeWidth = n;
          rerenderObject(obj, true);
        });
      }
    }

    // Ortak: Çoğalt & Sil
    addSep();
    addActionBtn(MINI_ICONS.dup, tr("actionDuplicate"), "", () => duplicateObject(obj.id));
    addActionBtn(MINI_ICONS.del, `${tr("actionDelete")} (Delete)`, "danger", () => deleteObject(obj.id));
  }

  // Filigran canlı önizleme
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

  // Export ve mini önizleme katmanları
  function isMultiplyAnnotation(obj) {
    return (
      (obj.type === "markup" && obj.markupKind === "highlight") ||
      (obj.type === "draw" && Boolean(obj.isHighlighter))
    );
  }

  function hasPageVisualEdits(pageId) {
    if (shouldApplyWatermarkToPage(pageId)) return true;
    return annotations.some((a) => a.pageId === pageId);
  }

  async function renderOverlayCanvasesForPage(pageId, pageW, pageH, scale) {
    const pageAnns = annotations.filter((a) => a.pageId === pageId);
    const hasWm = shouldApplyWatermarkToPage(pageId);
    if (pageAnns.length === 0 && !hasWm) return null;

    const multiplyAnns = pageAnns.filter(isMultiplyAnnotation);
    const normalAnns = pageAnns.filter((a) => !isMultiplyAnnotation(a));

    // Belge önizlemesindeki A4 uzun kenar (841.89 pt) ölçeğiyle aynı tut.
    const refScale = Math.max(pageW, pageH) / 841.89;
    const logicalW = pageW / refScale;
    const logicalH = pageH / refScale;
    const cw = Math.max(1, Math.round(logicalW * scale));
    const ch = Math.max(1, Math.round(logicalH * scale));

    let mulCanvas = null;
    if (multiplyAnns.length > 0) {
      mulCanvas = document.createElement("canvas");
      mulCanvas.width = cw;
      mulCanvas.height = ch;
      const mctx = mulCanvas.getContext("2d");
      // Beyaz taban = Multiply harmanlama modu için etkisiz birim eleman (1,1,1)
      mctx.fillStyle = "#ffffff";
      mctx.fillRect(0, 0, cw, ch);
      mctx.scale(scale, scale);
      for (const obj of multiplyAnns) {
        await drawAnnotationOnCanvas(mctx, obj, logicalW, logicalH);
      }
    }

    let normCanvas = null;
    if (normalAnns.length > 0 || hasWm) {
      normCanvas = document.createElement("canvas");
      normCanvas.width = cw;
      normCanvas.height = ch;
      const nctx = normCanvas.getContext("2d");
      nctx.scale(scale, scale);
      if (hasWm) {
        await drawWatermarkOnCanvas(nctx, logicalW, logicalH);
      }
      for (const obj of normalAnns) {
        await drawAnnotationOnCanvas(nctx, obj, logicalW, logicalH);
      }
    }

    return { normCanvas, mulCanvas };
  }

  /**
   * PDF İndirme / Yazdırma için 3x HiDPI katman çifti üretir:
   * - multiplyBytes: Vurgulamalar (PDF'e BlendMode.Multiply ile gömülür -> siyah metin net kalır).
   * - normalBytes  : Metin, çizgi, şekil, karalama, resim, filigran (şeffaf PNG)
   */
  async function renderOverlayPngBytesForPage(pageId, pageW, pageH) {
    const res = await renderOverlayCanvasesForPage(pageId, pageW, pageH, 3);
    if (!res) return null;

    let multiplyBytes = null;
    if (res.mulCanvas) {
      const mb = await new Promise((resolve) => res.mulCanvas.toBlob(resolve, "image/png"));
      multiplyBytes = new Uint8Array(await mb.arrayBuffer());
    }

    let normalBytes = null;
    if (res.normCanvas) {
      const nb = await new Promise((resolve) => res.normCanvas.toBlob(resolve, "image/png"));
      normalBytes = new Uint8Array(await nb.arrayBuffer());
    }

    return { multiplyBytes, normalBytes };
  }

  /**
   * Izgara (Grid) ve Sol Küçük Resim (Sidebar) kartları için önbellekli mini katman Data URL'leri.
   */
  async function renderMiniOverlayDataUrls(pageId, pageW, pageH) {
    if (!hasPageVisualEdits(pageId)) return null;
    const key = `${pageId}_${overlayVersion}_${Math.round(pageW)}x${Math.round(pageH)}`;
    if (miniOverlayCache.has(key)) return miniOverlayCache.get(key);

    const res = await renderOverlayCanvasesForPage(pageId, pageW, pageH, 0.55);
    if (!res) return null;

    const out = {
      multiplyUrl: res.mulCanvas ? res.mulCanvas.toDataURL("image/png") : null,
      normalUrl: res.normCanvas ? res.normCanvas.toDataURL("image/png") : null,
    };
    miniOverlayCache.set(key, out);
    return out;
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
      // Export sırasında tam opak siyah/seçili renk.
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
    } else if (obj.type === "markup") {
      const rects = obj.rects && obj.rects.length ? obj.rects : [{ rx: 0, ry: 0, rw: 1, rh: 1 }];
      const color = obj.color || (obj.markupKind === "highlight" ? "#facc15" : "#e5322d");
      const sw = Math.max(1.4, obj.strokeWidth || 2);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (obj.markupKind === "highlight") {
        ctx.globalCompositeOperation = "multiply";
        ctx.globalAlpha = obj.opacity ?? 0.38;
      } else {
        ctx.globalAlpha = 1;
      }
      rects.forEach((r) => {
        const rx = r.rx * bw;
        const ry = r.ry * bh;
        const rw = Math.max(2, r.rw * bw);
        const rh = Math.max(2, r.rh * bh);
        if (obj.markupKind === "highlight") {
          ctx.fillRect(rx, ry, rw, rh);
        } else if (obj.markupKind === "underline") {
          const y = ry + rh * 0.94;
          ctx.lineWidth = sw;
          ctx.beginPath();
          ctx.moveTo(rx, y);
          ctx.lineTo(rx + rw, y);
          ctx.stroke();
        } else if (obj.markupKind === "strikethrough") {
          const y = ry + rh * 0.52;
          ctx.lineWidth = sw;
          ctx.beginPath();
          ctx.moveTo(rx, y);
          ctx.lineTo(rx + rw, y);
          ctx.stroke();
        } else {
          // squiggle
          const baseY = ry + rh * 0.92;
          const amp = Math.max(1.6, Math.min(2.8, sw * 1.15));
          const step = 4.2;
          ctx.lineWidth = Math.max(1.2, sw * 0.78);
          ctx.beginPath();
          ctx.moveTo(rx, baseY);
          let cx = rx;
          let up = true;
          while (cx < rx + rw) {
            const nx = Math.min(cx + step, rx + rw);
            const mx = (cx + nx) / 2;
            ctx.quadraticCurveTo(mx, baseY + (up ? -amp : amp), nx, baseY);
            cx = nx;
            up = !up;
          }
          ctx.stroke();
        }
      });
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
    syncLayerCursors,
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
    hasPageVisualEdits,
    renderMiniOverlayDataUrls,
    renderOverlayPngBytesForPage,
  };
})();
