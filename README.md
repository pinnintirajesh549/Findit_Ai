# FindIt AI – Intelligent Lost & Found Detective

An AI-assisted Lost & Found web platform built with **HTML, CSS, Vanilla JavaScript, Node.js, and Express**. Users can report lost or found items with validated image uploads, search and filter public listings, discover possible Lost–Found matches (using Google Gemini when configured or an automatic local rule-based fallback), submit private ownership verification claims, and coordinate human-reviewed item recovery.

---

## Features

1. **Home Page (`/`)**
   - Responsive, accessible landing page explaining how FindIt AI works.
   - Quick buttons for **Report Lost Item**, **Report Found Item**, and **Browse Dashboard**.
   - Live **System Status** panel powered by `GET /api/health` that honestly reports runtime mode (`local` vs `production`) and whether Gemini is configured.

2. **Report an Item (`/report.html`)**
   - Report either a **Lost** or **Found** item with item name, category, description, date, approximate location, and optional photo.
   - Live image preview with strict client- and server-side validation: **JPEG, PNG, and WebP only, max 5 MB**, verified by both MIME type and file header magic bytes.
   - **Private Ownership & Safety Details** (`exactLocation`, `privateDetails`, `reporterName`, `reporterContact`) are stored separately from public fields and never returned on public listings.

3. **Public Item Dashboard (`/dashboard.html`)**
   - Live statistics (**Total Reported**, **Total Lost**, **Total Found**).
   - Real-time search by item name, **All / Lost / Found** toggle filters, and category filter.
   - Accessible **View Details** modal showing public fields only, plus loading skeletons, empty states, and error retry states.

4. **AI & Rule-Based Matching (`/api/matches`)**
   - Compares **Lost** reports against **Found** reports only (never Lost-to-Lost or Found-to-Found).
   - Uses **Google Gemini (`gemini-2.5-flash` via `@google/genai`)** server-side when `GEMINI_API_KEY` is configured—sending **only public fields**, never private clues or contacts.
   - Automatically runs a weighted **local rule-based matcher** (category, item name, description keywords, approximate location, and date proximity) whenever `GEMINI_API_KEY` is unconfigured or Gemini is unavailable.
   - Labels suggestions clearly as **"Possible Match (Needs Verification)"**.

5. **Ownership Verification & Recovery Workflow (`/api/claims`)**
   - Tailored private verification questions generated from the Found item's private clues without revealing clue text.
   - Duplicate active claim prevention and blocking of claims on already-`Recovered` items.
   - Claim statuses: `Pending`, `Under Review`, `Approved`, `Rejected`.
   - Human-controlled authorization: only an authorized reviewer (`REVIEWER_CODE`) can inspect private verification packets or approve/reject claims; rate-limited against brute-force attempts.
   - Two-step recovery confirmation: item status updates to **`Recovered`** only after a claim is `Approved` and confirmed via the claimant's one-time `claimantCode` or the `reviewerCode`.

---

## Project Architecture

