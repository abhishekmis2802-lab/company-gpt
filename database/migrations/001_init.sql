-- CompanyGPT initial schema. Requires PostgreSQL 14+ with the pgvector extension.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE roles (
  id   SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL CHECK (name IN ('customer','employee','manager','hr','admin'))
);

CREATE TABLE departments (
  id   SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role_id       INT NOT NULL REFERENCES roles(id),
  department_id INT REFERENCES departments(id),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_users_role ON users(role_id);

-- Optional per-user extra grants (e.g. an employee granted access to one more department).
CREATE TABLE user_permissions (
  id            SERIAL PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  department_id INT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  UNIQUE (user_id, department_id)
);

CREATE TABLE refresh_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE documents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             TEXT NOT NULL,
  file_name         TEXT NOT NULL,
  file_type         TEXT NOT NULL,
  storage_path      TEXT NOT NULL,
  visibility        TEXT CHECK (visibility IN ('public','internal','department','hr','admin')), -- NULL until assigned
  uploaded_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  department_id     INT REFERENCES departments(id),
  version           INT NOT NULL DEFAULT 1,
  checksum          TEXT NOT NULL UNIQUE,
  processing_status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (processing_status IN ('uploaded','pending_approval','processing','indexed','failed','archived')),
  error_message     TEXT,
  source_url        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_documents_status ON documents(processing_status);

-- Embedding dimension is 768 (Gemini output_dimensionality). Change in both .env and here if you switch models.
CREATE TABLE document_chunks (
  id              BIGSERIAL PRIMARY KEY,
  document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  chunk_index     INT NOT NULL,
  chunk_text      TEXT NOT NULL,
  embedding       vector(768) NOT NULL,
  embedding_model TEXT NOT NULL,
  embedding_dims  INT NOT NULL,
  metadata        JSONB NOT NULL DEFAULT '{}',
  access_scope    TEXT NOT NULL CHECK (access_scope IN ('public','internal','department','hr','admin')),
  department_id   INT REFERENCES departments(id),
  UNIQUE (document_id, chunk_index)
);
CREATE INDEX idx_chunks_doc ON document_chunks(document_id);
CREATE INDEX idx_chunks_scope ON document_chunks(access_scope, department_id);
CREATE INDEX idx_chunks_embedding ON document_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE conversations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT 'New chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_conversations_user ON conversations(user_id, updated_at DESC);

CREATE TABLE messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender          TEXT NOT NULL CHECK (sender IN ('user','assistant')),
  message_text    TEXT NOT NULL,
  answered        BOOLEAN,            -- assistant only: false when no verified info found
  input_tokens    INT,
  output_tokens   INT,
  latency_ms      INT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_messages_conv ON messages(conversation_id, created_at);
CREATE INDEX idx_messages_created ON messages(created_at);

CREATE TABLE citations (
  id           BIGSERIAL PRIMARY KEY,
  message_id   UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  document_id  UUID REFERENCES documents(id) ON DELETE SET NULL,
  title        TEXT NOT NULL,
  file_name    TEXT,
  page_number  INT,
  score        REAL
);
CREATE INDEX idx_citations_message ON citations(message_id);

CREATE TABLE ingestion_jobs (
  id          BIGSERIAL PRIMARY KEY,
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed')),
  stage       TEXT,
  chunks      INT DEFAULT 0,
  error       TEXT,
  started_at  TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE feedback (
  id         BIGSERIAL PRIMARY KEY,
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating     SMALLINT NOT NULL CHECK (rating IN (-1, 1)),
  comment    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

CREATE TABLE audit_logs (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID,
  action     TEXT NOT NULL,
  target     TEXT,
  details    JSONB,
  ip         TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_settings(key, value) VALUES ('allow_registration', 'false');

INSERT INTO roles(name) VALUES ('customer'),('employee'),('manager'),('hr'),('admin');
