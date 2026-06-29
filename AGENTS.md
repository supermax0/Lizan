# AGENTS.md

## Cursor Cloud specific instructions

This repo is **Lizan Accounting** (نظام Lizan المحاسبي): a static, client-side Arabic (RTL) accounting/POS/booking web app. It is plain HTML + CSS + vanilla JS ES modules. There is **no package manager, no build step, no lint config, and no automated tests** — so there are no dependencies to install (the startup update script is intentionally a no-op).

### Running the app (dev)
- The pages use ES module `import`, so they **must be served over HTTP** — opening files via `file://` breaks module loading. Any static server works:
  - `python3 -m http.server 8000` from the repo root, then open `http://localhost:8000/login.html`.
- Default seeded login (created automatically in `localStorage` on first load): **`admin` / `admin123`** (super_admin); a `employee` / `emp123` (sales) account also exists. Seeding logic is in `assets/js/storage.js`.

### Non-obvious gotchas
- **Data layer is `localStorage`** (key `lizan_accounting_db_v1`), not a server DB. State is per-browser. Firebase Firestore sync (`assets/js/firestore-backup.js`) is optional cloud backup only and is not required to run/test.
- **Runtime CDNs:** Chart.js (jsdelivr) and the Firebase SDK (gstatic) load from CDNs at runtime, so the browser needs internet access for charts and cloud sync; the core app still functions without them.
- **Adding a customer lives on the Sales page** (`sales.html`, البيع والحجز) via the `+` button next to the customer field — not on `customers.html` (which is a search/list/analytics view). Phone numbers are validated to ~11 digits.
- The `p`, `p2`, and `Geo-fenced employee login system...` files are Arabic design/spec docs, not code.
