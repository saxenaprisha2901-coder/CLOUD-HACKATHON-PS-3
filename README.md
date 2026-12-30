# CampusDrive

## 1. Project Overview

- **Project Name:** CampusDrive
- **Student Name:** Prisha Saxena
- **University Roll Number:** `2500320100863`
- **Section:** CSE 2
- **Problem Chosen:** Problem 3 — CampusDrive
- **Summary (≤ 15 words):** Multi-tenant SaaS file vault with quotas, versions, deduplication, previews, and expiring share links.

---

## 2. System Parameters

All required system parameters are centralized in a **single config file**: [`backend/src/config.js`](backend/src/config.js) (`SYSTEM_PARAMS`).

| Parameter | Required Value | Config Constant (`backend/src/config.js`) |
| --- | --- | --- |
| Quota per tenant | **15 MB** | `SYSTEM_PARAMS.QUOTA_BYTES` (`15 * 1024 * 1024`) |
| Share-link expiry | **10 minutes** | `SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES` (`10`) |
| Versions kept | **3** (older deleted automatically) | `SYSTEM_PARAMS.MAX_VERSIONS_KEPT` (`3`) |
| Allowed file types | **PDF, PNG, JPG, and DOCX** | `SYSTEM_PARAMS.ALLOWED_EXTENSIONS` (+ MIME & magic-byte checks) |

### Bonus Features Implemented
- **Content-hash deduplication:** Files are hashed with SHA-256 and deduplicated per tenant (`storage_objects` table with `ref_count`), so identical files are stored once in cloud object storage and counted once toward quota.
- **Usage chart over time:** Every upload, restore, prune, and delete logs a row in `usage_snapshots`, rendered as a live Recharts area chart comparing actual stored bytes vs. logical pre-dedup bytes.
- **In-browser PDF & image previews:** Authenticated inline streaming via `GET /api/files/:id/preview` rendered in a modal for PDF, PNG, and JPG files.
- **Optional AI PDF tags & summary:** When `HF_API_TOKEN` (card-free Hugging Face Inference API) is set, uploaded PDFs automatically receive keyword tags and a short summary.

---

## 3. Technical Architecture

![CampusDrive Architecture Diagram](docs/architecture-diagram.svg)

*(PNG export for form submission: [`docs/architecture-diagram.png`](docs/architecture-diagram.png))*

| Layer | Service / Platform | Service Model | Deployment Model | Why This Model & Choice |
| --- | --- | --- | --- | --- |
| **Frontend (UI)** | React + Vite + Tailwind on **Vercel Hobby** | **PaaS** | Public Cloud | Zero server management; builds and deploys static assets globally from GitHub with instant HTTPS and free bandwidth. |
| **Backend (API)** | Node.js + Express on **Render Free** | **PaaS** | Public Cloud | Managed container runtime with automatic GitHub deploys and env-var secrets. Completely stateless — uses `multer.memoryStorage()` so zero files touch the ephemeral server disk. |
| **Database** | **Supabase Postgres** (Free Tier) | **PaaS** (DBaaS) | Public Cloud | Managed PostgreSQL storing tenant metadata, users, SHA-256 object references, versions, share links, audit logs, and usage snapshots. Survives backend restarts. |
| **Object Storage** | **Supabase Storage** (Private Bucket) | **PaaS** (Object Storage as a Service) | Public Cloud | Durable cloud blob storage accessed over HTTPS with key `<tenantId>/<sha256>.<ext>`. Never loses files when Render sleeps or redeploys. |
| **Source Control & CI/CD** | **GitHub** (Public Repo) | **SaaS** | Public Cloud | Hosts code history, triggers automatic redeploys, and keeps secrets out of source code. |
| **Optional AI Bonus** | **Hugging Face Inference API** | **SaaS / PaaS** | Public Cloud | Card-free summarization endpoint for PDFs; cleanly disabled when `HF_API_TOKEN` is unset. |

> **Stateless Design:** No uploaded file, session, or counter lives in server memory or on the local disk. Restarting or redeploying the Render service loses zero data.

---

## 4. Proof of Zero Cost

| Service | Tier Used | Free Allowance | Cost |
| --- | --- | --- | --- |
| Vercel | Hobby Free | ~100 GB bandwidth / month | ₹0 |
| Render | Free Web Service | 750 instance hours / month | ₹0 |
| Supabase Postgres | Free Tier | 500 MB database storage | ₹0 |
| Supabase Storage | Free Tier | 1 GB object storage, 5 GB egress | ₹0 |
| GitHub | Free Public Repo | Unlimited public repos | ₹0 |
| Hugging Face (optional) | Free Inference Tier | Free rate-limited inference | ₹0 |

**Zero-cost confirmation:** No credit or debit card was entered on any platform, and no paid or pay-as-you-go plan was started.

---

## 5. Scaling to 800 Users

If all **800 students** open CampusDrive simultaneously (e.g., during a campus fest or assignment deadline):

1. **What fails first:**
   - **Render Free single instance (512 MB RAM, 0.1 CPU):** Because uploaded files buffer in RAM (`multer.memoryStorage()`), dozens of concurrent 5–10 MB uploads would cause high memory pressure and out-of-memory restarts first, and cold-start wakeups (~60 s) would slow the initial wave.
   - **Postgres connection pool & row lock contention:** Simultaneous uploads within the *same* tenant serialize on `SELECT ... FOR UPDATE` on that tenant's row. Supabase Free also limits concurrent DB connections.
   - **Supabase Storage egress (5 GB/month free):** Large repeated downloads of PDFs/images would hit the monthly bandwidth cap if uncached.
