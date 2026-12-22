#!/usr/bin/env python3
"""
TinyPDF LITE — Çok Platformlu Tek Tıkla Başlatıcı (Windows / macOS / Linux)
---------------------------------------------------------------------------
Bu script herhangi bir işletim sisteminde tek başına şunları otomatik yapar:
  1. `.venv` sanal ortamı yoksa oluşturur.
  2. Gerekli Python paketleri eksikse `backend/requirements.txt` üzerinden kurar.
  3. Boş bir yerel port (tercihen 8000) bulup TinyPDF LITE sunucusunu başlatır.
  4. Sunucu hazır olur olmaz varsayılan web tarayıcınızı otomatik açar.

Kullanım:
  - Windows : Start_Windows.bat dosyasına çift tıklayın (veya: python start.py)
  - macOS   : Start_Mac.command dosyasına çift tıklayın (veya: python3 start.py)
  - Linux   : ./Start_linux.sh çalıştırın (veya: python3 start.py)
"""

from __future__ import annotations

import os
import platform
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
VENV_DIR = ROOT_DIR / ".venv"
REQ_FILE = ROOT_DIR / "backend" / "requirements.txt"
MAIN_FILE = ROOT_DIR / "backend" / "main.py"


def get_venv_python() -> Path:
    if platform.system() == "Windows":
        return VENV_DIR / "Scripts" / "python.exe"
    return VENV_DIR / "bin" / "python"


# Sanal ortam yoksa oluşturur, eksik Python paketlerini tek seferde kurar.
def ensure_venv_and_deps() -> Path:
    venv_py = get_venv_python()

    if not venv_py.exists():
        print("[1/3] İlk kurulum: Python sanal ortamı (.venv) oluşturuluyor...")
        subprocess.run([sys.executable, "-m", "venv", str(VENV_DIR)], check=True)

    # Gerekli çekirdek modüllerin kurulu olup olmadığını hızlıca test et
    check_code = "import fastapi, uvicorn, multipart, pymupdf, docx, openpyxl, PIL"
    probe = subprocess.run(
        [str(venv_py), "-c", check_code],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    if probe.returncode != 0:
        print("[2/3] Çok platformlu belge dönüştürme paketleri kuruluyor (ilk seferde ~30 sn)...")
        subprocess.run(
            [str(venv_py), "-m", "pip", "install", "--quiet", "-r", str(REQ_FILE)],
            check=True,
        )
        print("      Kurulum tamamlandı!")

    return venv_py


# Tercih edilen port doluysa işletim sisteminden boş bir yerel port ister.
def find_free_port(preferred: int = 8000) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(("127.0.0.1", preferred)) != 0:
            return preferred
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


# Sunucu bağlantıları kabul etmeye başladığında varsayılan tarayıcıyı açar.
def open_browser_when_ready(port: int) -> None:
    url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 15.0
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                time.sleep(0.25)
                webbrowser.open(url)
                return
        time.sleep(0.15)


def main() -> None:
    print("=" * 58)
    print("  TinyPDF LITE — Hızlı, Güvenli ve Çok Platformlu PDF Aracı")
    print(f"  Sistem: {platform.system()} ({platform.machine()})")
    print("=" * 58)

    venv_py = ensure_venv_and_deps()
    port = find_free_port(8000)
    url = f"http://127.0.0.1:{port}"

    print(f"[3/3] Sunucu başlatılıyor: {url}")
    print("      Tarayıcınız otomatik açılacak. Kapatmak için Ctrl+C veya bu pencereyi kapatın.\n")

    threading.Thread(target=open_browser_when_ready, args=(port,), daemon=True).start()

    env = os.environ.copy()
    env["TINYPDF_PORT"] = str(port)

    proc = subprocess.Popen([str(venv_py), str(MAIN_FILE)], cwd=str(ROOT_DIR), env=env)
    try:
        proc.wait()
    except KeyboardInterrupt:
        print("\nTinyPDF LITE kapatılıyor...")
        proc.terminate()
        try:
            proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    main()