```text
findit-ai/
├── .dockerignore              # Excludes local data, tests, secrets from container
├── .env.example               # Environment variable template (safe for GitHub)
├── .gitignore                 # Excludes .env, node_modules, local-data, keys
├── Dockerfile                 # Non-root Node 22 Alpine container for Cloud Run
├── package.json               # Dependencies and scripts
├── README.md                  # Documentation
├── public/                    # Static frontend served by Express
│   ├── index.html             # Home page
│   ├── report.html            # Report Lost / Found item page
│   ├── dashboard.html         # Dashboard, Possible Matches & Claims UI
│   ├── css/
│   │   ├── styles.css         # Core design system & report form styles
│   │   ├── dashboard.css      # Dashboard cards, filters, modal styles
│   │   ├── matches.css        # Possible Matches UI styles
│   │   └── claims.css         # Ownership Claims & Recovery UI styles
│   └── js/
│       ├── nav.js             # Mobile menu toggle
│       ├── api.js             # Shared fetch wrapper
│       ├── home.js            # Live /api/health status card
│       ├── report.js          # Validation, image preview, form submission
│       ├── dashboard.js       # Public item board, search, filters, modal
│       ├── matches.js         # Possible Matches UI
│       └── claims.js          # Claim submission, reviewer & recovery modals
├── src/                       # Backend (Node.js + Express)
│   ├── app.js                 # Express app, CSP/security headers, routes, error handler
│   ├── server.js              # Server entrypoint + graceful SIGTERM/SIGINT shutdown
│   ├── config/
│   │   ├── env.js             # Environment loading and mode detection
│   │   └── firebase.js        # Firebase integration boundary (for future Firestore/Storage)
│   ├── middleware/
│   │   ├── upload.js          # Multer memory upload + 5 MB + magic-byte image checks
│   │   ├── validate.js        # Public/private item payload validation
│   │   └── rateLimit.js       # Sliding-window rate limiter on auth endpoints
│   ├── routes/
│   │   ├── health.js          # GET /api/health
│   │   ├── items.js           # GET/POST /api/items
│   │   ├── matches.js         # GET /api/matches, POST /api/matches/find
│   │   └── claims.js          # Verification questions, claims, review & recovery API
│   ├── services/
│   │   ├── storageService.js  # Local disk upload persistence (Storage boundary)
│   │   ├── itemService.js     # Locked JSON persistence & toPublicItem() privacy filter
│   │   ├── aiService.js       # Rule-based + Google Gemini matching with fallback
│   │   └── claimService.js    # Locked claims persistence, auth checks & recovery logic
│   └── utils/
│       └── fileLock.js        # Per-file async mutex and atomic JSON writer
└── tests/                     # Automated test suite (node --test)
    ├── health.test.js
    ├── validation.test.js
    ├── items.test.js
    ├── dashboard.test.js
    ├── matches.test.js
    ├── claims.test.js
    └── hardening.test.js
```

---

## Local Setup & Running (Windows PowerShell)

### Prerequisites
- **Node.js 22+** (verified on Node.js `v26.15.0`)
- **npm** (note: if PowerShell script execution policy blocks `npm`, use `npm.cmd`)

### 1. Install Dependencies
```powershell
npm.cmd install
```

### 2. Optional Environment File
Local development mode works out of the box with **no external keys required**. If you want to customize settings or add a Gemini key:
```powershell
Copy-Item .env.example .env
```

### 3. Start the Server
```powershell
npm.cmd start
```
For auto-restart on file edits:
```powershell
npm.cmd run dev
```
Open **http://localhost:3000/** in Chrome.

- In local mode without `REVIEWER_CODE` set in `.env`, the default local reviewer authorization code is `FINDIT-REVIEW-2026`.
- Local items, claims, and uploaded images are saved in `local-data/` (excluded from Git via `.gitignore`).

---

## Environment Variables

| Variable | Default (Local) | Required in Production? | Description |
| --- | --- | --- | --- |
| `PORT` | `3000` | Injected by Cloud Run (`8080`) | HTTP port Express listens on (`0.0.0.0`) |
| `NODE_ENV` | `development` | Yes (`production`) | Node runtime environment |
| `APP_MODE` | `local` | Yes (`production` or `local`) | Separates local dev mode from production checks |
| `REVIEWER_CODE` | `FINDIT-REVIEW-2026` (local only) | **Yes** | Secret code required to inspect private clues and approve/reject claims |
| `GEMINI_API_KEY` | *(blank)* | Optional (falls back to rule-based) | Server-side Google Gemini API key (keep in Secret Manager / `.env`, never in frontend) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Optional | Gemini model ID used by `aiService.js` |
| `FIREBASE_PROJECT_ID` | *(blank)* | Required once Firestore is enabled | Firebase / GCP project ID |
| `FIREBASE_STORAGE_BUCKET` | *(blank)* | Required once Cloud Storage is enabled | Firebase Storage bucket name |
| `GOOGLE_APPLICATION_CREDENTIALS` | *(blank)* | Required outside GCP IAM | Path to service account JSON (never commit to Git) |

