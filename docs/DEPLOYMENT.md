# Deployment (free / low-cost pilot)

> Using Render? Follow **docs/DEPLOY-RENDER.md** (one-click Blueprint in `render.yaml`). The notes below are generic.

Free tiers change and are not guaranteed for production. Treat this as a pilot setup.

## 1. Database (Neon or Supabase free Postgres, both support pgvector)
Create a database, then from `backend/`:
```bash
DATABASE_URL="postgres://…?sslmode=require" npm run migrate
DATABASE_URL="…" SEED_PASSWORD="<strong password>" SEED_ADMIN_EMAIL="you@yourco.com" npm run seed
```
After seeding, deactivate or change the sample users (hr@/manager@/employee@/customer@example.com).
Add `?sslmode=require` to `DATABASE_URL` for hosted databases.

## 2. Backend (Render / Railway / Fly)
- Build: `cd backend && npm install` · Start: `npm start`
- Env: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (48+ random bytes), `GEMINI_API_KEY`, `CORS_ORIGIN=https://<your-frontend-domain>`, plus model vars from `.env.example`.
- `STORAGE_DIR` must be a **persistent disk**. Free hosts with ephemeral disks lose uploaded originals on restart (indexed chunks stay in Postgres; re-index needs the original file).
- Health check path: `/api/health`.
- In production the refresh cookie is `Secure; SameSite=None`, so the frontend and API must both be served over HTTPS.

## 3. Frontend (Vercel / Netlify / Cloudflare Pages)
- Root: `frontend` · Build: `npm run build` · Output: `dist`
- Env: `VITE_API_URL=https://<backend-domain>/api`
- Add an SPA rewrite so all paths serve `index.html`.

## 4. Backups
Use your database host's backups, or schedule `pg_dump "$DATABASE_URL" > backup.sql` and store it off-site. Test a restore.

## 5. Rollback
Redeploy the previous backend/frontend build from your host. Migrations are forward-only; take a `pg_dump` before running a new one.

## 6. Production readiness checklist
- [ ] Strong `JWT_SECRET`; seeded passwords changed/removed
- [ ] HTTPS everywhere, `CORS_ORIGIN` set to the exact frontend origin
- [ ] Persistent storage for uploads
- [ ] Verified one upload → approve → question flow with the live Gemini key
- [ ] Confirmed free-tier rate limits fit your usage; keep `AI_MIN_INTERVAL_MS` set
- [ ] Decided whether free-tier data-use terms are acceptable for your documents
- [ ] Backups scheduled and restore tested
- [ ] Error monitoring (e.g. Sentry) added if needed
