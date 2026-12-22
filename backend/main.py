"""
TinyPDF LITE v1.1 — Yerel Office -> PDF Dönüştürme ve PDF Sıkıştırma API
--------------------------------------------------------------------------
Bu yerel FastAPI servisi iki temel işi buluta dosya göndermeden bilgisayarınızda yapar:
  - POST /api/convert  : Office belgelerini (.doc/.docx/.xls/.xlsx/.csv/.ppt/.pptx/
                         .odt/.ods/.odp/.rtf) PDF'e çevirip geçici dosyaları anında siler.
  - POST /api/compress : PDF boyutunu görüntü kalitesini ve kullanıcı düzenlemelerini
                         (şeffaf PNG katmanları, vurgulama katmanı, dönüşler) koruyarak azaltır.

Office dönüştürme öncelik sırası:
  1) LibreOffice Headless (kuruluysa)
  2) Windows MS Office COM otomasyonu (kuruluysa)
  3) Gömülü saf Python motoru (PyMuPDF + Pillow + python-docx + openpyxl + pptx_renderer)
"""

from __future__ import annotations

import io
import os
import platform
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent.parent

ALLOWED_EXTENSIONS = {
    ".doc", ".docx",
    ".xls", ".xlsx", ".csv",
    ".ppt", ".pptx",
    ".odt", ".ods", ".odp",
    ".rtf",
}

MAX_FILE_SIZE = 60 * 1024 * 1024  # 60 MB
MAX_COMPRESS_SIZE = 100 * 1024 * 1024  # 100 MB

app = FastAPI(
    title="TinyPDF Lite Local API",
    description="Zero-Cloud Çok Platformlu Office -> PDF dönüştürme servisi",
    version="1.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-Conversion-Engine", "X-Original-Size", "X-Compressed-Size"],
)


# Sistem dönüştürücülerini algılama
def find_libreoffice() -> str | None:
    env_path = os.environ.get("LIBREOFFICE_PATH")
    if env_path and Path(env_path).exists():
        return env_path

    for cmd in ("soffice", "libreoffice"):
        found = shutil.which(cmd)
        if found:
            return found

    common_paths = [
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "/Applications/LibreOffice.app/Contents/MacOS/soffice",
        "/usr/bin/soffice",
        "/usr/bin/libreoffice",
        "/snap/bin/libreoffice",
    ]
    for path in common_paths:
        if Path(path).exists():
            return path
    return None


def is_python_engine_ready() -> bool:
    try:
        import pymupdf  # noqa: F401
        return True
    except ImportError:
        return False


def _find_utf8_font() -> str | None:
    """Windows, macOS ve Linux üzerinde Türkçe karakter destekli TrueType font yolu bulur."""
    candidates = [
        # Windows
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
        # macOS
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial.ttf",
        # Linux
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    return None


# 1. Motor: LibreOffice Headless
def _try_libreoffice(in_file: Path, out_dir: Path, profile_dir: Path) -> bytes | None:
    soffice = find_libreoffice()
    if not soffice:
        return None
    try:
        cmd = [
            soffice,
            "--headless",
            "--nologo",
            "--nofirststartwizard",
            f"-env:UserInstallation={profile_dir.resolve().as_uri()}",
            "--convert-to",
            "pdf",
            "--outdir",
            str(out_dir),
            str(in_file),
        ]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
        expected = out_dir / f"{in_file.stem}.pdf"
        if res.returncode == 0 and expected.exists() and expected.stat().st_size > 0:
            return expected.read_bytes()
    except Exception:
        return None
    return None


# 2. Motor: Windows MS Office COM ve macOS textutil
def _try_windows_ms_office(in_file: Path, out_pdf: Path, ext: str) -> bytes | None:
    if platform.system() != "Windows":
        return None
    if ext not in (".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"):
        return None

    src = str(in_file.resolve()).replace("'", "''")
    dst = str(out_pdf.resolve()).replace("'", "''")

    if ext in (".doc", ".docx"):
        ps = (
            "$app = New-Object -ComObject Word.Application; $app.Visible = $false; "
            f"try {{ $doc = $app.Documents.Open('{src}', $false, $true); "
            f"$doc.ExportAsFixedFormat('{dst}', 17); $doc.Close($false); }} "
            "finally { $app.Quit(); }"
        )
    elif ext in (".xls", ".xlsx"):
        ps = (
            "$app = New-Object -ComObject Excel.Application; $app.Visible = $false; $app.DisplayAlerts = $false; "
            f"try {{ $wb = $app.Workbooks.Open('{src}', 0, $true); "
            f"$wb.ExportAsFixedFormat(0, '{dst}'); $wb.Close($false); }} "
            "finally { $app.Quit(); }"
        )
    else:  # .ppt, .pptx
        ps = (
            "$app = New-Object -ComObject PowerPoint.Application; "
            f"try {{ $pres = $app.Presentations.Open('{src}', -1, 0, 0); "
            f"$pres.SaveAs('{dst}', 32); $pres.Close(); }} "
            "finally { $app.Quit(); }"
        )

    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=45,
        )
        if res.returncode == 0 and out_pdf.exists() and out_pdf.stat().st_size > 0:
            return out_pdf.read_bytes()
    except Exception:
        return None
    return None


