# DSW Piecework & Split Compiler v3.0 (Local Copy)

Complete local copy of `https://datacompiler.use-payroll.workers.dev/`, including UI, styling, PWA manifest/service worker, built-in master directory (119 employees, 72 routes), and all client-side Excel parsing, N-way split calculation, multi-route consolidation, and export functions.

## Files

- `index.html` - Application shell, 4 workspace tabs, setup cards, KPI strip, and modals
- `styles.css` - Light/dark theme variables, layout, tables, badges, and responsive styles
- `app.js` - Client-side DSW/UKG/Directory Excel parsing, N-way split engine, largest-remainder allocation, vehicle/role rules, multi-route consolidation, `localStorage` persistence, and SheetJS exports
- `master_data.js` - Built-in `window.MASTER_DATA` (72 routes across Burbank, Arcadia, Ventura; 119 employees)
- `manifest.json` & `icon.svg` - PWA manifest and vector icon
- `sw.js` - Offline-capable service worker (`dsw-compiler-v3.6`)
- `server.mjs` - Zero-dependency Node.js local static server

## Run Locally

```bash
node server.mjs
```

Then open `http://127.0.0.1:3000/` in your browser.

> Note: SheetJS (`xlsx.full.min.js`) and Google Fonts (`Inter`, `JetBrains Mono`) are loaded from their respective CDNs, matching the original site.
