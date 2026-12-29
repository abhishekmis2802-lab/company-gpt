# CompanyGPT

A company-specific RAG chatbot for employees, customers, managers, HR and administrators.

- **Frontend:** React + Vite + Tailwind CSS, React Router, Axios
- **Backend:** Node.js + Express (ES modules)
- **Database:** PostgreSQL + pgvector
- **AI:** several providers behind one interface (Groq, Gemini, OpenAI, OpenRouter, any OpenAI-compatible API, local Ollama), with an automatic fallback chain for answers
- **Hosting:** runs locally or on Render (see `docs/DEPLOY-RENDER.md`)
- **Auth:** JWT access token (15 min) + rotating httpOnly refresh cookie, bcrypt, role-based access

> **Privacy note:** the Gemini free tier may use submitted content to improve Google products. Use dummy or public documents while on the free tier. For real confidential data use a paid key or a local model (`LLM_PROVIDER=ollama`).

## Folder structure

```
companygpt/
├── backend/              Express API
│   ├── src/config        env + database pool
│   ├── src/middleware    auth, RBAC, validation, rate limits, error handler
│   ├── src/routes        auth, chat, documents, admin, feedback
│   ├── src/services
│   │   ├── ai/           Gemini / Ollama providers (embeddings + generation)
│   │   ├── ingestion/    parsers, chunker, ingestion queue
│   │   └── rag/          permission filter, retrieval, prompt + citations
│   ├── src/scripts       migrate + seed
│   └── tests/            unit/ and integration/ (security) tests
├── frontend/             React app (pages, components, services, context)
├── database/migrations/  SQL schema (pgvector)
├── docs/                 API, security, deployment
└── docker-compose.yml    Postgres + pgvector for local dev
```

## Run locally

Prerequisites: Node 20+, Docker (or any Postgres 14+ with pgvector), a free Gemini API key from https://aistudio.google.com/apikey

```bash
# 1. Database
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env        # set JWT_SECRET and GEMINI_API_KEY
npm install
npm run migrate
npm run seed                # creates dev users (see below)
npm run dev                 # http://localhost:4000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173  (proxies /api to :4000)
```

Seeded users (password `ChangeMe123!`, change immediately for anything beyond local use):

| Email | Role |
|---|---|
| admin@example.com | Administrator |
| hr@example.com | HR |
| manager@example.com | Department Manager (Engineering) |
| employee@example.com | Employee (Engineering) |
| customer@example.com | Customer |

## First-use walkthrough

1. Sign in as **admin** → **Documents** → upload a PDF/DOCX/XLSX/TXT.
2. Click **Approve…**, choose an access level (and a department if "Department only"), then **Approve & index**. Nothing is indexed before this step.
3. When the status shows **Indexed**, sign in as different roles and ask questions. Customers only receive `public` documents; employees get `public` + `internal` + their own department; HR also gets `hr`; admins get everything.

## Access model

| Role | Can retrieve |
|---|---|
| Customer | `public` |
| Employee / Manager | `public`, `internal`, `department` (own + granted departments) |
| HR | the above + `hr` |
| Administrator | everything |

The filter is applied **inside the SQL query** (`backend/src/services/rag/permissions.js`) using the role/department loaded from the database for each request. Restricted chunks are never loaded, never sent to the AI model, and the model never decides permissions. If nothing authorised and relevant is found, a fixed "no verified information" reply is returned without calling the model.

## Configuration

All in `backend/.env` (see `.env.example`). Key variables: `LLM_PROVIDER`, `LLM_MODEL`, `EMBED_PROVIDER`, `EMBED_MODEL`, `EMBED_DIMS` (default 768), `SIMILARITY_THRESHOLD`, `TOP_K`, `CHUNK_TOKENS`, `AI_MIN_INTERVAL_MS` (throttle for free-tier limits).

**Changing the embedding model/dimension:** update `EMBED_DIMS` *and* the `vector(768)` column in the migration, then re-index all documents. Never mix embeddings from different models in one table.

**Verify model IDs** (`gemini-3.1-flash-lite`, `gemini-embedding-001`) and free-tier limits in Google AI Studio before relying on them; they change over time.

## Multiple AI providers

Answers use an ordered fallback chain: `LLM_PROVIDERS=groq,gemini,openai` tries Groq first and moves to the next provider
if it fails (rate limit, outage, bad key). Each listed provider needs its own `<NAME>_API_KEY` and `<NAME>_MODEL`
(see `backend/.env.example`). Embeddings use exactly one provider (`EMBED_PROVIDER` = `ollama`, `gemini` or `openai`, where `openai` covers any OpenAI-compatible API such as OpenAI or Jina AI);
Groq has no embeddings API.

## Answer style

`backend/src/services/rag/generate.js` makes the model give a detailed, sectioned answer with a closing summary, no source
references, and numbers/dates/names/emails reproduced exactly. An automatic check verifies that every number and email address
in an answer appears in the retrieved document text; on a mismatch the model gets one corrective retry, and if it still
cannot be verified the answer ends with a visible "please verify these values" warning.

## Deploy on Render

`render.yaml` defines one web service (API + built React app) and one Postgres database. See `docs/DEPLOY-RENDER.md`.

## Tests

```bash
cd backend
npm test                                   # unit tests, no DB needed
TEST_DATABASE_URL=postgres://... npm run test:integration   # needs migrated + seeded DB
```

The integration suite runs the real API against Postgres with a fake local AI server and checks: customers cannot retrieve internal/HR/department content, employees cannot cross departments, revocation/archive/delete remove content immediately, unauthenticated/invalid-JWT/non-admin access is rejected, cross-user conversation and feedback access is blocked, malicious uploads are rejected, SQL-injection strings are inert, role escalation via payload fails, analytics expose no conversation text, and deactivated users lose access immediately.

## Implemented vs not implemented

Implemented: login/refresh/logout, RBAC, document upload → approval → parsing (PDF with page numbers, DOCX, XLSX, TXT) → chunking → embeddings → pgvector, permission-filtered retrieval, Gemini/Ollama generation with citations, conversation history and memory (last N turns of the user's own conversation), feedback, admin document/user management, audit log, analytics from recorded usage, rate limiting, health check.

Not implemented (future work): website crawler, database connectors, announcements, Swagger UI (see `docs/API.md` instead), email/password-reset flow, CSV/other formats, scheduled backups (see `docs/DEPLOYMENT.md`).

## Known limitations

- The Gemini calls were **not executed against the live API** in development (no key available); they follow the official `@google/genai` SDK usage and are covered by the provider interface. Run one upload + question with your key to confirm before relying on it.
- After sign-out, an already-issued access token remains valid until it expires (≤15 min). Deactivating a user takes effect immediately.
- Ingestion runs in an in-process queue (fine for this scale; a restart mid-ingestion leaves the document `processing` — click Re-index).
- Token counts are tracked; monetary cost is not (free tier).
