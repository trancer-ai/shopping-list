# 🛒 Shopping List App

A simple, fast, **offline-capable** shopping list web app with category sorting, PWA support, household-scoped multi-device sync, and barcode scanning — backed by a Node.js + PostgreSQL backend with live WebSocket updates.

---

## ✨ Features

- **Add, edit, delete** shopping list items: tap ✎, or swipe an item left on a phone, to change its name, quantity, note or category
- **📷 Barcode scanning**: scan a product with your phone's camera to prefill name, category and pack size before adding (see [Barcode Scanning](#-barcode-scanning) below)
- **Category tags** (F&V, Meat, Deli, Bakery, etc.) with colour coding
- Sort by **Category**, **Alphabetical**, **Most Recent**, or **Manual** order; each device remembers its choice
- **Drag to reorder**: hold an item and drag it on a phone, or click and drag with a mouse. This switches to Manual, which is one order shared by everyone
- **Offline mode**: once opened online, the app also opens without a signal (PWA + local IndexedDB cache)
- Robust sync with queued POST/PATCH/DELETE and safe replay
- **Live updates**: other connected devices see your changes instantly over WebSocket, no refresh needed
- Manual sync button with status indicators (e.g., Sync Pending)
- Undo last change (best-effort, local history)
- **Cleanup** menu: delete the checked items or the whole list, always with a confirmation that shows how many
- Household-scoped backend (PostgreSQL) — built for multi-device/multi-person use; no login UI yet, but the data model is already user/household-aware
- **Skins**: change the whole look with one server setting (see [Skins](#-skins))
- Docker & Docker Compose support
- Ready for GitHub Actions CI/CD with GHCR image publishing

---

## 📂 Repository Structure

```
shopping-list/
├─ client/                 # Frontend (Vite + React)
│  ├─ public/              # Service worker, manifest, PWA icons
│  │  └─ skins/            # One folder per skin
│  ├─ src/
│  │  ├─ App.jsx            # UI, local state, undo/history
│  │  ├─ Toolbar.jsx        # Sort, undo, scan, sync and the Cleanup menu
│  │  ├─ ItemList.jsx       # The list and drag to reorder (@hello-pangea/dnd)
│  │  ├─ itemOrder.js       # Sorting and manual order
│  │  ├─ styles.css         # The classic look and its named values
│  │  ├─ skinLayout.css     # The layout all other skins share
│  │  ├─ BarcodeScanner.jsx # Camera barcode decoding (@zxing/browser)
│  │  ├─ api.js             # HTTP client, offline queue, idempotency keys
│  │  ├─ ws.js               # WebSocket client for live updates
│  │  ├─ db.js               # IndexedDB cache
│  │  └─ main.jsx            # Bootstraps queue replay + SW registration
│  ├─ package.json
│  └─ vite.config.js
│
├─ server/                 # Backend (Express + PostgreSQL)
│  ├─ src/
│  │  ├─ db/               # Schema, connection pool, migration runner
│  │  ├─ repositories/     # Data access (SQL lives here only)
│  │  ├─ services/         # Business logic: idempotency, version conflicts, barcode lookup
│  │  ├─ integrations/     # External API wrappers (Open Food Facts)
│  │  ├─ realtime/         # WebSocket broadcaster
│  │  ├─ routes/           # Express routes
│  │  ├─ banner.js         # Downloads your own banner picture, if set
│  │  └─ skins.js          # Applies the chosen skin to the page and service worker
│  ├─ scripts/             # One-time scripts (e.g. SQLite → Postgres migration)
│  ├─ server.js            # Entrypoint: wires everything together
│  ├─ package.json
│  └─ .env.example
│
├─ docs/skins.md           # How to create a skin
├─ AGENTS.md               # Guidance for AI agents
├─ docker-compose.yml      # Multi-container stack (app + Postgres)
├─ Dockerfile              # Build container for deployment (client + server in one image)
├─ .github/workflows/      # Optional GitHub Actions CI/CD
├─ .gitignore
└─ README.md
```

---

## 🖥 Local Development

### Prerequisites
- [Node.js](https://nodejs.org/) v22.12+ (v24 LTS recommended)
- [npm](https://www.npmjs.com/) v8+
- [Docker](https://www.docker.com/) *(optional for containerized dev)*

---

### 1. Backend (server)
```bash
cd server
cp .env.example .env   # adjust settings if needed
npm install
npm start              # starts on http://localhost:3000
```

---

### 2. Frontend (client)
Open a second terminal:
```bash
cd client
npm install
npm run dev            # starts on http://localhost:5173
```

---

## 🐳 Run with Docker Compose
```bash
docker-compose up --build
```
This builds one image (the client is built and served as static files by the Express server, on the same port) and brings up Postgres alongside it — no separate database setup needed.

By default, `docker-compose.yml` publishes **no ports** — it's meant to sit behind a reverse proxy on a shared Docker network (see `external_net` in the compose file). For local/LAN access without a proxy, uncomment the `ports: - "3000:3000"` line under the `shoppinglist` service, then the app is available at `http://localhost:3000` (or `http://<your-LAN-IP>:3000` from another device). Camera-based barcode scanning requires HTTPS (a secure context) — see [Barcode Scanning](#-barcode-scanning) below.

To fully reset the database (remove all data and volumes):
```bash
docker-compose down -v
```

---

## 🔄 Offline & Sync

- Saved first, sent second: adds, ticks, moves and deletes are stored on the device and shown at once, then sent in the background. Edits from the popup wait up to 8 seconds for the server, so they can report a conflict, and are then queued.
- Weak signal: the app opens from its stored copy if the page takes more than 2 seconds, shows the saved list first, and retries waiting changes when it reconnects or is brought back to the front.
- Permanent client-generated IDs: every item gets a UUID and an idempotency key (`operationId`) at creation time, on the client. There's no temporary ID or server-side remapping — replaying a queued operation twice is safe because the server recognizes the repeated `operationId` and returns the original result instead of applying it again.
- Optimistic concurrency: updates carry the `version` the client last saw. If another client changed the item first, the server rejects the update (HTTP 409) with the current item instead of silently overwriting it.
- Replay on reconnect: On network recovery, the app replays the queue to the server, then does one reconciling fetch, then resumes listening for live updates over WebSocket.
- Overlapping changes: when a queued change meets a newer version on the server, only the fields that were changed are reapplied on top of it. Queued changes to an item that has since been deleted are dropped.
- Sorting happens on the device, so the chosen order also applies offline.
- Live updates: connected clients receive other clients' changes over WebSocket without needing to refresh.
- Refresh policy: The list refreshes automatically only when the queue is fully flushed to prevent items from “disappearing/reappearing” during sync.
- Status & manual sync: The UI shows sync status (e.g., Online (Synchronized) or Sync Pending) and includes a Sync button to trigger replay.
- Diagnostics: `getQueueLength()` is available in the client API for surfacing sync state in the UI if desired.

These changes improve reliability for concurrent, multi-device use and ensure edits are preserved without creating duplicate items.

---

## 👥 Households & real-time updates

The backend is household-scoped: every item belongs to a household, and `users`/`household_members` tables already exist in the schema (nullable, unused today) so real accounts can be turned on later without a data migration. Today there's a single implicit household and no login UI.

Every write broadcasts over WebSocket (`/ws`, same port as the HTTP API) to other clients connected to that household, so changes from one device appear on others without a manual refresh. The client auto-reconnects on disconnect.

---

## 📷 Barcode Scanning

Tap **Scan** to open the camera, point it at a product barcode, and the app prefills a confirmation dialog (name, category, pack size, qty, note) before adding the item — letting you correct or fill in anything before it's saved.

- Decoding happens entirely in the browser (`@zxing/browser`), so it works offline; only the **lookup** of what the barcode means needs a network call.
- Lookup order: your household's own previously-confirmed scans first (instant, no network call), then [Open Food Facts](https://world.openfoodfacts.org/) (a free, open product database) as a fallback.
- **Cache-on-confirm**: a barcode → product mapping is only saved to your household's shared history when you actually confirm adding the item — never on a raw lookup. This keeps the cache self-cleaning (only ever contains products a real person reviewed and approved) and means a correction you make in the dialog (e.g. shortening a long public-database name) is what's remembered next time, not the original public name.
- Requires a secure context (HTTPS, or `localhost`) — camera access is blocked by the browser otherwise.
- If camera access is denied or fails, the app falls back to a message and the normal manual add-item form still works.

---

## 🎨 Skins

The server's `SKIN` setting chooses the look for everyone. There is no picker in the app.

| `SKIN` | Look |
|---|---|
| `classic` (or not set) | The original look |
| `kpop` | K-Pop Shoppers |
| `zelda` | Hyrule Market |

**To switch:** change `SKIN` on the `shoppinglist` container and redeploy it. Each phone changes the next time the app is opened with a signal. If the name is misspelt, the app uses `classic` and says so in the container's log.

**To use your own banner picture** with any skin except `classic`, add these settings to the same container. The picture stays out of this repository and the published image.

| Setting | Meaning |
|---|---|
| `SKIN_BANNER` | The picture's web address. JPEG, PNG or WebP, up to 2 MB. About 1500px wide works well. |
| `SKIN_BANNER_FIT` | Optional. How to frame it: across, down and, for phones, zoom (100% or more). For example `0% 63% / 170%`. |

The server downloads the picture when it starts and gives it to each phone, which keeps a copy for offline use. If the download fails, the skin's own picture is shown, the container's log says why, and the server tries again every 5 minutes. Anyone who can open the app can see the picture, so check that you're allowed to use it.

**How it works**
- At startup the server reads `SKIN` and adds that skin's stylesheet, title and browser bar colour to the page, so there is no flash of another look.
- Each skin is a folder in `client/public/skins/` holding its values (colours, corners, shadows, font) and its pictures, but no layout. For example, K-Pop's banner picture is `client/public/skins/kpop/hero.jpg`, and its `--banner-art` value points to it.
- All skins share one layout, `client/src/skinLayout.css`, so they stay consistent. `classic` is built in and has no folder.
- Phones store the chosen skin, artwork included, so it works offline. Changing `SKIN` refreshes that copy.
- Tests check every skin for missing values, hard-to-read text, similar category colours, oversized files and links to other sites.

**To add a skin:** follow [docs/skins.md](docs/skins.md). It covers the rules, the steps and what to check. If you use an AI agent, put the palette file in `design/` and ask for a new skin. [AGENTS.md](AGENTS.md) points the agent to the guide.

---

## 🌐 Deployment
You can deploy the combined frontend + backend using:
- Docker
- Any Node.js hosting provider
- GitHub Actions (see `.github/workflows/`)

---

## 📜 License
MIT License.
