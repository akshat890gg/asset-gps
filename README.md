# AssetGPS — Offline QR-Based Inventory Locator (Frontend)

100% offline, zero-dependency frontend built from the **AssetGPS PRD** for Indian manufacturing MSMEs (Smart India Hackathon MVP).

## Highlights
- **Zero external CDNs or network calls** — works on an isolated Raspberry Pi Wi-Fi hotspot (`10.42.0.1`) or directly from `index.html`.
- **Real ISO/IEC 18004 QR Code Generator (`qr.js`)** — generates genuinely scannable QR SVGs (Error Correction Level M for dusty factory labels) with zero libraries.
- **4 Role-Focused Views**:
  1. **Scan** (Technician): Live camera QR scanner (`getUserMedia` + `BarcodeDetector` when supported), Web Audio scan beep, sub-50ms local lookup timer, clickable floor QR tags, and instant visual photo confirmation (with multi-part bin switcher & photo zoom).
  2. **Shelf Map**: Visual Rack A–D occupancy grid with filters (`All`, `In Stock`, `Low Stock`, `Out of Stock`, `Discrepancy Flagged`, `Multi-Part Bins`).
  3. **Admin & QR** (Storekeeper): Add/Edit/Delete parts & bins with rear-camera/file photo capture, bulk printable **A4 (3-col)** & **Thermal (50×30 mm)** QR Label Studio (`@media print` ready), audit trail, JSON backup, and demo reset.
  4. **Plant Impact** (Plant Manager / Owner): Interactive MSME ROI estimator, pure-SVG Before vs After search-time comparison chart, **SQLite WAL Mid-Write Power-Cut Simulator**, 2026–2029 roadmap, and Govt. initiative alignment.

## How to Run
- **Option 1 (Instant)**: Double-click [index.html](index.html) in any browser.
- **Option 2 (Local Server / Phone Testing over LAN)**:
  ```powershell
  python -m http.server 8080 --directory "C:\Users\aksha\.gemini\antigravity\scratch\assetgps-frontend"
  ```
  Then open `http://localhost:8080` (or `http://<your-ip>:8080` from an Android phone on the same Wi-Fi).
  Deep-link straight to a bin via `?bin=BIN-A01-01`.

## Files
- `index.html` — Semantic SPA shell & modals
- `styles.css` — Industrial design system (Light + High-Contrast Workshop Dark mode + `@media print` labels)
- `qr.js` — Offline pure-JS ISO/IEC 18004 QR SVG encoder (EC-M, GF(256) Reed-Solomon)
- `data.js` — Seeded authentic MRO inventory, racks, logs, and PRD roadmap data
- `app.js` — Client state engine, `localStorage` persistence, camera scanner, CRUD, ROI & WAL simulator
- `manifest.json` — Offline PWA manifest
- `assets/` — 5 realistic industrial spare-part shelf photographs (`bearing-6205.jpg`, `solenoid-valve.jpg`, `vbelt-b54.jpg`, `prox-sensor.jpg`, `mcb-breaker.jpg`)
