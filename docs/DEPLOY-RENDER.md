# Deploy CompanyGPT on Render

One Render **web service** serves both the API and the built React app (same address, so no CORS or cookie problems),
plus one Render **Postgres** database with pgvector. Everything is described in `render.yaml`.

## Before you start: three things that change when you leave your own PC

1. **Embeddings need a hosted API.** Locally you used Ollama. Ollama cannot run on Render's free plan, and **Groq has no embeddings API**.
   `render.yaml` defaults to **Jina AI** (`jina-embeddings-v3`, cut to 768 dimensions so the database layout is unchanged).
   Jina gives new API keys a free token allowance and needs no payment method to start: create a key at https://jina.ai/embeddings
   and enter it as `EMBED_API_KEY`. The free allowance is limited, so check Jina's current limits. Other choices: OpenAI
   (`EMBED_BASE_URL=https://api.openai.com/v1`, `EMBED_MODEL=text-embedding-3-small`, empty `EMBED_TASK_STYLE`) or Gemini
   (`EMBED_PROVIDER=gemini`, only if your Google project is allowed on the free tier or has billing).
2. **Your documents must be uploaded again.** The Render database starts empty; your local database is not copied.
   Upload, approve and index them from the admin screen once the site is live.
3. **Privacy changes.** With hosted embeddings, the full text of every indexed document is sent to the embeddings provider,
   and each question plus its retrieved excerpts is sent to the chat provider(s). Do not host confidential documents
   unless that is acceptable under your providers' terms.

## Free-plan limits (Render's current rules)

| Item | Free plan behaviour |
|---|---|
| Web service | Sleeps after 15 minutes without traffic; the next visit takes about a minute to wake it |
| Disk | Temporary: uploaded original files are erased on every restart, redeploy or sleep. Indexed text stays in the database, but **Re-index needs the original file**, so re-upload instead |
| Database | 1 GB, **expires 30 days after creation** (14 days to upgrade before the data is deleted) |
| Pre-deploy command | Not available, so the start command runs migrations and creates the admin |

For anything beyond a demo: set the web service plan to a paid one, the database to a paid plan (e.g. `basic-256mb`),
add a persistent disk to the web service and set `STORAGE_DIR` to its mount path (for example `/var/data`).

## Step 1 - Put the project on GitHub

Render deploys from a Git repository. In PowerShell, from the project folder (the one containing `render.yaml`):

```powershell
cd D:\companygpt\companygpt
git init
git add .
git commit -m "CompanyGPT"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

Create the empty repository on github.com first (private is recommended). Then confirm no secrets were committed:

```powershell
git ls-files | Select-String "\.env$"
```

This must print nothing (only `.env.example` is allowed in the repository).

## Step 2 - Create the services

1. Sign in at https://dashboard.render.com and connect your GitHub account.
2. **New -> Blueprint**, choose the repository. Render reads `render.yaml` and lists the web service and database.
3. Fill in the four prompted values:

| Value | What to enter |
|---|---|
| `SEED_ADMIN_EMAIL` | The email you will use to log in as administrator |
| `SEED_PASSWORD` | A strong password, 12+ characters (the deploy refuses anything weaker) |
| `GROQ_API_KEY` | Your Groq key (create a **new** one; never reuse a key that was pasted into a chat) |
| `EMBED_API_KEY` | Your free Jina AI key (https://jina.ai/embeddings), or the key of whichever embeddings provider you chose |

4. Click **Apply**. The first build takes several minutes. When the service shows **Live**, open its `https://<name>.onrender.com` address.

## Step 3 - First use

1. Log in with the admin email and password you entered.
2. **Documents -> Upload**, then **Approve...** (choose an access level) and **Approve & index**. Wait for **Indexed**.
3. Ask a question in **Chat**. If you often get "couldn't find verified information", lower `SIMILARITY_THRESHOLD`
   (Dashboard -> your service -> Environment). Hosted embedding models score differently from the local one.
4. Create real user accounts under **Users**. Public sign-up is off by default.

## Using several APIs (fallback chain)

`LLM_PROVIDERS` is an ordered list. The first provider answers; if it fails (rate limit, outage, bad key, timeout),
the next one is tried automatically. Providers: `groq`, `gemini`, `openai`, `openrouter`, `ollama` (local only), `custom`.

In **Dashboard -> your service -> Environment**, for example to add Gemini and OpenAI behind Groq:

| Key | Value |
|---|---|
| `LLM_PROVIDERS` | `groq,gemini,openai` |
| `GEMINI_API_KEY` | your Gemini key |
| `GEMINI_MODEL` | a model name listed in Google AI Studio |
| `OPENAI_API_KEY` | your OpenAI key |
| `OPENAI_MODEL` | a model name from your OpenAI account |

Save; Render redeploys. Every provider you list needs its key **and** model, otherwise the service refuses to start
and the log says which variable is missing. The log line `[ai] groq failed (429) ... - trying next provider` shows a failover.

Any other OpenAI-compatible service (Together, Mistral, DeepSeek, a self-hosted server) works through `custom`:
`LLM_PROVIDERS=groq,custom`, `CUSTOM_BASE_URL=https://host/v1`, `CUSTOM_API_KEY`, `CUSTOM_MODEL`.

Notes:
- Rate limits are normally per account/organisation, so a second key from the same account does not add capacity;
  a different provider does. Follow each provider's terms of use.
- There is **one** embeddings provider (`EMBED_PROVIDER`). Never change its provider, model or `EMBED_DIMS` without
  re-indexing every document, because vectors from different models cannot be compared.
- A fallback answer can differ in style from the primary model's answer.

## Troubleshooting

| Symptom | Check |
|---|---|
| Build fails | **Logs** tab. The build runs `npm ci` for frontend and backend, so both `package-lock.json` files must be committed |
| Deploy fails right after the build | **Logs**: a `Missing/invalid environment: ...` line names the exact variable. `Refusing to seed in production` means `SEED_PASSWORD` is too weak or `SEED_ADMIN_EMAIL` is missing |
| Chat says "AI service is busy" | **Logs**: look for `[ai] <provider> failed (<status>)`. 401 = wrong key, 404 = wrong model name, 429 = rate limit |
| Indexing fails | Same log lines, for the embeddings provider. A "dimensions" error means `EMBED_DIMS` does not match the model |
| Re-index says the file is missing | The free plan's temporary disk was erased. Delete the document and upload it again |
| First page load is very slow | The free service was asleep; it wakes in about a minute |
| Database stopped working after a month | Free databases expire after 30 days: upgrade the database plan in the Render dashboard |

## Updating the site

Commit and push to the `main` branch; Render rebuilds and redeploys automatically. Migrations run on start and are applied only once.
Take a `pg_dump` of the database before deploying a release that adds a migration.
