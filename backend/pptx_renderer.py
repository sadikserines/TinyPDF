"""
TinyPDF LITE — Yüksek Doğruluklu Çok Platformlu PPTX -> PDF Çizim Motoru
------------------------------------------------------------------------
Harici Office / LibreOffice / tarayıcı olmadan, saf Python (PyMuPDF + Pillow) ile
PowerPoint, Canva ve Google Slides .pptx dosyalarını birebir görsel sadakatle PDF'e çevirir.

Desteklenen OOXML / DrawingML özellikleri:
  - Slayt, Düzen (Layout) ve Asıl (Master) arka planları (düz renk, resim, gradyan)
  - İç içe Grup (<p:grpSp>) koordinat dönüşümleri (ölçekleme, döndürme, flipH/flipV)
  - Canva ve PowerPoint özel geometrileri (<a:custGeom>: moveTo, lnTo, cubicBezTo, quadBezTo, arcTo)
  - Standart şekiller (<a:prstGeom>: rect, roundRect, ellipse, line, triangle, diamond, oklar vb.)
  - Şekil içi resim dolguları (<a:blipFill> + srcRect + fillRect + alphaModFix + svgBlip desteği)
  - Anti-aliased poligon maskeli görsel kırpma ve çok duraklı RGBA doğrusal gradyanlar (<a:gradFill>)
  - Düz renk dolgular, kenarlık çizgileri (<a:ln>), opaklık (<a:alpha>) ve tema renkleri (<a:schemeClr>)
  - PPTX içine gömülü TrueType/EOT fontları otomatik çıkarma + çok platformlu UTF-8 Türkçe font yedeği
  - Seçilebilir ve aranabilir çok paragraflı vektörel PDF metinleri & yerel tablolar (<a:tbl>)
"""

from __future__ import annotations

import io
import math
import os
import struct
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import pymupdf
from PIL import Image, ImageChops, ImageDraw

EMU_PER_PT = 12700.0
EMU_TO_PT = 1.0 / EMU_PER_PT

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "asvg": "http://schemas.microsoft.com/office/drawing/2016/SVG/main",
}

PRESET_COLORS: dict[str, str] = {
    "black": "000000", "white": "FFFFFF", "red": "FF0000", "green": "008000",
    "blue": "0000FF", "yellow": "FFFF00", "cyan": "00FFFF", "magenta": "FF00FF",
    "gray": "808080", "grey": "808080", "silver": "C0C0C0", "navy": "000080",
    "teal": "008080", "purple": "800080", "orange": "FFA500", "pink": "FFC0CB",
    "brown": "A52A2A", "ltGray": "D3D3D3", "dkGray": "A9A9A9",
}


# =========================================================
# 2B AFİN DÖNÜŞÜM MATRİSLERİ: (a, b, c, d, tx, ty)
# (x, y) -> (a*x + c*y + tx, b*x + d*y + ty)
# =========================================================
Mat2D = tuple[float, float, float, float, float, float]
MAT_IDENTITY: Mat2D = (1.0, 0.0, 0.0, 1.0, 0.0, 0.0)


def mat_mul(m1: Mat2D, m2: Mat2D) -> Mat2D:
    a1, b1, c1, d1, tx1, ty1 = m1
    a2, b2, c2, d2, tx2, ty2 = m2
    return (
        a1 * a2 + c1 * b2,
        b1 * a2 + d1 * b2,
        a1 * c2 + c1 * d2,
        b1 * c2 + d1 * d2,
        a1 * tx2 + c1 * ty2 + tx1,
        b1 * tx2 + d1 * ty2 + ty1,
    )


def mat_apply(m: Mat2D, x: float, y: float) -> tuple[float, float]:
    a, b, c, d, tx, ty = m
    return (a * x + c * y + tx, b * x + d * y + ty)


def mat_inv(m: Mat2D) -> Mat2D | None:
    a, b, c, d, tx, ty = m
    det = a * d - b * c
    if abs(det) < 1e-12:
        return None
    ia = d / det
    ib = -b / det
    ic = -c / det
    id_ = a / det
    return (ia, ib, ic, id_, -(ia * tx + ic * ty), -(ib * tx + id_ * ty))


def mat_translate(tx: float, ty: float) -> Mat2D:
    return (1.0, 0.0, 0.0, 1.0, tx, ty)


def mat_scale(sx: float, sy: float) -> Mat2D:
    return (sx, 0.0, 0.0, sy, 0.0, 0.0)


def mat_rotate_cw(deg: float) -> Mat2D:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return (c, s, -s, c, 0.0, 0.0)


def _local_tag(el: ET.Element) -> str:
    return el.tag.rsplit("}", 1)[-1] if "}" in el.tag else el.tag


def _find_child(parent: ET.Element | None, tag: str) -> ET.Element | None:
    if parent is None:
        return None
    for ch in parent:
        if _local_tag(ch) == tag:
            return ch
    return None


def _find_children(parent: ET.Element | None, tag: str) -> list[ET.Element]:
    if parent is None:
        return []
    return [ch for ch in parent if _local_tag(ch) == tag]


def _attr_bool(val: str | None) -> bool:
    return str(val or "").lower() in ("1", "true", "on")


def _attr_float(el: ET.Element | None, name: str, default: float = 0.0) -> float:
    if el is None:
        return default
    raw = el.attrib.get(name)
    if raw is None or raw == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _parse_xfrm(xfrm: ET.Element | None) -> tuple[float, float, float, float, float, bool, bool, float, float, float, float]:
    """(ox, oy, w, h, rot_deg, flip_h, flip_v, ch_ox, ch_oy, ch_w, ch_h) değerlerini pt cinsinden döner."""
    if xfrm is None:
        return (0.0, 0.0, 0.0, 0.0, 0.0, False, False, 0.0, 0.0, 0.0, 0.0)
    off = _find_child(xfrm, "off")
    ext = _find_child(xfrm, "ext")
    ch_off = _find_child(xfrm, "chOff")
    ch_ext = _find_child(xfrm, "chExt")
    ox = _attr_float(off, "x") * EMU_TO_PT
    oy = _attr_float(off, "y") * EMU_TO_PT
    w = _attr_float(ext, "cx") * EMU_TO_PT
    h = _attr_float(ext, "cy") * EMU_TO_PT
    ch_ox = _attr_float(ch_off, "x") * EMU_TO_PT
    ch_oy = _attr_float(ch_off, "y") * EMU_TO_PT
    ch_w = _attr_float(ch_ext, "cx") * EMU_TO_PT
    ch_h = _attr_float(ch_ext, "cy") * EMU_TO_PT
    rot_deg = _attr_float(xfrm, "rot") / 60000.0
    flip_h = _attr_bool(xfrm.attrib.get("flipH"))
    flip_v = _attr_bool(xfrm.attrib.get("flipV"))
    return (ox, oy, w, h, rot_deg, flip_h, flip_v, ch_ox, ch_oy, ch_w, ch_h)


def _shape_local_to_parent(ox: float, oy: float, w: float, h: float, rot_deg: float, flip_h: bool, flip_v: bool) -> Mat2D:
    m = mat_translate(ox + w / 2.0, oy + h / 2.0)
    if abs(rot_deg) > 1e-6:
        m = mat_mul(m, mat_rotate_cw(rot_deg))
    if flip_h or flip_v:
        m = mat_mul(m, mat_scale(-1.0 if flip_h else 1.0, -1.0 if flip_v else 1.0))
    return mat_mul(m, mat_translate(-w / 2.0, -h / 2.0))


# =========================================================
# RENK & TEMA ÇÖZÜMLEYİCİ
# =========================================================
def _hex_to_rgb(hex_str: str) -> tuple[float, float, float]:
    s = hex_str.strip().lstrip("#")
    if len(s) != 6:
        return (0.0, 0.0, 0.0)
    try:
        return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)
    except ValueError:
        return (0.0, 0.0, 0.0)


def _apply_color_modifiers(rgb: tuple[float, float, float], color_el: ET.Element) -> tuple[tuple[float, float, float], float]:
    r, g, b = rgb
    alpha = 1.0
    for ch in color_el:
        tag = _local_tag(ch)
        val = _attr_float(ch, "val", 100000.0) / 100000.0
        if tag == "alpha":
            alpha = max(0.0, min(1.0, val))
        elif tag == "tint":
            r = r + (1.0 - r) * (1.0 - val)
            g = g + (1.0 - g) * (1.0 - val)
            b = b + (1.0 - b) * (1.0 - val)
        elif tag == "shade":
            r *= val
            g *= val
            b *= val
        elif tag == "lumMod":
            r = min(1.0, r * val)
            g = min(1.0, g * val)
            b = min(1.0, b * val)
        elif tag == "lumOff":
            r = max(0.0, min(1.0, r + val))
            g = max(0.0, min(1.0, g + val))
            b = max(0.0, min(1.0, b + val))
    return ((max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b))), alpha)


def _resolve_color_container(container: ET.Element | None, theme_colors: dict[str, tuple[float, float, float]]) -> tuple[tuple[float, float, float], float] | None:
    if container is None:
        return None
    for ch in container:
        tag = _local_tag(ch)
        base_rgb: tuple[float, float, float] | None = None
        if tag == "srgbClr":
            base_rgb = _hex_to_rgb(ch.attrib.get("val", "000000"))
        elif tag == "schemeClr":
            key = ch.attrib.get("val", "")
            base_rgb = theme_colors.get(key)
        elif tag == "sysClr":
            base_rgb = _hex_to_rgb(ch.attrib.get("lastClr", "000000"))
        elif tag == "prstClr":
            base_rgb = _hex_to_rgb(PRESET_COLORS.get(ch.attrib.get("val", ""), "000000"))
        if base_rgb is not None:
            return _apply_color_modifiers(base_rgb, ch)
    return None


