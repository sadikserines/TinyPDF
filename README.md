# 📄 TinyPDF LITE

> *"Büyük işler başaran küçük araç."*

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/Vanilla%20JS-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.9%2B-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-555555?style=flat-square)
![Language](https://img.shields.io/badge/UI-TR%20%2F%20EN-e5322d?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-2ea44f?style=flat-square)

**TinyPDF LITE**, PDF ve Office belgelerini buluta yüklemeden doğrudan kendi bilgisayarınızda düzenlemenizi, birleştirmenizi ve organize etmenizi sağlayan hafif, ücretsiz ve yerel (Zero-Cloud) bir web aracıdır.

Temel PDF ve görsel işlemleri tamamen tarayıcı içinde (**Client-Side**) çalışır; Word, Excel ve PowerPoint dosyaları ise sadece yerel olarak çalışan Python/FastAPI servisi tarafından geçici bellek alanında PDF'e dönüştürülüp anında temizlenir.

---

## ✨ Özellikler

### 📑 Sayfa Yönetimi & İkili Görünüm
- **Belge (Normal) ve Izgara (Grid) Modları:** Detaylı çalışma için sürekli kaydırmalı belge görünümü, toplu düzenleme için ızgara görünümü.
- **Sürükle & Bırak Sıralama:** `SortableJS` destekli akıcı sayfa sıralama (hem sol küçük resim panelinde hem ızgara modunda).
- **Fiziksel Ölçekte Döndürme:** 90° döndürülen sayfalar küçülmeden gerçek en-boy oranını koruyarak yer değiştirir.
- **Sayfa Arası `+` Ekleme Menüsü:** İki sayfanın tam arasına başka bir belge veya önceki sayfanın boyutunu miras alan boş sayfa ekleme.
- **Toplu İşlemler & Geçmiş:** Çoğaltma, silme, ızgara modunda tüm sayfaları tek tıkla sola/sağa 90° döndürme, ekranın altındaki seçim çubuğundan toplu döndürme/silme/ayrı PDF olarak dışa aktarma, çok adımlı **Geri Al (`Ctrl+Z`)** ve **İleri Al (`Ctrl+Y`)**.
- **Akıllı İndirme Menüsü (`İndir | ⌄`):** Standart indirme, görüntü kalitesini ve düzenlemeleri koruyan **Sıkıştır ve İndir** (`PyMuPDF` + `Pillow`) ve doğrudan **Yazdır** seçenekleri.
- **Farklı Sayfa Boyutu Uyumu:** A4, US Letter, yüksek DPI taranmış belgeler ve 16:9 sunum slaytları aynı belgede oranları bozulmadan tutarlı ölçekle görüntülenir.

### ✏️ PDF Düzenleme Araçları
- **Metin (`Text`):** Satır içi düzenlenebilir metin kutusu; font, boyut, renk, arka plan dolgusu, kalınlık, hizalama, opaklık ve döndürme seçenekleri.
- **Çiz (`Draw`):** Kalem, fosforlu kalem ve silgi. Çizimler bittikten sonra bağımsız vektör nesne olarak seçilebilir, taşınabilir, boyutlandırılabilir ve düzenlenebilir.
- **Metin İşaretle (`Highlight`):** Seçili metin üzerinde **Vurgula**, **Altını Çiz**, **Üstünü Çiz** ve **Dalgalı Çizgi** (tarayıcı içinde `PDF.js` TextLayer üzerinden; taranmış sayfalarda sürükleyerek).
- **Şekil (`Shape`):** Dikdörtgen, daire, konuşma balonu, onay (`✓`), çarpı (`✕`), çizgi ve ok. Kapalı şekillerin içine çift tıklayarak metin yazılabilir.
- **Karala (`Redact`):** Hassas alanları kalıcı siyah kutuyla kapatır; düzenleme sırasında fareyle üzerine gelindiğinde alttaki alanı önizler, PDF çıktısında tam opak basar.
- **Resim (`Image`):** Belgeye görsel/imza ekleme, boyutlandırma, döndürme, opaklık ayarlama ve görsel değiştirme.
- **Filigran (`Watermark`):** Metin veya logo filigranı; merkez, köşe veya çapraz döşeme (mozaik), açı, opaklık ve sayfa kapsamı (tüm sayfalar / sadece aktif sayfa).

### 🔄 Geniş Format Desteği ve Yerel Gizlilik
- **Desteklenen Formatlar:** `.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.doc`, `.docx`, `.xls`, `.xlsx`, `.csv`, `.ppt`, `.pptx`, `.odt`, `.ods`, `.odp`, `.rtf`.
- **Harici Office Kurulumu Gerektirmez:** Sistemde LibreOffice veya Windows MS Office varsa otomatik kullanır; yoksa gömülü saf Python motoru (`PyMuPDF` + `Pillow` + `python-docx` + `openpyxl` + özel DrawingML `.pptx` dönüştürücü) devreye girer.
- **Tarayıcı İçi Yedek Dönüştürücü:** Yerel sunucu kapalıyken `index.html` doğrudan açılsa bile `.docx`, `.xlsx`, `.csv` ve `.pptx` dosyaları tarayıcıda işlenebilir.
- **Metin Seçme & Belge İçi Arama:** `PDF.js` TextLayer ile metin kopyalama ve `Ctrl+F` ile belge genelinde anlık arama.

### 🎨 Arayüz & Kişiselleştirme
- **Otomatik Dil Desteği (`TR` / `EN`):** Tarayıcı diline göre Türkçe veya İngilizce açılır; üst bardan tek tıkla değiştirilebilir.
- **Aydınlık / Karanlık Tema:** Sistem ve kullanıcı tercihine duyarlı tema geçişi.
- **Daraltılabilir Küçük Resim Paneli:** Sol panel kenar şeridinden veya `Ctrl+1` ile açılıp kapatılabilir.

---

## 🚀 Kurulum ve Çalıştırma

### Gereksinimler
- **Python 3.9+** ([python.org](https://www.python.org/downloads/))
- Modern bir web tarayıcısı (Chrome, Edge, Firefox, Safari)

> İlk çalıştırmada `start.py` otomatik olarak `.venv` sanal ortamını oluşturur, `backend/requirements.txt` bağımlılıklarını kurar, uygun bir yerel port seçer ve uygulamayı tarayıcınızda açar.

### Tek Tıkla Başlatma

| İşletim Sistemi | Çalıştırma Yöntemi |
| --- | --- |
| **Windows** | `Start_Windows.bat` dosyasına çift tıklayın |
| **macOS** | `Start_Mac.command` dosyasına çift tıklayın *(ilk seferde `chmod +x Start_Mac.command` gerekebilir)* |
| **Linux** | Terminalde `chmod +x Start_linux.sh && ./Start_linux.sh` çalıştırın |

### Terminalden Manuel Başlatma

```bash
git clone https://github.com/sadikserines/TinyPDF.git
cd TinyPDF
python start.py
```

*(macOS ve Linux'ta `python3 start.py` komutunu kullanabilirsiniz.)*

---

## ⌨️ Klavye Kısayolları

| Kısayol | İşlev |
| --- | --- |
| `Ctrl + Z` | Son işlemi geri al |
| `Ctrl + Y` / `Ctrl + Shift + Z` | Geri alınan işlemi ileri al |
| `Ctrl + F` | Belge içi metin aramayı aç |
| `Ctrl + 1` | Sol küçük resim panelini aç / kapat |
| `Ctrl + Mouse Scroll` | Belge önizlemesinde yakınlaştır / uzaklaştır |
| `+` / `-` / `0` | Yakınlaştır / Uzaklaştır / `%100` sıfırla |
| `←` / `→` | Önceki / Sonraki sayfaya geç |
| `R` | Aktif sayfayı 90° döndür |
| `Delete` | Seçili düzenleme nesnesini veya aktif sayfayı sil |
| `Esc` | Açık araç modunu, menüyü veya seçimi kapat |

---

## 🏗️ Proje Yapısı

```text
TinyPDF/
├── index.html                 # Ana arayüz şablonu (Belge & Izgara görünümü, araç çubukları)
├── start.py                   # Çok platformlu otomatik kurulum ve başlatıcı
├── Start_Windows.bat          # Windows tek tık başlatıcı
├── Start_Mac.command          # macOS tek tık başlatıcı
├── Start_linux.sh             # Linux başlatıcı script
├── css/
│   └── style.css              # Aydınlık/karanlık tema ve tüm arayüz stilleri
├── js/
│   ├── app.js                 # Ana uygulama kontrolcüsü, sayfa state'i, zoom, arama, undo/redo
│   ├── pdfHandler.js          # PDF.js render, PDF-lib derleme/export ve tarayıcı içi dönüştürücü
│   ├── annotations.js         # Metin, çizim, şekil, karalama, resim ve filigran motoru
│   ├── apiClient.js           # Yerel FastAPI sağlık kontrolü ve dönüştürme istemcisi
│   └── i18n.js                # Türkçe / İngilizce dil yönetimi
└── backend/
    ├── main.py                # FastAPI yerel sunucu ve çok motorlu Office -> PDF servisi
    ├── pptx_renderer.py       # Saf Python DrawingML PPTX -> PDF görsel motoru
    └── requirements.txt       # Python bağımlılıkları
```

---

## 🛠️ Kullanılan Teknolojiler

| Katman | Teknoloji | Kullanım Amacı |
| --- | --- | --- |
| **Frontend** | HTML5, CSS3, Vanilla JS | Framework bağımlılığı olmadan hafif ve hızlı arayüz |
| **PDF Render & Metin** | [PDF.js](https://mozilla.github.io/pdf.js/) | Yüksek DPI Canvas önizleme, küçük resimler ve metin seçimi |
| **PDF Derleme** | [PDF-lib](https://pdf-lib.js.org/) | Tarayıcı içinde sayfa birleştirme, döndürme, katman gömme ve dışa aktarma |
| **Sürükle & Bırak** | [SortableJS](https://sortablejs.github.io/Sortable/) | Animasyonlu sayfa sıralama deneyimi |
| **Tarayıcı Yedekleri** | Mammoth.js, SheetJS, JSZip, html2canvas | Sunucusuz ortamda Office önizleme/dönüştürme yedeği |
| **Yerel Backend** | FastAPI, Uvicorn | Yerel dosya sunumu ve Office → PDF dönüştürme endpoint'i |
| **Python Dönüştürme** | PyMuPDF, Pillow, python-docx, openpyxl | Platform bağımsız, harici Office gerektirmeyen belge dönüşümü |

---

## 📝 Geliştirme Notları

Bu projeyi geliştirirken özellikle karşılaşılan ve çözülen birkaç teknik detay:

- **Çıktı PDF Boyutu Optimizasyonu:** Çok sayfalı belgeleri `pdf-lib` ile birleştirirken sayfaları tek tek kopyalamak yerine aynı kaynak belgeden gelen sayfaları toplu (`batch`) `copyPages()` ile kopyalayarak ortak font ve görsel kaynaklarının tekrar edilmesini önledim (örnek 4 belgeli birleştirmede çıktı boyutu ~%50 küçüldü).
- **Karışık Boyutlu PDF Desteği:** Yüksek DPI taranmış belgeler, US Letter, A4 ve 16:9 sunumlar bir arada açıldığında belge görünümünün bozulmaması için uzun kenar referanslı ölçekleme ve referans boyutu miras alan boş sayfa mantığı eklendi.
- **Saf Python PPTX Çizim Motoru:** Harici LibreOffice kurulu olmayan sistemlerde de `.pptx` sunumlarının arka plan, görsel kırpma maskesi, gradyan ve gömülü yazı tipleriyle doğru çıkması için `backend/pptx_renderer.py` modülü yazıldı.
- **v1.1 İyileştirmeleri:** Üst üste vurgulamalarda siyah metni korumak için CSS ve PDF çıktısında gerçek `Multiply` harmanlama katmanına geçildi; tekrar çizilen alt/üst/dalgalı çizgiler tekilleştirildi; `İndir | ⌄` menüsüne akıllı PDF sıkıştırma (`/api/compress` + tarayıcı yedeği) ve yazdırma eklendi; tüm düzenleme ve filigran katmanları Izgara ve Sol Panel küçük resimlerinde canlı gösterilmeye başlandı.

---

## 📜 Lisans

Bu proje eğitim, portfolyo ve kişisel kullanım amaçlı geliştirilmiş olup [MIT Lisansı](LICENSE) ile paylaşılmaktadır.
