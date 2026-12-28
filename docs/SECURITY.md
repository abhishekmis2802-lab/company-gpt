# Security notes

| Area | What the code does |
|---|---|
| Passwords | bcrypt (cost 12); constant-time-ish login (dummy hash for unknown emails); generic error message; login rate limit. |
| Sessions | 15-min HS256 JWT; refresh token is random, stored **hashed**, rotated on use, revocable, httpOnly cookie. Refresh/logout require `X-Requested-With` (CSRF guard). |
| Authorisation | Role, department, and status are re-read from the DB on every request. Frontend-supplied roles are ignored. Admin routes use `requireRole('admin')`. |
| Retrieval | Permission filter is part of the SQL `WHERE` clause; unauthorised chunks never reach app memory or the LLM. Verified by integration tests. |
| Revocation | Changing access, archiving or deleting a document updates/removes chunks in the same transaction. |
| Prompt injection | Retrieved text is wrapped in `<source>` tags and declared untrusted data in the system prompt; the model has no tools and no permission authority. Not a guarantee: treat uploaded documents as trusted-admin content. |
| Uploads | Extension allowlist, size limit, magic-byte check, random on-disk names, checksum dedupe, admin-only, files stored outside web root. |
| SQL injection | All queries parameterised. |
| XSS | React escapes output; Markdown rendered by `react-markdown` (no raw HTML). Helmet sets CSP and other headers. |
| Conversations | Every read/write checks `conversations.user_id`; admins cannot read others' messages (analytics are aggregates). |
| Secrets | Only via environment variables; Gemini key never leaves the backend. |
| Logging | Audit log stores actions and ids, not document text. Errors never return stack traces. |

Remaining risks: access tokens live up to 15 min after logout; free-tier AI providers may retain prompts; in-memory ingestion queue; no malware scanning of uploads (add ClamAV for untrusted uploaders); no MFA; backups are your responsibility (see DEPLOYMENT.md).