def _load_theme_colors(zf: zipfile.ZipFile) -> dict[str, tuple[float, float, float]]:
    colors: dict[str, tuple[float, float, float]] = {
        "dk1": (0.0, 0.0, 0.0),
        "lt1": (1.0, 1.0, 1.0),
        "dk2": (0.12, 0.16, 0.24),
        "lt2": (0.93, 0.94, 0.96),
        "accent1": (0.27, 0.45, 0.77),
        "accent2": (0.93, 0.49, 0.19),
        "accent3": (0.65, 0.65, 0.65),
        "accent4": (1.0, 0.75, 0.0),
        "accent5": (0.36, 0.61, 0.84),
        "accent6": (0.44, 0.68, 0.28),
        "hlink": (0.02, 0.39, 0.76),
        "folHlink": (0.58, 0.33, 0.45),
    }
    theme_candidates = [n for n in zf.namelist() if n.startswith("ppt/theme/theme") and n.endswith(".xml")]
    if theme_candidates:
        try:
            root = ET.fromstring(zf.read(sorted(theme_candidates)[0]))
            for el in root.iter():
                if _local_tag(el) == "clrScheme":
                    for ch in el:
                        name = _local_tag(ch)
                        res = _resolve_color_container(ch, colors)
                        if res is not None:
                            colors[name] = res[0]
                    break
        except Exception:
            pass
    colors["tx1"] = colors["dk1"]
    colors["bg1"] = colors["lt1"]
    colors["tx2"] = colors["dk2"]
    colors["bg2"] = colors["lt2"]
    return colors