2. **How elasticity handles it:**
   - **Horizontal auto-scaling & stateless API:** Since zero state lives on disk or in memory, running multiple backend replicas behind a load balancer (or moving handlers to serverless functions) immediately scales CPU and throughput.
   - **Direct-to-object-storage presigned URLs:** Moving file bytes directly from the browser to cloud object storage removes upload/download memory pressure from the API server entirely.
   - **Connection pooling (PgBouncer) & CDN caching:** Putting Supabase's transaction pooler in front of Postgres and a CDN edge cache in front of read-heavy downloads handles hundreds of concurrent students effortlessly.
   - **Async background workers:** Moving PDF AI summarization to a queue prevents slow external API calls from holding open HTTP requests.

---

## 6. Setup and API

### Local Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/saxenaprisha2901-coder/CLOUD-HACKATHON-PS-3.git
   cd CLOUD-HACKATHON-PS-3
   ```
2. **Configure environment variables**
   - Copy `backend/.env.example` → `backend/.env` and fill in your Supabase Postgres + Storage values.
   - Copy `frontend/.env.example` → `frontend/.env` (optional in local dev since Vite proxies `/api`, `/s`, `/health` to `http://localhost:4000`).
3. **Run the backend**
   ```bash
   cd backend
   npm install
   npm test        # runs automated verification suite
   npm run dev     # starts API on http://localhost:4000
   ```
4. **Run the frontend**
   ```bash
   cd frontend
   npm install
   npm run dev     # starts UI on http://localhost:5173
   ```

### Environment Variable Names (from `.env.example`)

**Backend (`backend/.env.example`):**
`PORT`, `NODE_ENV`, `ROLL_NO`, `COMMIT_SHA`, `DATABASE_URL`, `DATABASE_SSL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CORS_ORIGINS`, `PUBLIC_BACKEND_URL`, `HF_API_TOKEN`, `HF_SUMMARY_MODEL`

**Frontend (`frontend/.env.example`):**
`VITE_API_BASE_URL`

### REST API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Returns `{ "roll_no", "problem": 3, "commit" }` |
| `GET` | `/api/config` | Public | Returns active system parameters from `config.js` |
| `POST` | `/api/auth/register-tenant` | Public | Creates a new tenant + owner account + invite code |
| `POST` | `/api/auth/join` | Public | Joins an existing tenant as `member` via invite code |
| `POST` | `/api/auth/login` | Public | Signs in and returns stateless JWT |
| `GET` | `/api/auth/me` | JWT | Returns current user & tenant details |
| `POST` | `/api/files` | JWT | Multipart upload (`file`) → cloud object storage, dedup, quota check, versioning |
| `GET` | `/api/files` | JWT | Lists authenticated tenant's files (optional `?q=`) |
| `GET` | `/api/files/:id/versions` | JWT | Lists latest 3 stored versions for a file |
| `POST` | `/api/files/:id/restore` | JWT | Restores an old version (`{ versionId }`) as new latest |
| `GET` | `/api/files/:id/download` | JWT | Downloads current or specific `?versionId=` file |
| `GET` | `/api/files/:id/preview` | JWT | Streams PDF/PNG/JPG inline for in-browser preview |
| `POST` | `/api/files/:id/share` | JWT | Creates expiring share link valid for 10 minutes |
| `DELETE` | `/api/files/:id` | JWT | Deletes file & versions (owner or uploader), frees quota immediately |
| `GET` | `/s/:token` | Public | Downloads shared file; returns **HTTP 410** after 10-minute expiry |
| `GET` | `/api/tenants/:id/usage` | JWT (same tenant) | Exact used, remaining, logical, and dedup-saved bytes |
| `GET` | `/api/tenants/:id/usage/history` | JWT (same tenant) | Time-series snapshots for usage chart |
| `GET` | `/api/tenants/:id/activity` | JWT (same tenant) | Tenant audit log (optional `?action=`) |
| `GET` | `/api/tenants/:id/members` | JWT (same tenant) | Tenant members (invite code visible to owner only) |
| `POST` | `/api/tenants/:id/invite/rotate` | JWT (owner only) | Regenerates tenant invite code |

---

## 7. Important Links

- **Live Frontend Demo:** `https://cloud-hackathon-ps-3.vercel.app`
- **Backend `/health` Endpoint:** `https://campusdrive-api-a6rk.onrender.com/health`
- **GitHub Repository:** `https://github.com/saxenaprisha2901-coder/CLOUD-HACKATHON-PS-3`
- **Demo Video (2–3 min):** `<UNLISTED YOUTUBE OR GOOGLE DRIVE LINK>`

---

## 8. Declaration

I declare that this submission is my own individual work completed within the 48-hour hackathon window, and I can explain every file and make a live change during the viva.

**AI tools used and what for:** Built with assistance from Antigravity (Google DeepMind) for scaffolding the full-stack project structure, writing boilerplate React/Express code, automated tests, architecture diagram SVG, and documentation templates. All code has been reviewed, tested, and configured for my own free-tier deployment.
