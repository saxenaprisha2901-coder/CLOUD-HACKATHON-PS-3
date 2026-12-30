# CampusDrive Zero-Cost Deployment Guide & Viva Cheat Sheet

Follow these exact steps to deploy CampusDrive 100% free with **zero credit/debit card required**.

---

## Step 1: Set up Supabase (Database + Real Cloud Object Storage) — 5 minutes

1. Sign up at [supabase.com](https://supabase.com) using your college email (no card required).
2. Create a **New Project** (name: `campusdrive`, region: closest to India e.g. `ap-south-1` Mumbai, strong DB password).
3. Once ready, open **SQL Editor → New Query**, paste the contents of `backend/sql/schema.sql`, and click **Run**.
   *(Even though the backend also runs schema init automatically on startup, running it once confirms everything works immediately.)*
4. Open **Storage → New bucket**:
   - Name: `campusdrive-files`
   - **Keep "Public bucket" OFF** (private bucket — only our authenticated backend reads/writes blobs!).
5. Collect these 3 values from Supabase Dashboard:
   - **Project Settings → Database → Connection string (URI):** copy the **Transaction / Session pooler** URI (`DATABASE_URL`). Replace `[YOUR-PASSWORD]` with your DB password. *(Use the IPv4 pooler URI on Render Free so connection always succeeds!)*
   - **Project Settings → API → Project URL:** (`SUPABASE_URL`)
   - **Project Settings → API → `service_role` secret key:** (`SUPABASE_SERVICE_ROLE_KEY`) — keep this strictly in Render env vars, **never** commit to GitHub or expose to frontend!

---

## Step 2: Push to a Public GitHub Repo — 3 minutes

1. Create a new **public** GitHub repository named `campusdrive`.
2. Update your personal details in `README.md` (`Name`, `Roll No`, `Section`, links).
3. Run:
   ```bash
   cd campusdrive
   git init
   git add .
   git commit -m "feat: initial CampusDrive multi-tenant SaaS file vault"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USERNAME>/campusdrive.git
   git push -u origin main
   ```
   > **Tip for marks:** Make steady commits as you customize, test, and verify (e.g., initial backend, frontend UI, README/diagram, final deploy fixes).

---

## Step 3: Deploy Backend API on Render (Free Web Service) — 5 minutes

1. Sign up at [render.com](https://render.com) with GitHub (no card required).
2. Click **New → Web Service** → connect your `campusdrive` repo.
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Plan:** `Free`
   - **Health Check Path:** `/health`
3. Add these **Environment Variables** in Render:
   - `NODE_ENV` = `production`
   - `ROLL_NO` = `<YOUR_UNIVERSITY_ROLL_NO>`
   - `DATABASE_URL` = `<YOUR_SUPABASE_POOLER_URI>`
   - `DATABASE_SSL` = `true`
   - `SUPABASE_URL` = `<YOUR_SUPABASE_URL>`
   - `SUPABASE_SERVICE_ROLE_KEY` = `<YOUR_SUPABASE_SERVICE_ROLE_KEY>`
   - `SUPABASE_STORAGE_BUCKET` = `campusdrive-files`
   - `JWT_SECRET` = `<random 32+ char string>`
   - `CORS_ORIGINS` = `http://localhost:5173,https://campusdrive.vercel.app` *(update with exact Vercel URL after Step 4)*
   - `PUBLIC_BACKEND_URL` = `https://<your-render-service>.onrender.com`
   - `HF_API_TOKEN` = *(optional — free Hugging Face read token for PDF AI summary)*
4. Deploy and open `https://<your-render-service>.onrender.com/health`.
   Verify you see:
   ```json
   { "roll_no": "2300320100XXX", "problem": 3, "commit": "a1b2c3d" }
   ```

---

## Step 4: Deploy Frontend on Vercel (Hobby Free) — 3 minutes

1. Sign up at [vercel.com](https://vercel.com) with GitHub (no card required).
2. **Add New → Project** → import `campusdrive`.
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add Environment Variable:
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*
4. Click **Deploy**.
5. Copy your live Vercel URL (e.g. `https://campusdrive-xyz.vercel.app`) and add it to `CORS_ORIGINS` on Render (it will auto-redeploy).

---

## Step 5: Test Account for Evaluators

Create one demo tenant (e.g. `ABES Demo Club`) and share its email/password in the Submission Form field **"Test login for evaluators"** so evaluators can immediately sign in and test without blocking!

Also keep your app open once a day for 7 days after submission so Render Free / Supabase Free don't pause. **Do NOT push or redeploy after the deadline!**

---

## 3-Minute Viva Cheat Sheet

1. **Where are the Page 1 system parameters?**
   → `backend/src/config.js` inside `SYSTEM_PARAMS`. If the evaluator asks to change quota (e.g. 15 → 20 MB) or share expiry (10 → 5 min), edit that single file, commit, push, and Render auto-redeploys.
2. **Where are files stored? Why not local disk?**
   → `backend/src/routes/fileRoutes.js` uses `multer.memoryStorage()`, then `backend/src/storage.js` streams buffers over HTTPS straight into private **Supabase Storage**. Render Free wipes its local disk on every restart.
3. **How do you guarantee tenant isolation?**
   → Every protected route reads `req.user.tenantId` from the verified JWT (`backend/src/auth.js`), never trusts a client-supplied tenant ID, and scopes every SQL query with `WHERE tenant_id = $1`. Route `/:id` tenant endpoints also pass `requireSameTenant` middleware returning `403`.
4. **How do deduplication + versioning + quota interact?**
   → Each tenant has a `storage_objects` table keyed by `(tenant_id, content_hash)` with `ref_count`. Identical uploads reuse the same object (stored once, counted once). New content with the same filename creates a new version; after 3 versions, older versions are pruned, `ref_count` is decremented, and zero-ref blobs are deleted from Supabase Storage immediately.
5. **What happens when a share link expires?**
   → `GET /s/:token` (`backend/src/routes/shareRoutes.js`) checks `Date.now() > expires_at`. After 10 minutes it returns **HTTP `410 Gone`** with a clear message.
6. **What happens with 800 concurrent users?**
   → First bottleneck: Render Free single-container RAM (uploads buffer in memory) and DB connections. Fix: scale stateless API replicas horizontally, move to presigned direct-to-storage URLs, add PgBouncer connection pooling + CDN caching.