---

## API Endpoints

### Health
- `GET /api/health` — Returns server status, active mode (`local` / `production`), and honest database/storage/AI status.

### Items
- `GET /api/items?type=lost|found&category=...` — Lists public item reports (strips all `private` fields).
- `GET /api/items/:id` — Returns a single public item report.
- `POST /api/items` — Submits a `multipart/form-data` report with optional `image` (JPEG/PNG/WebP, max 5 MB).

### Matching
- `GET /api/matches?itemId=...&minScore=40` — Compares Lost and Found items using Gemini (if configured) or rule-based matching.
- `POST /api/matches/find` — Runs matching with JSON body `{ itemId?, minScore? }`.

### Claims & Recovery
- `GET /api/claims?foundItemId=...&status=...` — Lists public claim summaries (never exposes private clues, answers, contacts, or codes).
- `GET /api/claims/questions?foundItemId=...` — Returns verification prompts without leaking private clues.
- `POST /api/claims` — Submits an ownership claim; returns a one-time `claimantCode`.
- `POST /api/claims/:id/inspect` — *(Reviewer auth required via `x-reviewer-code`)* Returns claimant answers alongside private Found item clues for human verification.
- `PATCH /api/claims/:id/status` — *(Reviewer auth required via `x-reviewer-code`)* Updates status to `Pending`, `Under Review`, `Approved`, or `Rejected`.
- `POST /api/claims/:id/recover` — *(Requires `Approved` status + valid `claimantCode` or `reviewerCode`)* Confirms handoff and updates item status to `Recovered`.

---

## Security & Privacy Protections

- **Strict Public/Private Separation:** `toPublicItem()` and `toPublicClaim()` strip `exactLocation`, `privateDetails`, reporter/claimant contacts, verification answers, and authorization codes from all public endpoints and Gemini prompts.
- **Image Upload Hardening:** Enforces a 5 MB limit and verifies actual JPEG/PNG/WebP magic bytes via `multer.memoryStorage()` before writing to disk; `/uploads` disables directory indexing and dotfiles.
- **Authorization & Rate Limiting:** Reviewer actions verify `REVIEWER_CODE` using SHA-256 constant-time comparison (`crypto.timingSafeEqual`) and are protected by a sliding-window rate limiter (`429 Too Many Requests`).
- **HTTP Security Headers:** Disables `X-Powered-By` and sets `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy`.
- **Atomic Concurrency-Safe Writes:** Local JSON persistence uses per-file async locks and unique temporary files before rename.

---

## Automated Testing

Run the full test suite with Node's built-in test runner:
```powershell
npm.cmd test
```

---

## Google Cloud Run Deployment Preparation

The project includes a production-ready [Dockerfile](file:///c:/my%20projects/Lost%20%26%20found/Dockerfile) and [.dockerignore](file:///c:/my%20projects/Lost%20%26%20found/.dockerignore), listens on `0.0.0.0:$PORT`, and handles `SIGTERM` for graceful shutdown.

> **Important Note Before Cloud Deployment:** Currently, items, claims, and images persist to local disk (`local-data/`). Because Cloud Run container filesystems are ephemeral across restarts and scaling, you should wire **Firebase Firestore** and **Firebase Cloud Storage** into `itemService.js`, `claimService.js`, and `storageService.js` before relying on Cloud Run for persistent production data.

When you are ready to deploy later (explicitly run by you when approved):
1. Set `REVIEWER_CODE` and `GEMINI_API_KEY` in Google Secret Manager (do **not** bake `.env` into the image).
2. Build and deploy with Google Cloud CLI (`gcloud run deploy`) targeting port `8080`.
