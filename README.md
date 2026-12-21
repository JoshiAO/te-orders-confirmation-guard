<div align="center">
  <img src="./icons/icon128.png" alt="TE Orders Confirmation Guard Logo" width="96" height="96" />

  <h1>TE Orders Confirmation Guard</h1>
  <p>
    <strong>A Manifest V3 Google Chrome Extension that protects warehouse encoders from confirming or transacting Out-of-Stock (OOS) SKUs.</strong>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-9333ea?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/Version-1.0.0-c026d3?style=for-the-badge" alt="Version 1.0.0" />
    <img src="https://img.shields.io/badge/Excel%20%2F%20CSV-SheetJS-16a34a?style=for-the-badge" alt="SheetJS Excel Import" />
    <img src="https://img.shields.io/badge/Author-Joshua%20Alforque%20Ocampo-1c1d24?style=for-the-badge" alt="Author" />
  </p>
</div>

---

## Overview

**TE Orders Confirmation Guard** scans active order confirmation pages (such as Distributor Management Systems / TradeEdge) against your up-to-date warehouse **Out-of-Stock SKU list**. Matched items are highlighted directly on the page alongside a floating **Top-Right Findings** panel, allowing encoders to locate, inspect, and mark each finding as **Cleared & Verified** before completing transactions.

---

## Key Features

### SKU Management & Excel Import
- **Manual Entry** — Quickly add a `SKU Code` with an optional `Description` (inline edit, delete, live search, and safe 2-click Clear All).
- **Excel & CSV Import (`.xlsx`, `.xls`, `.csv`)** — Powered by locally bundled SheetJS (`lib/xlsx.full.min.js`) with automatic header detection (falls back to Column A = SKU, Column B = Description).
- **Flexible Import Modes** — Switch between **Add / Merge** (deduplicates SKUs and updates descriptions) and **Override All** (replaces the full list).
- **Built-in Template Export** — Download a ready-to-fill `.xlsx` sample template straight from the popup.

### Accurate Page Scanning & Highlighting
- **Case-Insensitive Exact-Token Matching** — Prevents false positives (e.g., `123` will not match `1234` or `ABC-123`).
- **Deep DOM Coverage** — Scans visible text nodes, HTML table cells, form inputs (`<input>`, `<textarea>`, `<select>`), and accessible iframes.
- **Row + Badge Highlighting** — Highlights both the matched SKU and its containing table row, automatically handling narrow `overflow: hidden` grid cells cleanly.
- **Auto-Close Popup on Scan** — Clicking **Find SKU** automatically closes the extension popup so the Top-Right Findings panel and highlighted rows are immediately visible.

### Interactive Top-Right Findings Overlay & Verification Checkmarks
- **Shadow DOM Isolated, Draggable & Collapsible** — Styled cleanly without colliding with the host web app's CSS.
- **Jump-to-Match Cycling** — Click any matched SKU in the Findings panel to smoothly scroll to and pulse each occurrence on the page.
- **Clickable `✓` Cleared & Verified Checkmarks** — Every highlighted finding on the page includes an inline `✓` button (protected against accidental row click-through). Clicking `✓` turns the finding and its row **green**, syncing live progress (e.g., `✓ 6/8`) in the Top-Right Findings panel.
- **All Clear Confirmation** — Displays a green confirmation banner when `0` out-of-stock SKUs are detected.

### License Activation & Security
- **SHA-256 Activation Verification** — Verifies hashed activation codes against Firestore with an engraved project check (`gchExtTEOCG`).
- **Boot Re-Verification + 7-Day Offline Grace Period** — Re-checks license status on Chrome startup with a 7-day offline grace cache if temporarily disconnected; locks immediately with a **Contact the Author** link if deactivated.
- **Hardened MV3 Architecture** — Strict `content_security_policy`, extension-page-only IPC enforcement, and local storage tamper detection.

---

## Installation (For Encoders / End Users)

1. Go to the [**Releases**](../../releases) page and download the latest `TE-Orders-Confirmation-Guard-v1.0.0.zip`.
2. Extract the `.zip` archive to a permanent folder on your computer.
3. Open Google Chrome and navigate to `chrome://extensions`.
4. Toggle **Developer mode** on (top-right corner).
5. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
6. Pin **TE Orders Confirmation Guard** to your toolbar, open it, and enter your **Activation Code**.

---

## Workflow

1. **Load OOS SKUs** — Enter SKUs manually or import your warehouse's Out-of-Stock `.xlsx` / `.csv` list (**Add / Merge** or **Override All**).
2. **Scan Active Order Page** — Click **Find SKU**; the popup closes automatically and highlights every matching OOS item on screen.
3. **Verify Each Finding** — Use the Top-Right Findings panel to jump across occurrences, and click the inline **`✓`** button beside each finding as you resolve or verify it (turns **green**).
4. **Clear** — Click **Clear** on the Findings panel (or **Clear Page** in the popup) to restore the page cleanly.

---

## Developer Build Guide

This repository contains **zero hardcoded credentials**. Real Firebase configuration is stored locally in a gitignored `config.local.json` and injected at build time.

### Prerequisites
- [Node.js](https://nodejs.org/) v18+

### Setup & Build
```bash
# 1. Install dev dependencies (esbuild & javascript-obfuscator)
npm install

# 2. Create your local config from the template and fill in your Firebase projectId & apiKey
cp config.example.json config.local.json

# 3. Build the standard bundled + minified distribution package (Chrome Web Store compliant)
npm run build

# Optional: Build the private/internal obfuscated package (NOT for Chrome Web Store)
npm run build:private
```

### Build Outputs
- `dist/unpacked/` & `dist/TE-Orders-Confirmation-Guard-v1.0.0.zip` — Standard bundled & minified build.
- `dist/unpacked-private/` & `dist/TE-Orders-Confirmation-Guard-v1.0.0-private.zip` — Private internal obfuscated build.

---

## Project Structure

```text
TE Orders Confirmation Guard/
├── icons/                  # Extension icons (16, 48, 128)
├── lib/                    # Locally bundled SheetJS (xlsx.full.min.js)
├── scripts/
│   └── build-dist.mjs      # esbuild bundler, config injector & zip packager
├── src/
│   ├── background.js       # MV3 service worker (license check, grace period, IPC)
│   ├── config.js           # Build-time config decoder, SHA-256 & integrity helpers
│   ├── content.js          # Multi-frame DOM scanner, highlighter & Findings overlay
│   ├── popup.html          # Extension popup markup
│   ├── popup.css           # Custom JoshiAO-inspired UI theme
│   └── popup.js            # Popup state, manual CRUD & Excel/CSV import logic
├── config.example.json     # Credential template (no secrets)
├── manifest.json           # Chrome Extension Manifest V3 configuration
├── package.json            # Build scripts & dev dependencies
├── LICENSE                 # Proprietary copyright notice
└── README.md
```

---

## Author & Copyright

**Joshua Alforque Ocampo**  
Website & Contact: [https://eikofisherman.web.app/contact](https://eikofisherman.web.app/contact)

Copyright &copy; 2026 **Joshua Alforque Ocampo**. All Rights Reserved. See [LICENSE](./LICENSE) for details.

