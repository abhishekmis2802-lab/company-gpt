# CompanyGPT API

Base URL: `/api`. All responses: `{ "success": true, "data": ... }` or `{ "success": false, "error": { "message": "..." } }`.
Protected routes need `Authorization: Bearer <accessToken>`.

## Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{email, password}` → `{accessToken, user}`; sets httpOnly refresh cookie. Rate limited (10 / 15 min). |
| POST | `/auth/refresh` | Needs cookie + header `X-Requested-With: XMLHttpRequest`. Rotates refresh token. |
| POST | `/auth/logout` | Same header requirement. Revokes refresh token. |
| GET | `/auth/me` | Current user (role from DB). |
| GET | `/auth/config` | `{allowRegistration}` (public). |
| POST | `/auth/register` | `{name,email,password(min 10)}`; creates a **customer**; only if enabled by an admin. |

## Chat (any authenticated user)
| Method | Path | Notes |
|---|---|---|
| POST | `/chat/message` | `{message (≤2000), conversationId?}` → `{conversationId, message:{id,text,answered,citations[]}}`. 503 if the AI service is unavailable. |
| GET | `/chat/history?page&pageSize` | Own conversations. |
| GET | `/chat/:id` | Own conversation with messages, citations, own feedback. 404 for others' conversations. |
| DELETE | `/chat/:id` | Own only. |
| POST | `/feedback` | `{messageId, rating: 1\|-1, comment?}` for messages in your own conversations. |

Example:
```bash
curl -X POST localhost:4000/api/chat/message -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"message":"What is the refund policy?"}'
```
```json
{"success":true,"data":{"conversationId":"…","message":{"id":"…","sender":"assistant",
 "text":"…","answered":true,"citations":[{"title":"Refund Policy","page":2,"score":0.81}]}}}
```

## Documents (admin only)
| Method | Path | Notes |
|---|---|---|
| POST | `/documents/upload` | multipart `file` (+ optional `title`). PDF/DOCX/XLSX/TXT, ≤ `MAX_UPLOAD_MB`. Magic-byte checked; duplicate checksum → 409. Status `pending_approval`. |
| GET | `/documents?page&pageSize&status` | Metadata only (no text, no storage path). |
| GET | `/documents/:id` | |
| POST | `/documents/:id/approve` | `{visibility, departmentId?}` → starts indexing (202). `visibility`: public, internal, department, hr, admin. |
| PATCH | `/documents/:id` | `{title?, visibility?, departmentId?}`; updates indexed chunks immediately. |
| POST | `/documents/:id/reindex` | Bumps version, rebuilds chunks. |
| POST | `/documents/:id/archive` | Removes chunks; status `archived`. |
| DELETE | `/documents/:id` | Deletes document, chunks and file. |

## Admin (admin only)
| Method | Path |
|---|---|
| GET/POST | `/admin/users` |
| PATCH | `/admin/users/:id` (`name, role, departmentId, status, password`) |
| GET | `/admin/departments` |
| GET | `/admin/analytics?days=30` (aggregates only) |
| GET | `/admin/ingestion-jobs`, `/admin/audit-logs` |
| GET/PUT | `/admin/settings` (`allow_registration`) |

## Health
`GET /api/health` → `{status:"ok"}` (503 if DB unreachable).