# =========================================================
# GÖMÜLÜ & SİSTEM FONT YÖNETİCİSİ
# =========================================================
class FontManager:
    """PPTX içindeki gömülü fontları (EOT / TTF) çıkarır ve sistem UTF-8 yedeklerini yönetir."""

    def __init__(self, zf: zipfile.ZipFile):
        # key -> (font_tag, pymupdf.Font, bytes | None, file_path | None)
        self._embedded: dict[str, tuple[str, pymupdf.Font, bytes]] = {}
        self._system: dict[str, tuple[str, pymupdf.Font, str]] = {}
        self._page_registered: dict[int, set[str]] = {}
        self._load_system_fonts()
        self._load_embedded_fonts(zf)

    def _load_system_fonts(self) -> None:
        candidates = {
            "regular": [
                r"C:\Windows\Fonts\arial.ttf",
                r"C:\Windows\Fonts\segoeui.ttf",
                r"C:\Windows\Fonts\calibri.ttf",
                "/System/Library/Fonts/Supplemental/Arial.ttf",
                "/Library/Fonts/Arial.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            ],
            "bold": [
                r"C:\Windows\Fonts\arialbd.ttf",
                r"C:\Windows\Fonts\segoeuib.ttf",
                r"C:\Windows\Fonts\calibrib.ttf",
                "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
                "/Library/Fonts/Arial Bold.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            ],
            "black": [
                r"C:\Windows\Fonts\ariblk.ttf",
                r"C:\Windows\Fonts\seguibl.ttf",
                r"C:\Windows\Fonts\arialbd.ttf",
                "/System/Library/Fonts/Supplemental/Arial Black.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            ],
            "italic": [
                r"C:\Windows\Fonts\ariali.ttf",
                r"C:\Windows\Fonts\segoeuii.ttf",
                "/System/Library/Fonts/Supplemental/Arial Italic.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf",
            ],
            "bold_italic": [
                r"C:\Windows\Fonts\arialbi.ttf",
                r"C:\Windows\Fonts\segoeuiz.ttf",
                "/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf",
            ],
        }
        for role, paths in candidates.items():
            for p in paths:
                if os.path.exists(p):
                    try:
                        f = pymupdf.Font(fontfile=p)
                        self._system[role] = (f"sys_{role}", f, p)
                        break
                    except Exception:
                        continue

    @staticmethod
    def _extract_ttf_from_fntdata(raw: bytes) -> bytes | None:
        if len(raw) < 36:
            return None
        # Düz TrueType / OpenType imzası
        if raw[:4] in (b"\x00\x01\x00\x00", b"OTTO", b"true", b"ttcf"):
            return raw
        # Microsoft EOT konteyneri (sıkıştırmasız ise son font_sz bayt ham TTF'dir)
        try:
            _eot_sz, font_sz, _ver, flags = struct.unpack_from("<IIII", raw, 0)
            if (flags & 1) == 0 and 256 < font_sz <= len(raw):
                ttf = raw[len(raw) - font_sz :]
                if ttf[:4] in (b"\x00\x01\x00\x00", b"OTTO", b"true", b"ttcf"):
                    return ttf
        except Exception:
            pass
        return None

    def _load_embedded_fonts(self, zf: zipfile.ZipFile) -> None:
        if "ppt/presentation.xml" not in zf.namelist() or "ppt/_rels/presentation.xml.rels" not in zf.namelist():
            return
        try:
            pres = ET.fromstring(zf.read("ppt/presentation.xml"))
            rels = ET.fromstring(zf.read("ppt/_rels/presentation.xml.rels"))
            rmap = {r.attrib.get("Id", ""): r.attrib.get("Target", "") for r in rels}
            idx = 0
            for el in pres.iter():
                if _local_tag(el) != "embeddedFont":
                    continue
                font_el = _find_child(el, "font")
                if font_el is None:
                    continue
                typeface = (font_el.attrib.get("typeface") or "").strip()
                if not typeface:
                    continue
                for variant in ("regular", "bold", "italic", "boldItalic"):
                    v_el = _find_child(el, variant)
                    if v_el is None:
                        continue
                    rid = None
                    for k, v in v_el.attrib.items():
                        if k.endswith("}id"):
                            rid = v
                            break
                    if not rid or rid not in rmap:
                        continue
                    target = rmap[rid].lstrip("/")
                    zpath = target if target.startswith("ppt/") else f"ppt/{target}"
                    if zpath not in zf.namelist():
                        continue
                    ttf = self._extract_ttf_from_fntdata(zf.read(zpath))
                    if not ttf:
                        continue
                    try:
                        fobj = pymupdf.Font(fontbuffer=ttf)
                        idx += 1
                        tag = f"emb_{idx}"
                        key = f"{typeface.lower()}|{variant}"
                        self._embedded[key] = (tag, fobj, ttf)
                        if variant == "regular":
                            self._embedded[typeface.lower()] = (tag, fobj, ttf)
                    except Exception:
                        continue
        except Exception:
            pass

    def _font_covers_text(self, font: pymupdf.Font, text: str) -> bool:
        for ch in text:
            if ord(ch) <= 32:
                continue
            if not font.has_glyph(ord(ch)):
                return False
        return True

    def resolve(self, page: pymupdf.Page, typeface: str, bold: bool, italic: bool, sample_text: str) -> tuple[str, pymupdf.Font]:
        tf_low = (typeface or "").strip().lower()
        variant = "boldItalic" if (bold and italic) else "bold" if bold else "italic" if italic else "regular"

        # 1) PPTX içine gömülü gerçek fontu dene (tüm Türkçe glifleri kapsıyorsa!)
        for key in (f"{tf_low}|{variant}", tf_low):
            if key in self._embedded:
                tag, fobj, buf = self._embedded[key]
                if self._font_covers_text(fobj, sample_text):
                    self._ensure_registered(page, tag, fontbuffer=buf)
                    return tag, fobj

        # 2) Sistem UTF-8 font yedeği (ağırlık & eğik eşleşmesi)
        is_black = any(w in tf_low for w in ("black", "extrabold", "heavy", "fatface", "ultra"))
        is_bold = bold or ("bold" in tf_low) or ("semibold" in tf_low) or ("demi" in tf_low)
        is_italic = italic or ("italic" in tf_low) or ("oblique" in tf_low)

        if is_black and not is_italic and "black" in self._system:
            role = "black"
        elif is_bold and is_italic and "bold_italic" in self._system:
            role = "bold_italic"
        elif is_bold and "bold" in self._system:
            role = "bold"
        elif is_italic and "italic" in self._system:
            role = "italic"
        else:
            role = "regular"

        if role in self._system:
            tag, fobj, fpath = self._system[role]
            self._ensure_registered(page, tag, fontfile=fpath)
            return tag, fobj

        return "helv", pymupdf.Font("helv")

    def _ensure_registered(self, page: pymupdf.Page, tag: str, fontfile: str | None = None, fontbuffer: bytes | None = None) -> None:
        pid = id(page)
        reg = self._page_registered.setdefault(pid, set())
        if tag in reg:
            return
        if fontbuffer is not None:
            page.insert_font(fontname=tag, fontbuffer=fontbuffer)
        elif fontfile is not None:
            page.insert_font(fontname=tag, fontfile=fontfile)
        reg.add(tag)


# =========================================================
# GEOMETRİ & YOL (PATH) ÇÖZÜMLEYİCİ
# =========================================================
PathCmd = tuple  # ('M', x, y) | ('L', x, y) | ('C', x1, y1, x2, y2, x3, y3) | ('Q', x1, y1, x2, y2) | ('Z',)


def _rect_cmds(w: float, h: float) -> list[PathCmd]:
    return [("M", 0.0, 0.0), ("L", w, 0.0), ("L", w, h), ("L", 0.0, h), ("Z",)]


def _ellipse_cmds(w: float, h: float) -> list[PathCmd]:
    rx, ry = w / 2.0, h / 2.0
    cx, cy = rx, ry
    k = 0.552284749831
    kx, ky = rx * k, ry * k
    return [
        ("M", cx + rx, cy),
        ("C", cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
        ("C", cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
        ("C", cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
        ("C", cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
        ("Z",),
    ]


def _round_rect_cmds(w: float, h: float, adj: float = 0.16667) -> list[PathCmd]:
    r = min(w, h) * max(0.0, min(0.5, adj))
    if r <= 0.1:
        return _rect_cmds(w, h)
    k = 0.552284749831 * r
    return [
        ("M", r, 0.0),
        ("L", w - r, 0.0),
        ("C", w - r + k, 0.0, w, r - k, w, r),
        ("L", w, h - r),
        ("C", w, h - r + k, w - r + k, h, w - r, h),
        ("L", r, h),
        ("C", r - k, h, 0.0, h - r + k, 0.0, h - r),
        ("L", 0.0, r),
        ("C", 0.0, r - k, r - k, 0.0, r, 0.0),
        ("Z",),
    ]


def _extract_shape_paths(sp_pr: ET.Element | None, w: float, h: float) -> tuple[list[list[PathCmd]], bool]:
    """
    Şeklin yerel (0..w, 0..h) koordinatlarındaki alt yollarını döner.
    İkinci dönüş değeri is_open_line: yalnızca çizgi (kapalı olmayan) ise True.
    """
    if sp_pr is None:
        return ([_rect_cmds(w, h)], False)

    cust = _find_child(sp_pr, "custGeom")
    if cust is not None:
        path_lst = _find_child(cust, "pathLst")
        subpaths: list[list[PathCmd]] = []
        any_closed = False
        if path_lst is not None:
            for p_el in _find_children(path_lst, "path"):
                pw = _attr_float(p_el, "w", 0.0)
                ph = _attr_float(p_el, "h", 0.0)
                sx = (w / pw) if pw > 0 else EMU_TO_PT
                sy = (h / ph) if ph > 0 else EMU_TO_PT
                cmds: list[PathCmd] = []
                cx, cy = 0.0, 0.0
                for cmd_el in p_el:
                    ctag = _local_tag(cmd_el)
                    if ctag == "moveTo":
                        pt = _find_child(cmd_el, "pt")
                        if pt is not None:
                            cx = _attr_float(pt, "x") * sx
                            cy = _attr_float(pt, "y") * sy
                            cmds.append(("M", cx, cy))
                    elif ctag == "lnTo":
                        pt = _find_child(cmd_el, "pt")
                        if pt is not None:
                            cx = _attr_float(pt, "x") * sx
                            cy = _attr_float(pt, "y") * sy
                            cmds.append(("L", cx, cy))
                    elif ctag == "cubicBezTo":
                        pts = _find_children(cmd_el, "pt")
                        if len(pts) == 3:
                            x1, y1 = _attr_float(pts[0], "x") * sx, _attr_float(pts[0], "y") * sy
                            x2, y2 = _attr_float(pts[1], "x") * sx, _attr_float(pts[1], "y") * sy
                            cx, cy = _attr_float(pts[2], "x") * sx, _attr_float(pts[2], "y") * sy
                            cmds.append(("C", x1, y1, x2, y2, cx, cy))
                    elif ctag == "quadBezTo":
                        pts = _find_children(cmd_el, "pt")
                        if len(pts) == 2:
                            x1, y1 = _attr_float(pts[0], "x") * sx, _attr_float(pts[0], "y") * sy
                            cx, cy = _attr_float(pts[1], "x") * sx, _attr_float(pts[1], "y") * sy
                            cmds.append(("Q", x1, y1, cx, cy))
                    elif ctag == "arcTo":
                        wr = _attr_float(cmd_el, "wR") * sx
                        hr = _attr_float(cmd_el, "hR") * sy
                        st_ang = math.radians(_attr_float(cmd_el, "stAng") / 60000.0)
                        sw_ang = math.radians(_attr_float(cmd_el, "swAng") / 60000.0)
                        acx = cx - wr * math.cos(st_ang)
                        acy = cy - hr * math.sin(st_ang)
                        steps = max(8, int(abs(math.degrees(sw_ang)) / 10) + 1)
                        for i in range(1, steps + 1):
                            ang = st_ang + sw_ang * (i / steps)
                            cx = acx + wr * math.cos(ang)
                            cy = acy + hr * math.sin(ang)
                            cmds.append(("L", cx, cy))
                    elif ctag == "close":
                        cmds.append(("Z",))
                        any_closed = True
                if cmds:
                    subpaths.append(cmds)
        if subpaths:
            return (subpaths, not any_closed)

    prst_el = _find_child(sp_pr, "prstGeom")
    if prst_el is not None:
        prst = prst_el.attrib.get("prst", "rect")
        if prst in ("line", "straightConnector1"):
            return ([[("M", 0.0, 0.0), ("L", w, h)]], True)
        if prst == "ellipse":
            return ([_ellipse_cmds(w, h)], False)
        if prst == "roundRect":
            adj = 0.16667
            av_lst = _find_child(prst_el, "avLst")
            for gd in _find_children(av_lst, "gd"):
                fmla = gd.attrib.get("fmla", "")
                if fmla.startswith("val "):
                    try:
                        adj = float(fmla.split()[1]) / 100000.0
                    except ValueError:
                        pass
            return ([_round_rect_cmds(w, h, adj)], False)
        if prst == "triangle":
            return ([[("M", w / 2.0, 0.0), ("L", w, h), ("L", 0.0, h), ("Z",)]], False)
        if prst == "rtTriangle":
            return ([[("M", 0.0, 0.0), ("L", w, h), ("L", 0.0, h), ("Z",)]], False)
        if prst == "diamond":
            return ([[("M", w / 2.0, 0.0), ("L", w, h / 2.0), ("L", w / 2.0, h), ("L", 0.0, h / 2.0), ("Z",)]], False)
        if prst == "rightArrow":
            return ([[("M", 0.0, h * 0.25), ("L", w * 0.65, h * 0.25), ("L", w * 0.65, 0.0), ("L", w, h * 0.5), ("L", w * 0.65, h), ("L", w * 0.65, h * 0.75), ("L", 0.0, h * 0.75), ("Z",)]], False)
        if prst == "leftArrow":
            return ([[("M", w, h * 0.25), ("L", w * 0.35, h * 0.25), ("L", w * 0.35, 0.0), ("L", 0.0, h * 0.5), ("L", w * 0.35, h), ("L", w * 0.35, h * 0.75), ("L", w, h * 0.75), ("Z",)]], False)

    return ([_rect_cmds(w, h)], False)


def _flatten_subpath(cmds: list[PathCmd], m: Mat2D, bezier_steps: int = 20) -> list[list[tuple[float, float]]]:
    """Bir alt yolu slayt uzayında düzleştirilmiş poligon noktaları listelerine çevirir."""
    polys: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    lx, ly = 0.0, 0.0

    for cmd in cmds:
        op = cmd[0]
        if op == "M":
            if len(cur) >= 2:
                polys.append(cur)
            lx, ly = cmd[1], cmd[2]
            cur = [mat_apply(m, lx, ly)]
        elif op == "L":
            lx, ly = cmd[1], cmd[2]
            cur.append(mat_apply(m, lx, ly))
        elif op == "C":
            x0, y0 = lx, ly
            x1, y1, x2, y2, x3, y3 = cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]
            for i in range(1, bezier_steps + 1):
                t = i / bezier_steps
                u = 1.0 - t
                px = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3
                py = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
                cur.append(mat_apply(m, px, py))
            lx, ly = x3, y3
        elif op == "Q":
            x0, y0 = lx, ly
            x1, y1, x2, y2 = cmd[1], cmd[2], cmd[3], cmd[4]
            for i in range(1, bezier_steps + 1):
                t = i / bezier_steps
                u = 1.0 - t
                px = u * u * x0 + 2 * u * t * x1 + t * t * x2
                py = u * u * y0 + 2 * u * t * y1 + t * t * y2
                cur.append(mat_apply(m, px, py))
            lx, ly = x2, y2
        elif op == "Z":
            if len(cur) >= 2:
                polys.append(cur)
            cur = []
    if len(cur) >= 2:
        polys.append(cur)
    return polys


def _compute_polys_aabb(polys: list[list[tuple[float, float]]], slide_w: float, slide_h: float) -> tuple[float, float, float, float] | None:
    min_x, min_y = float("inf"), float("inf")
    max_x, max_y = float("-inf"), float("-inf")
    for poly in polys:
        for px, py in poly:
            if px < min_x:
                min_x = px
            if py < min_y:
                min_y = py
            if px > max_x:
                max_x = px
            if py > max_y:
                max_y = py
    if not math.isfinite(min_x):
        return None
    ax0 = max(0.0, min_x)
    ay0 = max(0.0, min_y)
    ax1 = min(slide_w, max_x)
    ay1 = min(slide_h, max_y)
    if ax1 - ax0 < 0.5 or ay1 - ay0 < 0.5:
        return None
    return (ax0, ay0, ax1, ay1)


def _is_full_aabb_rect(polys: list[list[tuple[float, float]]], ax0: float, ay0: float, ax1: float, ay1: float) -> bool:
    """Poligon zaten tüm AABB dikdörtgenini eksiksiz kaplıyorsa pahalı maske çizimini atlar."""
    if len(polys) != 1:
        return False
    pts = polys[0]
    # Kapanış noktasını yoksay
    if len(pts) >= 2 and abs(pts[0][0] - pts[-1][0]) < 0.5 and abs(pts[0][1] - pts[-1][1]) < 0.5:
        pts = pts[:-1]
    if len(pts) != 4:
        return False
    xs = sorted(p[0] for p in pts)
    ys = sorted(p[1] for p in pts)
    # 4 köşe de AABB sınırlarına (veya dışına) oturmuş ve eksenel hizalı ise dikdörtgendir
    if abs(xs[0] - xs[1]) < 0.8 and abs(xs[2] - xs[3]) < 0.8 and abs(ys[0] - ys[1]) < 0.8 and abs(ys[2] - ys[3]) < 0.8:
        return xs[0] <= ax0 + 0.8 and xs[3] >= ax1 - 0.8 and ys[0] <= ay0 + 0.8 and ys[3] >= ay1 - 0.8
    return False


def _rasterize_polys_mask(
    polys: list[list[tuple[float, float]]],
    ax0: float,
    ay0: float,
    tile_w: int,
    tile_h: int,
    px_scale: float,
) -> Image.Image:
    """2x süper-örneklemeli (anti-aliased) poligon maskesi üretir (çoklu alt yollarda even-odd destekli)."""
    ss = 2
    mw, mh = max(1, tile_w * ss), max(1, tile_h * ss)
    mask = Image.new("L", (mw, mh), 0)
    valid_polys = [p for p in polys if len(p) >= 3]
    if not valid_polys:
        return Image.new("L", (tile_w, tile_h), 255)

    if len(valid_polys) == 1:
        draw = ImageDraw.Draw(mask)
        pts = [((px - ax0) * px_scale * ss, (py - ay0) * px_scale * ss) for px, py in valid_polys[0]]
        draw.polygon(pts, fill=255)
    else:
        for poly in valid_polys:
            layer = Image.new("L", (mw, mh), 0)
            draw = ImageDraw.Draw(layer)
            pts = [((px - ax0) * px_scale * ss, (py - ay0) * px_scale * ss) for px, py in poly]
            draw.polygon(pts, fill=255)
            mask = ImageChops.difference(mask, layer)

    return mask.resize((tile_w, tile_h), Image.Resampling.LANCZOS)


# =========================================================
# İLİŞKİ & MEDYA YÜKLEYİCİ
# =========================================================
def _parse_part_rels(zf: zipfile.ZipFile, part_path: str) -> dict[str, str]:
    p = Path(part_path)
    rels_path = f"{p.parent.as_posix()}/_rels/{p.name}.rels"
    if rels_path not in zf.namelist():
        return {}
    out: dict[str, str] = {}
    try:
        root = ET.fromstring(zf.read(rels_path))
        base_dir = p.parent
        for r in root:
            rid = r.attrib.get("Id")
            target = r.attrib.get("Target")
            if not rid or not target or r.attrib.get("TargetMode") == "External":
                continue
            resolved = os.path.normpath(os.path.join(base_dir.as_posix(), target)).replace("\\", "/")
            out[rid] = resolved
    except Exception:
        pass
    return out


class SlideRenderer:
    def __init__(self, zf: zipfile.ZipFile, slide_w: float, slide_h: float):
        self.zf = zf
        self.slide_w = slide_w
        self.slide_h = slide_h
        self.theme_colors = _load_theme_colors(zf)
        self.fonts = FontManager(zf)
        self._image_cache: dict[str, Image.Image | None] = {}
        # Keskin HD çıktı + hızlı dönüştürme dengesi (~1440px genişlik)
        self.px_scale = min(1.5, max(1.0, 1440.0 / max(slide_w, 1.0)))

    def _load_pil_image(self, zip_path: str) -> Image.Image | None:
        if zip_path in self._image_cache:
            return self._image_cache[zip_path]
        if zip_path not in self.zf.namelist():
            self._image_cache[zip_path] = None
            return None
        raw = self.zf.read(zip_path)
        ext = Path(zip_path).suffix.lower()
        img: Image.Image | None = None
        try:
            if ext == ".svg":
                sdoc = pymupdf.open(stream=raw, filetype="svg")
                pix = sdoc[0].get_pixmap(dpi=216, alpha=True)
                img = Image.frombytes("RGBA", (pix.width, pix.height), pix.samples)
                sdoc.close()
            else:
                img = Image.open(io.BytesIO(raw)).convert("RGBA")
        except Exception:
            try:
                # Pillow açamazsa PyMuPDF ile dene (ör. WMF/EMF/WebP/SVG)
                mdoc = pymupdf.open(stream=raw, filetype=ext.lstrip(".") or "png")
                pix = mdoc[0].get_pixmap(alpha=True)
                img = Image.frombytes("RGBA", (pix.width, pix.height), pix.samples)
                mdoc.close()
            except Exception:
                img = None
        self._image_cache[zip_path] = img
        return img

    def _get_blip_image_and_alpha(self, blip_fill: ET.Element, rels: dict[str, str]) -> tuple[Image.Image | None, float]:
        blip = _find_child(blip_fill, "blip")
        if blip is None:
            return (None, 1.0)

        alpha_mod = 1.0
        amf = _find_child(blip, "alphaModFix")
        if amf is not None:
            alpha_mod = max(0.0, min(1.0, _attr_float(amf, "amt", 100000.0) / 100000.0))

        rid = None
        for k, v in blip.attrib.items():
            if k.endswith("}embed") or k == "embed":
                rid = v
                break

        # Önce birincil embed (Canva yüksek çözünürlüklü PNG/JPEG yedeği), yoksa svgBlip dene
        img = None
        if rid and rid in rels:
            img = self._load_pil_image(rels[rid])

        if img is None:
            for el in blip.iter():
                if _local_tag(el) == "svgBlip":
                    for k, v in el.attrib.items():
                        if k.endswith("}embed") or k == "embed":
                            if v in rels:
                                img = self._load_pil_image(rels[v])
                                break
                if img is not None:
                    break

        return (img, alpha_mod)

    # ================= DOLGU & KENARLIK ÇİZİMİ =================
    def _draw_blip_fill(
        self,
        page: pymupdf.Page,
        blip_fill: ET.Element,
        rels: dict[str, str],
        w: float,
        h: float,
        m_shape: Mat2D,
        polys: list[list[tuple[float, float]]],
    ) -> None:
        img, alpha_mod = self._get_blip_image_and_alpha(blip_fill, rels)
        if img is None or w <= 0.1 or h <= 0.1:
            return

        aabb = _compute_polys_aabb(polys, self.slide_w, self.slide_h)
        if aabb is None:
            return
        ax0, ay0, ax1, ay1 = aabb

        # Büyük arka planlarda bellek dostu çözünürlük
        tile_w = max(2, int(round((ax1 - ax0) * self.px_scale)))
        tile_h = max(2, int(round((ay1 - ay0) * self.px_scale)))
        eff_scale_x = tile_w / max(ax1 - ax0, 1e-6)
        eff_scale_y = tile_h / max(ay1 - ay0, 1e-6)

        # srcRect (kaynak kırpma)
        src_rect = _find_child(blip_fill, "srcRect")
        sl = _attr_float(src_rect, "l") / 100000.0
        st = _attr_float(src_rect, "t") / 100000.0
        sr = _attr_float(src_rect, "r") / 100000.0
        sb = _attr_float(src_rect, "b") / 100000.0

        # stretch/fillRect (hedef pencere konumlandırma — Canva kırpmalarının kalbi!)
        stretch = _find_child(blip_fill, "stretch")
        fill_rect = _find_child(stretch, "fillRect") if stretch is not None else None
        fl = _attr_float(fill_rect, "l") / 100000.0
        ft = _attr_float(fill_rect, "t") / 100000.0
        fr = _attr_float(fill_rect, "r") / 100000.0
        fb = _attr_float(fill_rect, "b") / 100000.0

        img_x0 = w * fl
        img_y0 = h * ft
        img_x1 = w * (1.0 - fr)
        img_y1 = h * (1.0 - fb)
        dst_w = img_x1 - img_x0
        dst_h = img_y1 - img_y0
        if abs(dst_w) < 1e-4 or abs(dst_h) < 1e-4:
            return

        src_w, src_h = float(img.width), float(img.height)
        src_span_w = src_w * (1.0 - sl - sr)
        src_span_h = src_h * (1.0 - st - sb)
        if abs(src_span_w) < 1e-4 or abs(src_span_h) < 1e-4:
            return

        # Kaynak piksel -> Yerel şekil -> Slayt -> Karo pikseli
        m_img_to_local = mat_mul(
            mat_translate(img_x0, img_y0),
            mat_mul(
                mat_scale(dst_w / src_span_w, dst_h / src_span_h),
                mat_translate(-src_w * sl, -src_h * st),
            ),
        )
        m_slide_to_tile = mat_mul(mat_scale(eff_scale_x, eff_scale_y), mat_translate(-ax0, -ay0))
        m_fwd = mat_mul(m_slide_to_tile, mat_mul(m_shape, m_img_to_local))
        m_inv = mat_inv(m_fwd)
        if m_inv is None:
            return

        ia, ib, ic, id_, itx, ity = m_inv
        resample_mode = Image.Resampling.BILINEAR if (tile_w * tile_h > 450000) else Image.Resampling.BICUBIC
        warped = img.transform(
            (tile_w, tile_h),
            Image.Transform.AFFINE,
            (ia, ic, itx, ib, id_, ity),
            resample=resample_mode,
        )

        # Şekil poligon maskesi + alphaModFix (tam dikdörtgende hızlı yol!)
        is_full_rect = _is_full_aabb_rect(polys, ax0, ay0, ax1, ay1)
        orig_alpha = warped.getchannel("A")
        if is_full_rect:
            if alpha_mod < 0.999:
                final_alpha = orig_alpha.point(lambda v: int(round(v * alpha_mod)))
            else:
                final_alpha = orig_alpha
        else:
            mask = _rasterize_polys_mask(polys, ax0, ay0, tile_w, tile_h, (eff_scale_x + eff_scale_y) * 0.5)
            if alpha_mod < 0.999:
                mask = mask.point(lambda v: int(round(v * alpha_mod)))
            final_alpha = ImageChops.multiply(orig_alpha, mask)
        warped.putalpha(final_alpha)

        # Tam opak ise hızlı JPEG, şeffaflık varsa hızlı zlib PNG olarak göm
        extrema = final_alpha.getextrema()
        buf = io.BytesIO()
        if extrema and extrema[0] == 255:
            warped.convert("RGB").save(buf, format="JPEG", quality=86)
        else:
            warped.save(buf, format="PNG", compress_level=1)

        page.insert_image(pymupdf.Rect(ax0, ay0, ax1, ay1), stream=buf.getvalue(), keep_proportion=False)

    def _draw_grad_fill(
        self,
        page: pymupdf.Page,
        grad_fill: ET.Element,
        m_shape: Mat2D,
        polys: list[list[tuple[float, float]]],
    ) -> None:
        gs_lst = _find_child(grad_fill, "gsLst")
        if gs_lst is None:
            return

        stops: list[tuple[float, tuple[float, float, float], float]] = []
        for gs in _find_children(gs_lst, "gs"):
            pos = max(0.0, min(1.0, _attr_float(gs, "pos") / 100000.0))
            col = _resolve_color_container(gs, self.theme_colors)
            if col is not None:
                stops.append((pos, col[0], col[1]))
        if not stops:
            return
        stops.sort(key=lambda s: s[0])

        aabb = _compute_polys_aabb(polys, self.slide_w, self.slide_h)
        if aabb is None:
            return
        ax0, ay0, ax1, ay1 = aabb

        lin = _find_child(grad_fill, "lin")
        ang_deg = (_attr_float(lin, "ang", 0.0) / 60000.0) if lin is not None else 0.0
        rad = math.radians(ang_deg)
        ux, uy = math.cos(rad), math.sin(rad)

        # rotWithShape varsayılanı true: gradyan yönünü şeklin dönüş açısıyla hizala
        rot_with = grad_fill.attrib.get("rotWithShape", "true").lower() not in ("0", "false")
        if rot_with:
            a, b, c, d, _, _ = m_shape
            tux = a * ux + c * uy
            tuy = b * ux + d * uy
            mag = math.hypot(tux, tuy)
            if mag > 1e-6:
                ux, uy = tux / mag, tuy / mag

        # Poligon köşelerini gradyan eksenine iz düşür
        projs = [px * ux + py * uy for poly in polys for px, py in poly]
        if not projs:
            return
        p_min, p_max = min(projs), max(projs)
        span = max(p_max - p_min, 1e-5)

        # 512px genişliğinde uçları sabitlenmiş 1B RGBA renk rampası
        ramp = Image.new("RGBA", (512, 1))
        ramp_px = ramp.load()

        def sample_stop(t: float) -> tuple[int, int, int, int]:
            if t <= stops[0][0]:
                rgb, al = stops[0][1], stops[0][2]
            elif t >= stops[-1][0]:
                rgb, al = stops[-1][1], stops[-1][2]
            else:
                rgb, al = stops[0][1], stops[0][2]
                for i in range(len(stops) - 1):
                    p0, c0, a0 = stops[i]
                    p1, c1, a1 = stops[i + 1]
                    if p0 <= t <= p1:
                        k = (t - p0) / max(p1 - p0, 1e-6)
                        rgb = (
                            c0[0] + (c1[0] - c0[0]) * k,
                            c0[1] + (c1[1] - c0[1]) * k,
                            c0[2] + (c1[2] - c0[2]) * k,
                        )
                        al = a0 + (a1 - a0) * k
                        break
            return (
                int(round(rgb[0] * 255)),
                int(round(rgb[1] * 255)),
                int(round(rgb[2] * 255)),
                int(round(al * 255)),
            )

        for x in range(512):
            t = max(0.0, min(1.0, (x - 128.0) / 255.0))
            ramp_px[x, 0] = sample_stop(t)

        tile_w = max(2, int(round((ax1 - ax0) * self.px_scale)))
        tile_h = max(2, int(round((ay1 - ay0) * self.px_scale)))
        eff_sx = tile_w / max(ax1 - ax0, 1e-6)
        eff_sy = tile_h / max(ay1 - ay0, 1e-6)

        a_coeff = 255.0 * ux / (eff_sx * span)
        b_coeff = 255.0 * uy / (eff_sy * span)
        c_coeff = 128.0 + 255.0 * ((ax0 * ux + ay0 * uy - p_min) / span)

        grad_img = ramp.transform(
            (tile_w, tile_h),
            Image.Transform.AFFINE,
            (a_coeff, b_coeff, c_coeff, 0.0, 0.0, 0.0),
            resample=Image.Resampling.BILINEAR,
        )

        if not _is_full_aabb_rect(polys, ax0, ay0, ax1, ay1):
            mask = _rasterize_polys_mask(polys, ax0, ay0, tile_w, tile_h, (eff_sx + eff_sy) * 0.5)
            final_alpha = ImageChops.multiply(grad_img.getchannel("A"), mask)
            grad_img.putalpha(final_alpha)

        buf = io.BytesIO()
        grad_img.save(buf, format="PNG", compress_level=1)
        page.insert_image(pymupdf.Rect(ax0, ay0, ax1, ay1), stream=buf.getvalue(), keep_proportion=False)

    def _draw_vector_paths(
        self,
        page: pymupdf.Page,
        subpaths: list[list[PathCmd]],
        m_shape: Mat2D,
        fill_col: tuple[tuple[float, float, float], float] | None,
        stroke_col: tuple[tuple[float, float, float], float] | None,
        stroke_w: float,
        close_path: bool,
    ) -> None:
        if fill_col is None and stroke_col is None:
            return
        sh = page.new_shape()
        drawn_any = False

        for cmds in subpaths:
            cur_pt: pymupdf.Point | None = None
            start_pt: pymupdf.Point | None = None
            for cmd in cmds:
                op = cmd[0]
                if op == "M":
                    px, py = mat_apply(m_shape, cmd[1], cmd[2])
                    cur_pt = pymupdf.Point(px, py)
                    start_pt = cur_pt
                elif op == "L" and cur_pt is not None:
                    px, py = mat_apply(m_shape, cmd[1], cmd[2])
                    nxt = pymupdf.Point(px, py)
                    sh.draw_line(cur_pt, nxt)
                    cur_pt = nxt
                    drawn_any = True
                elif op == "C" and cur_pt is not None:
                    p1 = pymupdf.Point(*mat_apply(m_shape, cmd[1], cmd[2]))
                    p2 = pymupdf.Point(*mat_apply(m_shape, cmd[3], cmd[4]))
                    p3 = pymupdf.Point(*mat_apply(m_shape, cmd[5], cmd[6]))
                    sh.draw_bezier(cur_pt, p1, p2, p3)
                    cur_pt = p3
                    drawn_any = True
                elif op == "Q" and cur_pt is not None:
                    p1 = pymupdf.Point(*mat_apply(m_shape, cmd[1], cmd[2]))
                    p2 = pymupdf.Point(*mat_apply(m_shape, cmd[3], cmd[4]))
                    sh.draw_curve(cur_pt, p1, p2)
                    cur_pt = p2
                    drawn_any = True
                elif op == "Z" and cur_pt is not None and start_pt is not None:
                    if abs(cur_pt.x - start_pt.x) > 0.01 or abs(cur_pt.y - start_pt.y) > 0.01:
                        sh.draw_line(cur_pt, start_pt)
                    cur_pt = start_pt
                    drawn_any = True

        if not drawn_any:
            return

        sh.finish(
            color=stroke_col[0] if stroke_col else None,
            fill=fill_col[0] if fill_col else None,
            width=max(0.5, stroke_w) if stroke_col else 0.0,
            fill_opacity=fill_col[1] if fill_col else 1.0,
            stroke_opacity=stroke_col[1] if stroke_col else 1.0,
            closePath=close_path,
            even_odd=True,
        )
        sh.commit(overlay=True)

    # ================= ARKA PLAN ÇİZİMİ =================
    def _draw_background(self, page: pymupdf.Page, slide_root: ET.Element, rels: dict[str, str]) -> bool:
        c_sld = _find_child(slide_root, "cSld")
        bg = _find_child(c_sld, "bg")
        if bg is None:
            return False

        bg_pr = _find_child(bg, "bgPr")
        bg_ref = _find_child(bg, "bgRef")
        full_polys = [[(0.0, 0.0), (self.slide_w, 0.0), (self.slide_w, self.slide_h), (0.0, self.slide_h)]]

        if bg_pr is not None:
            blip_fill = _find_child(bg_pr, "blipFill")
            if blip_fill is not None:
                self._draw_blip_fill(page, blip_fill, rels, self.slide_w, self.slide_h, MAT_IDENTITY, full_polys)
                return True
            grad_fill = _find_child(bg_pr, "gradFill")
            if grad_fill is not None:
                self._draw_grad_fill(page, grad_fill, MAT_IDENTITY, full_polys)
                return True
            solid_fill = _find_child(bg_pr, "solidFill")
            if solid_fill is not None:
                col = _resolve_color_container(solid_fill, self.theme_colors)
                if col is not None:
                    sh = page.new_shape()
                    sh.draw_rect(page.rect)
                    sh.finish(fill=col[0], fill_opacity=col[1], color=None)
                    sh.commit(overlay=True)
                    return True

        if bg_ref is not None:
            col = _resolve_color_container(bg_ref, self.theme_colors)
            if col is not None:
                sh = page.new_shape()
                sh.draw_rect(page.rect)
                sh.finish(fill=col[0], fill_opacity=col[1], color=None)
                sh.commit(overlay=True)
                return True
        return False

    # ================= METİN KUTUSU ÇİZİMİ (SEÇİLEBİLİR UTF-8) =================
    def _draw_text_body(
        self,
        page: pymupdf.Page,
        tx_body: ET.Element,
        w: float,
        h: float,
        m_shape: Mat2D,
    ) -> None:
        body_pr = _find_child(tx_body, "bodyPr")
        # Yerel eksen ölçeklerini ve dönme açısını çıkar
        a, b, c, d, _, _ = m_shape
        sx = math.hypot(a, b)
        sy = math.hypot(c, d)
        eff_w = w * sx
        eff_h = h * sy
        if eff_w < 4.0:
            eff_w = max(self.slide_w * 0.4, 120.0)
        if eff_h < 4.0:
            eff_h = 40.0

        cx, cy = mat_apply(m_shape, w / 2.0, h / 2.0)
        rot_deg = math.degrees(math.atan2(b, a))
        # Düzgün metin kutusu (unrotated) sol üst köşesi
        box_x0 = cx - eff_w / 2.0
        box_y0 = cy - eff_h / 2.0

        # İç boşluklar (OOXML varsayılanı: yatay 91440 EMU = 7.2pt, dikey 45720 EMU = 3.6pt)
        # Grup ölçeği varsa açıkça tanımlanan iç boşluklar da şekil koordinat uzayıyla ölçeklenir.
        has_l_ins = body_pr is not None and "lIns" in body_pr.attrib
        has_r_ins = body_pr is not None and "rIns" in body_pr.attrib
        has_t_ins = body_pr is not None and "tIns" in body_pr.attrib
        has_b_ins = body_pr is not None and "bIns" in body_pr.attrib
        l_ins = _attr_float(body_pr, "lIns", 91440.0) * EMU_TO_PT * (sx if has_l_ins else 1.0)
        r_ins = _attr_float(body_pr, "rIns", 91440.0) * EMU_TO_PT * (sx if has_r_ins else 1.0)
        t_ins = _attr_float(body_pr, "tIns", 45720.0) * EMU_TO_PT * (sy if has_t_ins else 1.0)
        b_ins = _attr_float(body_pr, "bIns", 45720.0) * EMU_TO_PT * (sy if has_b_ins else 1.0)
        # Güvenlik: aşırı inset kutu içini sıfırlamasın
        if l_ins + r_ins > eff_w * 0.6:
            l_ins = r_ins = eff_w * 0.05
        if t_ins + b_ins > eff_h * 0.7:
            t_ins = b_ins = eff_h * 0.05
        anchor = (body_pr.attrib.get("anchor") if body_pr is not None else "t") or "t"

        inner_x0 = box_x0 + l_ins
        inner_y0 = box_y0 + t_ins
        inner_w = max(12.0, eff_w - l_ins - r_ins)
        inner_h = max(10.0, eff_h - t_ins - b_ins)

        paragraphs = _find_children(tx_body, "p")
        if not paragraphs:
            return

        # Satır verisi: (algn, line_h, max_sz, [(text, tag, font, sz, rgb, alpha, spc_pt, w_pt)])
        laid_lines: list[tuple[str, float, float, list[tuple[str, str, pymupdf.Font, float, tuple[float, float, float], float, float, float]]]] = []

        for p_idx, p_el in enumerate(paragraphs):
            p_pr = _find_child(p_el, "pPr")
            algn = (p_pr.attrib.get("algn") if p_pr is not None else "l") or "l"
            def_rpr = _find_child(p_pr, "defRPr") if p_pr is not None else None
            end_rpr = _find_child(p_el, "endParaRPr")

            # Satır aralığı (lnSpc)
            ln_spc_pts: float | None = None
            ln_spc_mult = 1.2
            ln_spc = _find_child(p_pr, "lnSpc") if p_pr is not None else None
            if ln_spc is not None:
                spc_pts = _find_child(ln_spc, "spcPts")
                spc_pct = _find_child(ln_spc, "spcPct")
                if spc_pts is not None:
                    ln_spc_pts = _attr_float(spc_pts, "val", 0.0) / 100.0
                elif spc_pct is not None:
                    ln_spc_mult = max(0.85, _attr_float(spc_pct, "val", 120000.0) / 100000.0)

            # Paragraf öncesi boşluk (spcBef)
            spc_bef_pt = 0.0
            if p_idx > 0 and p_pr is not None:
                sb = _find_child(p_pr, "spcBef")
                if sb is not None:
                    sp = _find_child(sb, "spcPts")
                    if sp is not None:
                        spc_bef_pt = _attr_float(sp, "val", 0.0) / 100.0

            # Madde işareti (buChar)
            bullet_prefix = ""
            if p_pr is not None and _find_child(p_pr, "buNone") is None:
                bu_char = _find_child(p_pr, "buChar")
                if bu_char is not None:
                    bc = bu_char.attrib.get("char", "•")
                    bullet_prefix = f"{bc} "

            # Parçaları (runs) topla
            runs_raw: list[tuple[str, str, pymupdf.Font, float, tuple[float, float, float], float, float]] = []
            for ch in p_el:
                ctag = _local_tag(ch)
                if ctag == "br":
                    runs_raw.append(("\n", "helv", pymupdf.Font("helv"), 16.0, (0.0, 0.0, 0.0), 1.0, 0.0))
                    continue
                if ctag not in ("r", "fld"):
                    continue
                t_el = _find_child(ch, "t")
                if t_el is None or t_el.text is None:
                    continue
                txt = t_el.text
                if not txt:
                    continue
                r_pr = _find_child(ch, "rPr")
                sz = self._resolve_run_sz(r_pr, def_rpr, end_rpr)
                bold = self._resolve_run_flag(r_pr, def_rpr, "b")
                italic = self._resolve_run_flag(r_pr, def_rpr, "i")
                spc_pt = _attr_float(r_pr, "spc", 0.0) / 100.0
                tf = self._resolve_run_typeface(r_pr, def_rpr)
                col_pair = (
                    _resolve_color_container(_find_child(r_pr, "solidFill"), self.theme_colors)
                    or _resolve_color_container(_find_child(def_rpr, "solidFill"), self.theme_colors)
                    or ((0.05, 0.06, 0.09), 1.0)
                )
                ftag, fobj = self.fonts.resolve(page, tf, bold, italic, txt)
                runs_raw.append((txt, ftag, fobj, sz, col_pair[0], col_pair[1], spc_pt))

            if bullet_prefix and runs_raw:
                t0, ft0, fo0, sz0, rgb0, al0, sp0 = runs_raw[0]
                runs_raw[0] = (bullet_prefix + t0, ft0, fo0, sz0, rgb0, al0, sp0)

            if not runs_raw:
                empty_sz = self._resolve_run_sz(end_rpr, def_rpr, None)
                lh = ln_spc_pts if (ln_spc_pts and ln_spc_pts > 4.0) else empty_sz * ln_spc_mult
                laid_lines.append((algn, lh, empty_sz, []))
                continue

            # Kelime kaydırma (word-wrap)
            max_line_w = inner_w * 1.005
            cur_line: list[tuple[str, str, pymupdf.Font, float, tuple[float, float, float], float, float, float]] = []
            cur_w = 0.0
            first_para_line = True

            def flush_line() -> None:
                nonlocal cur_line, cur_w, first_para_line
                # Satır sonundaki fazla boşluğu temizle
                while cur_line and cur_line[-1][0].strip() == "":
                    cur_line.pop()
                max_sz = max((seg[3] for seg in cur_line), default=16.0)
                lh = ln_spc_pts if (ln_spc_pts and ln_spc_pts > 4.0) else max_sz * ln_spc_mult
                if first_para_line and spc_bef_pt > 0:
                    lh += spc_bef_pt
                laid_lines.append((algn, lh, max_sz, cur_line))
                cur_line = []
                cur_w = 0.0
                first_para_line = False

            def measure_str(fobj: pymupdf.Font, s: str, sz: float, spc_pt: float) -> float:
                base = fobj.text_length(s, fontsize=sz)
                if spc_pt != 0.0 and len(s) > 1:
                    base += spc_pt * (len(s) - 1)
                return base

            for txt, ftag, fobj, sz, rgb, al, spc_pt in runs_raw:
                if txt == "\n":
                    flush_line()
                    continue
                # Kelimelere ve boşluklara ayır
                tokens: list[str] = []
                buf_tok = ""
                for ch in txt:
                    if ch == " ":
                        if buf_tok:
                            tokens.append(buf_tok)
                            buf_tok = ""
                        tokens.append(" ")
                    else:
                        buf_tok += ch
                if buf_tok:
                    tokens.append(buf_tok)

                for tok in tokens:
                    if tok == " " and not cur_line:
                        continue
                    tw = measure_str(fobj, tok, sz, spc_pt)
                    if cur_line and cur_w + tw > max_line_w and tok != " ":
                        flush_line()
                    cur_line.append((tok, ftag, fobj, sz, rgb, al, spc_pt, tw))
                    cur_w += tw

            if cur_line:
                flush_line()

        # Dikey hizalama (t / ctr / b)
        total_h = sum(line[1] for line in laid_lines)
        if anchor == "ctr":
            y_cursor = inner_y0 + (inner_h - total_h) / 2.0
        elif anchor == "b":
            y_cursor = inner_y0 + inner_h - total_h
        else:
            y_cursor = inner_y0

        pivot = pymupdf.Point(cx, cy)
        morph = (pivot, pymupdf.Matrix(-rot_deg)) if abs(rot_deg) > 0.4 else None

        for algn, lh, max_sz, segs in laid_lines:
            if not segs:
                y_cursor += lh
                continue
            line_w = sum(seg[7] for seg in segs)
            if algn == "ctr":
                x_cursor = inner_x0 + (inner_w - line_w) / 2.0
            elif algn == "r":
                x_cursor = inner_x0 + inner_w - line_w
            else:
                x_cursor = inner_x0

            # Satır taban çizgisi (ascender oranıyla dengeli yerleşim)
            baseline_y = y_cursor + max(max_sz * 0.86, (lh + max_sz * 0.72) * 0.5)

            # Aynı stildeki bitişik parçaları tek insert_text çağrısında birleştir (seçilebilirlik daha akıcı!)
            merged: list[tuple[str, str, float, tuple[float, float, float], float, float]] = []
            for tok, ftag, _fobj, sz, rgb, al, spc_pt, tw in segs:
                if (
                    merged
                    and merged[-1][1] == ftag
                    and abs(merged[-1][2] - sz) < 0.05
                    and merged[-1][3] == rgb
                    and abs(merged[-1][4] - al) < 0.01
                ):
                    prev = merged[-1]
                    merged[-1] = (prev[0] + tok, prev[1], prev[2], prev[3], prev[4], prev[5] + tw)
                else:
                    merged.append((tok, ftag, sz, rgb, al, tw))

            for text_seg, ftag, sz, rgb, al, tw in merged:
                if text_seg.strip():
                    page.insert_text(
                        pymupdf.Point(x_cursor, baseline_y),
                        text_seg,
                        fontsize=sz,
                        fontname=ftag,
                        color=rgb,
                        fill_opacity=al,
                        morph=morph,
                    )
                x_cursor += tw

            y_cursor += lh

    @staticmethod
    def _resolve_run_sz(r_pr: ET.Element | None, def_rpr: ET.Element | None, end_rpr: ET.Element | None) -> float:
        for el in (r_pr, def_rpr, end_rpr):
            if el is not None and "sz" in el.attrib:
                val = _attr_float(el, "sz", 0.0) / 100.0
                if val > 1.0:
                    return val
        return 18.0

    @staticmethod
    def _resolve_run_flag(r_pr: ET.Element | None, def_rpr: ET.Element | None, name: str) -> bool:
        for el in (r_pr, def_rpr):
            if el is not None and name in el.attrib:
                return _attr_bool(el.attrib.get(name))
        return False

    @staticmethod
    def _resolve_run_typeface(r_pr: ET.Element | None, def_rpr: ET.Element | None) -> str:
        for el in (r_pr, def_rpr):
            if el is None:
                continue
            for child_tag in ("latin", "ea", "cs"):
                f_el = _find_child(el, child_tag)
                if f_el is not None and f_el.attrib.get("typeface"):
                    return f_el.attrib["typeface"]
        return ""

    # ================= TABLO ÇİZİMİ (<a:tbl>) =================
    def _draw_table(self, page: pymupdf.Page, tbl: ET.Element, w: float, h: float, m_shape: Mat2D) -> None:
        grid = _find_child(tbl, "tblGrid")
        col_ws = [_attr_float(c, "w", 914400.0) * EMU_TO_PT for c in _find_children(grid, "gridCol")]
        rows = _find_children(tbl, "tr")
        if not rows:
            return
        if not col_ws:
            max_cols = max(len(_find_children(r, "tc")) for r in rows)
            col_ws = [w / max(1, max_cols)] * max(1, max_cols)
        sum_cw = sum(col_ws)
        if sum_cw > 0 and w > 0:
            scale_c = w / sum_cw
            col_ws = [cw * scale_c for cw in col_ws]

        row_hs = [max(18.0, _attr_float(r, "h", 300000.0) * EMU_TO_PT) for r in rows]
        sum_rh = sum(row_hs)
        if sum_rh > 0 and h > 0:
            scale_r = h / sum_rh
            row_hs = [rh * scale_r for rh in row_hs]

        y = 0.0
        for r_idx, tr_el in enumerate(rows):
            rh = row_hs[r_idx]
            x = 0.0
            cells = _find_children(tr_el, "tc")
            for c_idx, tc_el in enumerate(cells):
                cw = col_ws[c_idx] if c_idx < len(col_ws) else (col_ws[-1] if col_ws else 80.0)
                if tc_el.attrib.get("hMerge") == "1" or tc_el.attrib.get("vMerge") == "1":
                    x += cw
                    continue
                tc_pr = _find_child(tc_el, "tcPr")
                fill_col = _resolve_color_container(_find_child(tc_pr, "solidFill"), self.theme_colors)
                if fill_col is None and r_idx == 0:
                    fill_col = ((0.94, 0.96, 0.98), 1.0)
                cell_m = mat_mul(m_shape, mat_translate(x, y))
                self._draw_vector_paths(
                    page,
                    [_rect_cmds(cw, rh)],
                    cell_m,
                    fill_col,
                    ((0.75, 0.78, 0.84), 1.0),
                    0.7,
                    True,
                )
                tx_body = _find_child(tc_el, "txBody")
                if tx_body is not None:
                    self._draw_text_body(page, tx_body, cw, rh, cell_m)
                x += cw
            y += rh

    # ================= ÖZYİNELEMELİ ŞEKİL AĞACI GEZİNİMİ =================
    def _render_sp_tree(self, page: pymupdf.Page, sp_tree: ET.Element | None, rels: dict[str, str], parent_mat: Mat2D, skip_placeholders: bool = False) -> None:
        if sp_tree is None:
            return

        for child in sp_tree:
            tag = _local_tag(child)

            if tag == "grpSp":
                grp_pr = _find_child(child, "grpSpPr")
                xfrm = _find_child(grp_pr, "xfrm")
                ox, oy, w, h, rot_deg, flip_h, flip_v, ch_ox, ch_oy, ch_w, ch_h = _parse_xfrm(xfrm)
                m_grp = _shape_local_to_parent(ox, oy, w, h, rot_deg, flip_h, flip_v)
                if ch_w > 1e-6 and ch_h > 1e-6:
                    m_grp = mat_mul(m_grp, mat_mul(mat_scale(w / ch_w, h / ch_h), mat_translate(-ch_ox, -ch_oy)))
                next_mat = mat_mul(parent_mat, m_grp)
                self._render_sp_tree(page, child, rels, next_mat, skip_placeholders=skip_placeholders)

            elif tag in ("sp", "cxnSp"):
                if skip_placeholders:
                    nv = _find_child(child, "nvSpPr")
                    nv_pr = _find_child(nv, "nvPr")
                    if _find_child(nv_pr, "ph") is not None:
                        continue
                self._render_sp(page, child, rels, parent_mat)

            elif tag == "pic":
                self._render_pic(page, child, rels, parent_mat)

            elif tag == "graphicFrame":
                self._render_graphic_frame(page, child, parent_mat)

    def _render_sp(self, page: pymupdf.Page, sp: ET.Element, rels: dict[str, str], parent_mat: Mat2D) -> None:
        sp_pr = _find_child(sp, "spPr")
        xfrm = _find_child(sp_pr, "xfrm")
        ox, oy, w, h, rot_deg, flip_h, flip_v, *_ = _parse_xfrm(xfrm)
        if w <= 0.0 and h <= 0.0:
            return
        m_shape = mat_mul(parent_mat, _shape_local_to_parent(ox, oy, w, h, rot_deg, flip_h, flip_v))

        subpaths, is_open_line = _extract_shape_paths(sp_pr, w, h)
        polys: list[list[tuple[float, float]]] = []
        for sp_cmds in subpaths:
            polys.extend(_flatten_subpath(sp_cmds, m_shape))

        # 1) Dolgu (Resim / Gradyan / Düz Renk)
        blip_fill = _find_child(sp_pr, "blipFill")
        grad_fill = _find_child(sp_pr, "gradFill")
        solid_fill = _find_child(sp_pr, "solidFill")
        no_fill = _find_child(sp_pr, "noFill") is not None

        # Kenarlık (<a:ln>)
        ln_el = _find_child(sp_pr, "ln")
        stroke_col = None
        stroke_w = 1.0
        if ln_el is not None and _find_child(ln_el, "noFill") is None:
            ln_solid = _find_child(ln_el, "solidFill")
            if ln_solid is not None:
                stroke_col = _resolve_color_container(ln_solid, self.theme_colors)
            stroke_w = max(0.5, _attr_float(ln_el, "w", 12700.0) * EMU_TO_PT)

        if not no_fill and not is_open_line:
            if blip_fill is not None:
                self._draw_blip_fill(page, blip_fill, rels, w, h, m_shape, polys)
                if stroke_col is not None:
                    self._draw_vector_paths(page, subpaths, m_shape, None, stroke_col, stroke_w, True)
            elif grad_fill is not None:
                self._draw_grad_fill(page, grad_fill, m_shape, polys)
                if stroke_col is not None:
                    self._draw_vector_paths(page, subpaths, m_shape, None, stroke_col, stroke_w, True)
            elif solid_fill is not None:
                fill_col = _resolve_color_container(solid_fill, self.theme_colors)
                self._draw_vector_paths(page, subpaths, m_shape, fill_col, stroke_col, stroke_w, True)
            elif stroke_col is not None:
                self._draw_vector_paths(page, subpaths, m_shape, None, stroke_col, stroke_w, True)
        elif stroke_col is not None:
            self._draw_vector_paths(page, subpaths, m_shape, None, stroke_col, stroke_w, not is_open_line)

        # 2) Şekil içi metin (<p:txBody>)
        tx_body = _find_child(sp, "txBody")
        if tx_body is not None:
            self._draw_text_body(page, tx_body, w, h, m_shape)

    def _render_pic(self, page: pymupdf.Page, pic: ET.Element, rels: dict[str, str], parent_mat: Mat2D) -> None:
        sp_pr = _find_child(pic, "spPr")
        blip_fill = _find_child(pic, "blipFill")
        if sp_pr is None or blip_fill is None:
            return
        xfrm = _find_child(sp_pr, "xfrm")
        ox, oy, w, h, rot_deg, flip_h, flip_v, *_ = _parse_xfrm(xfrm)
        if w <= 0.1 or h <= 0.1:
            return
        m_shape = mat_mul(parent_mat, _shape_local_to_parent(ox, oy, w, h, rot_deg, flip_h, flip_v))
        subpaths, _ = _extract_shape_paths(sp_pr, w, h)
        polys: list[list[tuple[float, float]]] = []
        for sp_cmds in subpaths:
            polys.extend(_flatten_subpath(sp_cmds, m_shape))
        self._draw_blip_fill(page, blip_fill, rels, w, h, m_shape, polys)

        ln_el = _find_child(sp_pr, "ln")
        if ln_el is not None and _find_child(ln_el, "noFill") is None:
            ln_solid = _find_child(ln_el, "solidFill")
            if ln_solid is not None:
                stroke_col = _resolve_color_container(ln_solid, self.theme_colors)
                stroke_w = max(0.5, _attr_float(ln_el, "w", 12700.0) * EMU_TO_PT)
                self._draw_vector_paths(page, subpaths, m_shape, None, stroke_col, stroke_w, True)

    def _render_graphic_frame(self, page: pymupdf.Page, gf: ET.Element, parent_mat: Mat2D) -> None:
        xfrm = _find_child(gf, "xfrm")
        ox, oy, w, h, rot_deg, flip_h, flip_v, *_ = _parse_xfrm(xfrm)
        if w <= 0.1 or h <= 0.1:
            return
        m_shape = mat_mul(parent_mat, _shape_local_to_parent(ox, oy, w, h, rot_deg, flip_h, flip_v))
        for el in gf.iter():
            if _local_tag(el) == "tbl":
                self._draw_table(page, el, w, h, m_shape)
                break

    # ================= TEK SLAYTI RENDER ETME =================
    def render_slide(self, page: pymupdf.Page, slide_path: str) -> None:
        slide_root = ET.fromstring(self.zf.read(slide_path))
        slide_rels = _parse_part_rels(self.zf, slide_path)

        # Düzen (Layout) ve Asıl (Master) yollarını bul
        layout_path = next((v for v in slide_rels.values() if "slideLayouts/" in v), None)
        layout_root = ET.fromstring(self.zf.read(layout_path)) if (layout_path and layout_path in self.zf.namelist()) else None
        layout_rels = _parse_part_rels(self.zf, layout_path) if layout_path else {}

        master_path = next((v for v in layout_rels.values() if "slideMasters/" in v), None)
        master_root = ET.fromstring(self.zf.read(master_path)) if (master_path and master_path in self.zf.namelist()) else None
        master_rels = _parse_part_rels(self.zf, master_path) if master_path else {}

        # 1) Arka plan (Slayt -> Layout -> Master)
        bg_drawn = self._draw_background(page, slide_root, slide_rels)
        if not bg_drawn and layout_root is not None:
            bg_drawn = self._draw_background(page, layout_root, layout_rels)
        if not bg_drawn and master_root is not None:
            self._draw_background(page, master_root, master_rels)

        # 2) Master ve Layout üzerindeki yer tutucu olmayan arka plan şekilleri
        show_master = slide_root.attrib.get("showMasterSp", "1") != "0"
        if show_master:
            if master_root is not None:
                c_sld = _find_child(master_root, "cSld")
                self._render_sp_tree(page, _find_child(c_sld, "spTree"), master_rels, MAT_IDENTITY, skip_placeholders=True)
            if layout_root is not None and layout_root.attrib.get("showMasterSp", "1") != "0":
                c_sld = _find_child(layout_root, "cSld")
                self._render_sp_tree(page, _find_child(c_sld, "spTree"), layout_rels, MAT_IDENTITY, skip_placeholders=True)

        # 3) Slaydın kendi şekilleri (birebir Z-sırasında!)
        c_sld = _find_child(slide_root, "cSld")
        self._render_sp_tree(page, _find_child(c_sld, "spTree"), slide_rels, MAT_IDENTITY, skip_placeholders=False)


# =========================================================
# DIŞA AÇIK ANA FONKSİYON
# =========================================================
def render_pptx_to_pdf(file_bytes: bytes) -> bytes:
    """Bir .pptx dosyasını tam görsel doğrulukla çok sayfalı PDF baytlarına dönüştürür."""
    with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
        pres_root = ET.fromstring(zf.read("ppt/presentation.xml"))
        pres_rels = _parse_part_rels(zf, "ppt/presentation.xml")

        sld_sz = _find_child(pres_root, "sldSz")
        slide_w = max(360.0, _attr_float(sld_sz, "cx", 9144000.0) * EMU_TO_PT)
        slide_h = max(240.0, _attr_float(sld_sz, "cy", 6858000.0) * EMU_TO_PT)

        # Slayt sırasını presentation.xml <p:sldIdLst> üzerinden al (r:id niteliği!)
        slide_paths: list[str] = []
        sld_id_lst = _find_child(pres_root, "sldIdLst")
        if sld_id_lst is not None:
            for sld_id in _find_children(sld_id_lst, "sldId"):
                rid = None
                for k, v in sld_id.attrib.items():
                    if k.endswith("}id"):
                        rid = v
                        break
                if rid and rid in pres_rels:
                    sp = pres_rels[rid]
                    if sp in zf.namelist():
                        slide_paths.append(sp)

        if not slide_paths:
            slide_paths = sorted(n for n in zf.namelist() if n.startswith("ppt/slides/slide") and n.endswith(".xml"))

        renderer = SlideRenderer(zf, slide_w, slide_h)
        pdf_doc = pymupdf.open()
        try:
            if not slide_paths:
                pdf_doc.new_page(width=slide_w, height=slide_h)
            else:
                for sp in slide_paths:
                    page = pdf_doc.new_page(width=slide_w, height=slide_h)
                    try:
                        renderer.render_slide(page, sp)
                    except Exception:
                        continue

            try:
                pdf_doc.subset_fonts()
            except Exception:
                pass

            # Canva (1440x810 pt) veya geniş PowerPoint (960x540 pt) slaytlarını en-boy oranını
            # HİÇ BOZMADAN (kırpma/sıkıştırma/beyaz bant olmadan) A4 uzun kenarına (841.89 pt) ölçekle.
            target_long_edge = 841.89
            if max(slide_w, slide_h) > target_long_edge + 0.5:
                scale = target_long_edge / max(slide_w, slide_h)
                out_w = round(slide_w * scale, 2)
                out_h = round(slide_h * scale, 2)
                scaled_doc = pymupdf.open()
                try:
                    for pno in range(len(pdf_doc)):
                        spage = scaled_doc.new_page(width=out_w, height=out_h)
                        spage.show_pdf_page(spage.rect, pdf_doc, pno)
                    out = io.BytesIO()
                    scaled_doc.save(out, garbage=3, deflate=True)
                    return out.getvalue()
                finally:
                    scaled_doc.close()

            out = io.BytesIO()
            pdf_doc.save(out, garbage=3, deflate=True)
            return out.getvalue()
        finally:
            pdf_doc.close()