def _try_macos_textutil_to_text(in_file: Path, ext: str) -> str | None:
    """macOS'ta her bilgisayarda yerleşik bulunan textutil ile .doc/.rtf/.odt metnini çıkarır."""
    if platform.system() != "Darwin" or ext not in (".doc", ".rtf", ".odt"):
        return None
    if not shutil.which("textutil"):
        return None
    try:
        res = subprocess.run(
            ["textutil", "-convert", "txt", "-stdout", str(in_file)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=25,
        )
        if res.returncode == 0:
            return res.stdout.decode("utf-8", errors="ignore").strip()
    except Exception:
        return None
    return None


# 3. Motor: Gömülü saf Python dönüştürücü
def _render_html_blocks_to_pdf(html_body: str, landscape: bool = False) -> bytes:
    """
    PyMuPDF Story API kullanarak temiz HTML'i otomatik sayfalama ve
    tam Türkçe UTF-8 desteğiyle yüksek kaliteli çok sayfalı PDF'e dönüştürür.
    """
    import pymupdf

    page_w, page_h = (841.89, 595.28) if landscape else (595.28, 841.89)
    margin = 44
    mediabox = pymupdf.Rect(0, 0, page_w, page_h)
    where = pymupdf.Rect(margin, margin, page_w - margin, page_h - margin)

    font_path = _find_utf8_font()
    font_face_css = ""
    archive = None
    if font_path:
        fp = Path(font_path).resolve()
        archive = pymupdf.Archive(str(fp.parent))
        font_face_css = f"@font-face {{ font-family: 'DocSans'; src: url('{fp.name}'); }}"

    full_html = f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><style>
{font_face_css}
body {{
  font-family: 'DocSans', Arial, Helvetica, sans-serif;
  font-size: 10.5pt;
  line-height: 1.5;
  color: #111827;
}}
h1 {{ font-size: 18pt; margin: 10px 0 6px; color: #0f172a; }}
h2 {{ font-size: 14pt; margin: 10px 0 5px; color: #1e293b; }}
h3 {{ font-size: 12pt; margin: 8px 0 4px; color: #334155; }}
p {{ margin: 0 0 7px; }}
table {{ width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 9pt; }}
th, td {{ border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }}
th {{ background: #f1f5f9; font-weight: bold; }}
.sheet-title {{ font-size: 13pt; font-weight: bold; color: #e5322d; margin: 12px 0 6px; border-bottom: 1.5px solid #e5322d; padding-bottom: 3px; }}
</style></head>
<body>{html_body}</body>
</html>"""

    story = pymupdf.Story(html=full_html, archive=archive)
    out_buf = io.BytesIO()
    writer = pymupdf.DocumentWriter(out_buf)
    more = True
    page_guard = 0
    while more and page_guard < 300:
        page_guard += 1
        dev = writer.begin_page(mediabox)
        more, _ = story.place(where)
        story.draw(dev)
        writer.end_page()
    writer.close()
    return out_buf.getvalue()


def _esc(text: str) -> str:
    return (
        str(text or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )


def _python_docx_to_pdf(file_bytes: bytes) -> bytes:
    """python-docx + PyMuPDF: Başlık, paragraf, tablo ve gömülü görselleri PDF'e işler."""
    from docx import Document as DocxDocument
    import pymupdf

    doc = DocxDocument(io.BytesIO(file_bytes))
    html_parts: list[str] = []

    # Paragrafları ve başlıkları sırayla topla
    for para in doc.paragraphs:
        txt = para.text.strip()
        if not txt:
            continue
        style_name = (para.style.name if para.style else "").lower()
        if "heading 1" in style_name or "title" in style_name:
            html_parts.append(f"<h1>{_esc(txt)}</h1>")
        elif "heading 2" in style_name:
            html_parts.append(f"<h2>{_esc(txt)}</h2>")
        elif "heading 3" in style_name:
            html_parts.append(f"<h3>{_esc(txt)}</h3>")
        else:
            html_parts.append(f"<p>{_esc(txt)}</p>")

    # Tabloları ekle
    for tbl in doc.tables:
        rows_html = []
        for r_idx, row in enumerate(tbl.rows):
            tag = "th" if r_idx == 0 else "td"
            cells = "".join(f"<{tag}>{_esc(c.text.strip())}</{tag}>" for c in row.cells)
            rows_html.append(f"<tr>{cells}</tr>")
        if rows_html:
            html_parts.append(f"<table>{''.join(rows_html)}</table>")

    # Gömülü görselleri ayrı sayfa veya ek olarak sakla
    embedded_images: list[bytes] = []
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
            for name in sorted(zf.namelist()):
                if name.startswith("word/media/") and Path(name).suffix.lower() in (".png", ".jpg", ".jpeg"):
                    embedded_images.append(zf.read(name))
    except Exception:
        pass

    if not html_parts and not embedded_images:
        html_parts.append("<p>(Boş Word belgesi)</p>")

    pdf_bytes = _render_html_blocks_to_pdf("".join(html_parts), landscape=False) if html_parts else None

    if embedded_images:
        out_doc = pymupdf.open(stream=pdf_bytes, filetype="pdf") if pdf_bytes else pymupdf.open()
        for img_raw in embedded_images[:30]:
            try:
                page = out_doc.new_page(width=595.28, height=841.89)
                rect = pymupdf.Rect(40, 40, 555.28, 801.89)
                page.insert_image(rect, stream=img_raw, keep_proportion=True)
            except Exception:
                continue
        buf = io.BytesIO()
        out_doc.save(buf, deflate=True)
        out_doc.close()
        return buf.getvalue()

    return pdf_bytes or _render_html_blocks_to_pdf("<p>(Boş Word belgesi)</p>")


def _python_pptx_to_pdf(file_bytes: bytes) -> bytes:
    """
    Gelişmiş saf Python DrawingML motoru (backend/pptx_renderer.py):
    Slayt arka planları, iç içe gruplar, Canva özel poligon kırpma maskeli görselleri,
    gradyanlar, şeffaf katmanlar, gömülü TrueType fontlar ve seçilebilir UTF-8 metinlerle
    her slaydı birebir görsel sadakatle PDF'e çizer.
    """
    import sys

    backend_dir = str(Path(__file__).resolve().parent)
    if backend_dir not in sys.path:
        sys.path.insert(0, backend_dir)
    from pptx_renderer import render_pptx_to_pdf

    return render_pptx_to_pdf(file_bytes)


def _python_xlsx_to_pdf(file_bytes: bytes, ext: str) -> bytes:
    """openpyxl (veya CSV) ile tabloları temiz yatay PDF sayfalarına çevirir."""
    if ext == ".csv":
        text = file_bytes.decode("utf-8", errors="ignore")
        rows = [line.split(",") for line in text.splitlines() if line.strip()]
        rows_html = []
        for idx, row in enumerate(rows[:500]):
            tag = "th" if idx == 0 else "td"
            rows_html.append("<tr>" + "".join(f"<{tag}>{_esc(c.strip())}</{tag}>" for c in row) + "</tr>")
        return _render_html_blocks_to_pdf(f"<table>{''.join(rows_html)}</table>", landscape=True)

    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
    parts: list[str] = []
    for name in wb.sheetnames:
        ws = wb[name]
        rows_html = []
        for r_idx, row in enumerate(ws.iter_rows(values_only=True)):
            if r_idx > 400:
                break
            if not any(v is not None and str(v).strip() != "" for v in row):
                continue
            tag = "th" if len(rows_html) == 0 else "td"
            cells = "".join(f"<{tag}>{_esc('' if v is None else str(v))}</{tag}>" for v in row[:20])
            rows_html.append(f"<tr>{cells}</tr>")
        if rows_html:
            parts.append(f"<div class='sheet-title'>{_esc(name)}</div><table>{''.join(rows_html)}</table>")
    wb.close()

    if not parts:
        parts.append("<p>(Boş Excel çalışma kitabı)</p>")
    return _render_html_blocks_to_pdf("".join(parts), landscape=True)


def _extract_legacy_binary_office_text(file_bytes: bytes) -> str:
    """
    Eski ikili Office (.doc / .ppt / .xls) dosyalarından LibreOffice/MS Office
    yokken bile temiz okunabilir UTF-16LE ve Latin/Türkçe metin bloklarını çıkarır.
    """
    chunks: list[str] = []

    # 1) UTF-16LE metin bloklarını yakala (Word/PowerPoint 97-2003 metni)
    utf16_pattern = re.compile(rb"(?:[\x20-\x7e\xc0-\xff]\x00|\x1e\x01|\x1f\x01|\x30\x01|\x31\x01|\x5e\x01|\x5f\x01){6,}")
    for match in utf16_pattern.finditer(file_bytes):
        try:
            decoded = match.group(0).decode("utf-16le", errors="ignore").strip()
            if len(decoded) >= 5 and not decoded.startswith(("Root Entry", "WordDocument", "Microsoft", "Normal.dot")):
                chunks.append(decoded)
        except Exception:
            continue

    # 2) Yeterli UTF-16 metni yoksa ASCII / cp1254 bloklarını tara
    if len(chunks) < 3:
        ascii_pattern = re.compile(rb"[A-Za-z0-9\x80-\xff][A-Za-z0-9\x80-\xff ,.;:!?()/\-\n]{8,}")
        for match in ascii_pattern.finditer(file_bytes):
            decoded = match.group(0).decode("cp1254", errors="ignore").strip()
            if len(decoded) >= 8 and not any(k in decoded for k in ("Root Entry", "CompObj", "SummaryInformation")):
                chunks.append(decoded)

    # Tekrarlanan yakın parçaları sadeleştir
    seen: set[str] = set()
    cleaned: list[str] = []
    for c in chunks:
        if c not in seen:
            seen.add(c)
            cleaned.append(c)
    return "\n\n".join(cleaned[:400])


def _extract_odf_or_rtf_text(file_bytes: bytes, ext: str) -> str:
    if ext in (".odt", ".ods", ".odp"):
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
            if "content.xml" in zf.namelist():
                root = ET.fromstring(zf.read("content.xml"))
                texts = [t.strip() for t in root.itertext() if t and t.strip()]
                return "\n".join(texts)
    if ext == ".rtf":
        raw = file_bytes.decode("cp1254", errors="ignore")
        plain = re.sub(r"\\[a-z]+\d* ?", "", raw)
        plain = re.sub(r"[{}]", "", plain)
        return re.sub(r"\n{3,}", "\n\n", plain).strip()
    return ""


def _convert_with_python_fallback(file_bytes: bytes, in_file: Path, ext: str) -> bytes:
    """Harici Office programı olmadan tüm Office uzantılarını saf Python + PyMuPDF ile PDF'e çevirir."""
    if ext == ".docx":
        return _python_docx_to_pdf(file_bytes)
    if ext == ".pptx":
        return _python_pptx_to_pdf(file_bytes)
    if ext in (".xlsx", ".csv"):
        return _python_xlsx_to_pdf(file_bytes, ext)

    # .doc / .ppt / .xls / .odt / .ods / .odp / .rtf
    extracted = _try_macos_textutil_to_text(in_file, ext)
    if not extracted:
        if ext in (".odt", ".ods", ".odp", ".rtf"):
            extracted = _extract_odf_or_rtf_text(file_bytes, ext)
        else:
            extracted = _extract_legacy_binary_office_text(file_bytes)

    if not extracted.strip():
        extracted = f"Belge içeriği okundu ({in_file.name})."

    paras = "".join(f"<p>{_esc(line)}</p>" for line in extracted.splitlines() if line.strip())
    return _render_html_blocks_to_pdf(paras or "<p>(Boş belge)</p>", landscape=(ext in (".ppt", ".xls")))


# Akıllı PDF sıkıştırma
def _smart_compress_pdf(pdf_bytes: bytes) -> bytes:
    """
    PDF boyutunu görsel kaliteyi ve kullanıcı düzenlemelerini (şeffaf PNG katmanları,
    filigranlar, döndürmeler) bozmadan olabildiğince azaltır.
    """
    import pymupdf
    from PIL import Image

    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        # A) Gereksiz meta verileri, küçük resimleri ve XML meta verilerini temizle
        try:
            doc.scrub(
                metadata=True,
                xml_metadata=True,
                thumbnails=True,
                embedded_files=False,
                attached_files=False,
                clean_pages=False,
                redact_images=0,
                remove_links=False,
                reset_fields=False,
                reset_responses=False,
            )
        except Exception:
            pass

        # B) Gömülü yazı tiplerini sadece kullanılan gliflerle alt kümele (subset)
        try:
            doc.subset_fonts()
        except Exception:
            pass

        # C) Alfa maskesi (SMask) olarak kullanılan xref'leri koru; asla bozma
        smask_xrefs: set[int] = set()
        for xref in range(1, doc.xref_length()):
            try:
                t, val = doc.xref_get_key(xref, "SMask")
                if t == "xref":
                    smask_xrefs.add(int(val.split()[0]))
            except Exception:
                pass

        # D) Her görsel xref'i için sayfalarda fiilen kapladığı boyuta göre hedef piksel hesabı
        # Geniş sunum slaytları (ör. 1440×810 pt) A4 uzun kenarına (842 pt) oranlanır
        xref_max_req_px: dict[int, tuple[int, int]] = {}
        target_dpi = 144.0
        for page in doc:
            pr = page.rect
            page_long = max(pr.width, pr.height, 1.0)
            norm = min(1.0, 842.0 / page_long)
            for info in page.get_image_info(xrefs=True):
                xref = info.get("xref", 0)
                if not xref:
                    continue
                bbox = info.get("bbox")
                if not bbox:
                    continue
                w_pt = max(1.0, abs(bbox[2] - bbox[0]) * norm)
                h_pt = max(1.0, abs(bbox[3] - bbox[1]) * norm)
                req_w = int(round(w_pt * target_dpi / 72.0))
                req_h = int(round(h_pt * target_dpi / 72.0))
                prev = xref_max_req_px.get(xref)
                if prev is None:
                    xref_max_req_px[xref] = (req_w, req_h)
                else:
                    xref_max_req_px[xref] = (max(prev[0], req_w), max(prev[1], req_h))

        # E) Raster görselleri güvenli ve kaliteli biçimde yeniden sıkıştır
        for xref in range(1, doc.xref_length()):
            if xref in smask_xrefs:
                continue
            try:
                if doc.xref_get_key(xref, "Subtype")[1] != "/Image":
                    continue
                if doc.xref_get_key(xref, "ImageMask")[1] == "true":
                    continue
                if doc.xref_get_key(xref, "Mask")[0] != "null":
                    continue
                has_smask = doc.xref_get_key(xref, "SMask")[0] != "null"
                flt = doc.xref_get_key(xref, "Filter")[1] or ""
                cs = doc.xref_get_key(xref, "ColorSpace")[1] or ""
                if "Indexed" in cs:
                    continue

                raw_stream = doc.xref_stream_raw(xref)
                if not raw_stream or len(raw_stream) < 8000:
                    continue

                # FlateDecode + SMask görselleri (3x HiDPI şeffaf düzenleme/filigran katmanları
                # ve logolar) JPEG'e çevrilirse şeffaflık ve keskinlik bozulur; bu yüzden korunur.
                if has_smask:
                    if ("DCTDecode" not in flt) or len(raw_stream) < 80_000:
                        continue
                elif ("FlateDecode" in flt) and len(raw_stream) < 120_000:
                    # Vurgulama (Multiply) beyaz-tabanlı kayıpsız PNG katmanlarını JPEG gürültüsünden koru
                    continue

                base_img = doc.extract_image(xref)
                if not base_img or not base_img.get("image"):
                    continue
                orig_w = base_img["width"]
                orig_h = base_img["height"]
                if orig_w < 64 or orig_h < 64:
                    continue

                im = Image.open(io.BytesIO(base_img["image"]))
                if im.mode in ("RGBA", "LA", "P"):
                    continue
                if im.mode not in ("RGB", "L"):
                    im = im.convert("RGB")

                if not has_smask:
                    req = xref_max_req_px.get(xref)
                    if req:
                        max_w, max_h = max(req[0], 400), max(req[1], 400)
                    else:
                        max_w, max_h = 1600, 1600
                    max_w = min(max_w, 1800)
                    max_h = min(max_h, 1800)
                    scale = min(1.0, max_w / orig_w, max_h / orig_h)
                    if scale < 0.90:
                        im = im.resize(
                            (max(1, int(round(orig_w * scale))), max(1, int(round(orig_h * scale)))),
                            Image.Resampling.LANCZOS,
                        )

                buf = io.BytesIO()
                im.save(buf, format="JPEG", quality=78, optimize=True, progressive=False)
                new_bytes = buf.getvalue()
                if len(new_bytes) < len(raw_stream) * 0.88:
                    doc.update_stream(xref, new_bytes, compress=False)
                    doc.xref_set_key(xref, "Filter", "/DCTDecode")
                    doc.xref_set_key(xref, "Width", str(im.width))
                    doc.xref_set_key(xref, "Height", str(im.height))
                    doc.xref_set_key(xref, "BitsPerComponent", "8")
                    doc.xref_set_key(xref, "ColorSpace", "/DeviceGray" if im.mode == "L" else "/DeviceRGB")
                    doc.xref_set_key(xref, "DecodeParms", "null")
            except Exception:
                pass

        # F) Seçilebilir metni olmayan aşırı şişkin vektör-çizimli sayfaları (ör. e-Devlet formları)
        # yalnızca belirgin tasarruf sağlandığında net 165 DPI JPEG sayfaya dönüştür
        has_bloated_nontext = False
        page_content_sizes: list[tuple[int, bool]] = []
        for p in doc:
            cxrefs = p.get_contents()
            csz = sum(len(doc.xref_stream_raw(cx) or b"") for cx in cxrefs)
            has_txt = bool(p.get_text("text").strip())
            page_content_sizes.append((csz, has_txt))
            if (not has_txt) and csz > 220_000:
                has_bloated_nontext = True

        if has_bloated_nontext:
            out_doc = pymupdf.open()
            try:
                for idx, p in enumerate(doc):
                    csz, has_txt = page_content_sizes[idx]
                    if (not has_txt) and csz > 220_000:
                        pix = p.get_pixmap(dpi=165, alpha=False)
                        im = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                        buf = io.BytesIO()
                        im.save(buf, format="JPEG", quality=82, optimize=True)
                        jpg = buf.getvalue()
                        if len(jpg) < csz * 0.75:
                            np = out_doc.new_page(width=p.rect.width, height=p.rect.height)
                            np.insert_image(np.rect, stream=jpg)
                        else:
                            out_doc.insert_pdf(doc, from_page=idx, to_page=idx)
                    else:
                        out_doc.insert_pdf(doc, from_page=idx, to_page=idx)
                out_bytes = out_doc.tobytes(
                    garbage=4,
                    deflate=True,
                    deflate_images=True,
                    deflate_fonts=True,
                    use_objstms=1,
                )
            finally:
                out_doc.close()
        else:
            # G) Yapısal sıkıştırma: yineleyen akışları tekilleştir (garbage=4) + Deflate + Object Streams
            out_bytes = doc.tobytes(
                garbage=4,
                deflate=True,
                deflate_images=True,
                deflate_fonts=True,
                use_objstms=1,
            )

        return out_bytes if len(out_bytes) < len(pdf_bytes) else pdf_bytes
    finally:
        doc.close()


# REST uç noktaları
@app.get("/api/health")
def health_check():
    lo_ready = find_libreoffice() is not None
    py_ready = is_python_engine_ready()
    return {
        "status": "ok",
        "platform": platform.system(),
        "libreoffice_available": lo_ready,
        "python_engine_available": py_ready,
        "office_ready": lo_ready or py_ready,
        "supported_extensions": sorted(ALLOWED_EXTENSIONS),
    }


@app.post("/api/convert")
async def convert_office_to_pdf(file: UploadFile = File(...)):
    """
    Yüklenen Office dosyasını otomatik çok katmanlı motorla (LibreOffice -> OS Office -> Saf Python)
    PDF'e dönüştürür ve geçici klasörü işlem biter bitmez anında siler.
    """
    original_name = file.filename or "belge"
    ext = Path(original_name).suffix.lower()

    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Desteklenmeyen dosya formatı ({ext}).",
        )

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Yüklenen dosya boş görünüyor.")
    if len(contents) > MAX_FILE_SIZE:
        raise HTTPException(status_code=413, detail="Dosya boyutu 60 MB sınırını aşıyor.")

    temp_dir = tempfile.mkdtemp(prefix="tinypdf_")
    try:
        temp_path = Path(temp_dir)
        input_path = temp_path / f"input{ext}"
        output_dir = temp_path / "out"
        profile_dir = temp_path / "lo_profile"
        output_dir.mkdir(parents=True, exist_ok=True)
        profile_dir.mkdir(parents=True, exist_ok=True)
        input_path.write_bytes(contents)

        engine_used = None
        pdf_bytes = None

        # 1) LibreOffice Headless
        pdf_bytes = _try_libreoffice(input_path, output_dir, profile_dir)
        if pdf_bytes:
            engine_used = "libreoffice"

        # 2) Windows MS Office COM
        if not pdf_bytes:
            pdf_bytes = _try_windows_ms_office(input_path, output_dir / "ms_out.pdf", ext)
            if pdf_bytes:
                engine_used = "ms-office"

        # 3) Gömülü saf Python dönüştürme motoru (platform bağımsız yedek)
        if not pdf_bytes:
            if not is_python_engine_ready():
                raise HTTPException(
                    status_code=503,
                    detail="Python dönüştürme motoru (pymupdf) kurulu değil. Lütfen başlatıcıyı tekrar çalıştırın.",
                )
            pdf_bytes = _convert_with_python_fallback(contents, input_path, ext)
            engine_used = "python-builtin"

        pdf_filename = f"{Path(original_name).stem}.pdf"
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"inline; filename*=UTF-8''{quote(pdf_filename)}",
                "X-Conversion-Engine": engine_used or "builtin",
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Dönüştürme sırasında hata oluştu: {exc}")
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


@app.post("/api/compress")
async def compress_pdf_endpoint(file: UploadFile = File(...)):
    """
    Gönderilen PDF baytlarını görsel kaliteyi ve düzenleme katmanlarını koruyarak sıkıştırır.
    """
    if not is_python_engine_ready():
        raise HTTPException(
            status_code=503,
            detail="Python sıkıştırma motoru (pymupdf) kurulu değil.",
        )

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Gönderilen PDF boş görünüyor.")
    if len(contents) > MAX_COMPRESS_SIZE:
        raise HTTPException(status_code=413, detail="PDF boyutu 100 MB sınırını aşıyor.")

    try:
        compressed = _smart_compress_pdf(contents)
        return Response(
            content=compressed,
            media_type="application/pdf",
            headers={
                "X-Original-Size": str(len(contents)),
                "X-Compressed-Size": str(len(compressed)),
            },
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"PDF sıkıştırma sırasında hata oluştu: {exc}")


# --- Frontend Statik Dosyalarını Sunma ---
css_dir = BASE_DIR / "css"
js_dir = BASE_DIR / "js"

if css_dir.exists():
    app.mount("/css", StaticFiles(directory=str(css_dir)), name="css")
if js_dir.exists():
    app.mount("/js", StaticFiles(directory=str(js_dir)), name="js")


FAVICON_SVG = (
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>"
    "<rect width='32' height='32' rx='8' fill='#e5322d'/>"
    "<path d='M18 6H10a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V12z' "
    "fill='none' stroke='#fff' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/>"
    "<polyline points='18 6 18 12 24 12' fill='none' stroke='#fff' stroke-width='2.2' "
    "stroke-linecap='round' stroke-linejoin='round'/>"
    "<line x1='12' y1='19' x2='20' y2='19' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/>"
    "<line x1='12' y1='15' x2='16' y2='15' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/>"
    "</svg>"
)


@app.get("/favicon.ico")
def serve_favicon():
    return Response(content=FAVICON_SVG, media_type="image/svg+xml")


@app.get("/")
def serve_index():
    index_file = BASE_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="index.html bulunamadı.")
    return FileResponse(str(index_file))


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("TINYPDF_PORT", "8000"))
    print("=" * 56)
    print("  TinyPDF LITE Yerel Sunucusu Başlatılıyor...")
    print(f"  Adres: http://127.0.0.1:{port}")
    lo = find_libreoffice()
    if lo:
        print(f"  Motor: LibreOffice ({lo}) + Gömülü Python")
    else:
        print("  Motor: Gömülü Çok Platformlu Python Motoru (Hazır)")
    print("=" * 56)

    uvicorn.run(app, host="127.0.0.1", port=port)
