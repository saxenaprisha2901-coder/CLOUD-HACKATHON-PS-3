# CampusDrive — 2 to 3 Minute Demo Video Script

Target length: **2 min 30 sec** (record at 1080p, screen + clear voiceover, upload to unlisted YouTube or Google Drive with "Anyone with the link can view").

---

### [0:00 – 0:20] Intro & Architecture
- Show the **live Vercel URL** and the **`/health` endpoint JSON** (`roll_no`, `problem: 3`, matching GitHub `commit`).
- Mention the architecture: React (Vercel) → stateless Node.js API (Render, zero local disk) → Supabase Postgres + private Supabase Storage bucket.

### [0:20 – 0:50] Multi-Tenant Signup & Strict Isolation
- Create **Tenant A** (`ABES Coding Club`) as **owner** — point out the generated **invite code**.
- Open an incognito window, join **Tenant A** as a **member** using the invite code.
- Create **Tenant B** (`ABES Robotics Club`), try accessing Tenant A's file ID via URL/DevTools/API → show **404/403 denial** proving tenant isolation.

### [0:50 – 1:25] Upload, Validation, Quota Meter & Deduplication
- Try uploading a disallowed file (e.g. `.txt` or `.exe`) → show clear rejection error.
- Upload a real PDF (`notes.pdf`) → show it in the list and click **Preview** (in-browser PDF preview bonus!).
- Upload an **identical copy** (`notes-copy.pdf`) → highlight the green **Dedup** badge and show the quota meter did **not** increase (`saved by dedup`).
- Try uploading a file that crosses the **15 MB quota** → show HTTP 413 rejection with **exact MB numbers**.

### [1:25 – 1:55] Versioning & Expiring Share Links
- Upload 3 more updates of `notes.pdf` (v2, v3, v4) → open **Versions** modal and show only the **latest 3 versions** are kept (v1 auto-pruned!).
- Click **Restore** on an older version → show it restores cleanly.
- Click **Share** → show the **10-minute countdown timer**, open the `/s/:token` link in incognito to prove public download works, and explain it returns **HTTP 410 Gone** after expiry.

### [1:55 – 2:20] Delete, Usage Chart & Activity Log
- Click **Delete** on a file → show the quota meter immediately drops back down.
- Switch to **Usage Chart** tab (bonus Recharts area chart: stored vs logical bytes).
- Switch to **Activity Log** tab → show `upload`, `download`, `share`, `restore`, and `delete` entries with user & timestamp.

### [2:20 – 2:35] Wrap-up & Zero-Cost Proof
- Briefly show `backend/src/config.js` (single config file for all parameters).
- Confirm zero paid plans / no credit card entered on Vercel, Render, or Supabase.
