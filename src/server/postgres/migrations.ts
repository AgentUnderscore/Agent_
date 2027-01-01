import type { PgQueryable, PostgresTransactor } from './database'

/** One ordered, idempotent change to the headless Postgres schema. */
export interface PostgresMigration {
  version: number
  name: string
  up(tx: PgQueryable): Promise<void>
}

/** Startup/open/migration failure that must fail closed before serving. */
export class PostgresMigrationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PostgresMigrationError'
  }
}

const BASELINE_SCHEMA = `
CREATE EXTENSION IF NOT EXISTS vector SCHEMA public;

CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  workspace TEXT NOT NULL,
  role_id TEXT NOT NULL,
  preset_id TEXT,
  model_json JSONB,
  profile_json JSONB,
  appearance_json JSONB,
  position BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  icon_role TEXT NOT NULL,
  instructions TEXT NOT NULL,
  tool_policy_json JSONB,
  permission_rules_json JSONB,
  skill_ids_json JSONB,
  builtin BOOLEAN NOT NULL,
  position BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brief TEXT NOT NULL,
  preset_id TEXT,
  members_json JSONB,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  position BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  folder TEXT NOT NULL,
  brief TEXT NOT NULL,
  teams_json JSONB,
  agents_json JSONB,
  participants_json JSONB,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  position BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  workspace TEXT NOT NULL,
  session_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  brief TEXT,
  teams_json JSONB,
  project_id TEXT,
  project_team_id TEXT,
  project_team_name TEXT,
  custom_roster BOOLEAN,
  participants_json JSONB NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  position BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS chats_by_position ON chats(position);
CREATE INDEX IF NOT EXISTS chats_by_session ON chats(session_id);
CREATE INDEX IF NOT EXISTS chats_by_project ON chats(project_id);
CREATE INDEX IF NOT EXISTS chats_by_bot ON chats(bot_id);

CREATE TABLE IF NOT EXISTS session_forks (
  seq BIGSERIAL PRIMARY KEY,
  fork_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('history', 'briefing')),
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_forks_by_source ON session_forks(source_id, seq);
CREATE INDEX IF NOT EXISTS session_forks_by_fork ON session_forks(fork_id);

CREATE TABLE IF NOT EXISTS a2ui_surfaces (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL,
  title TEXT,
  messages_json JSONB NOT NULL,
  surface_ids_json JSONB NOT NULL,
  component_count INTEGER NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS a2ui_surfaces_by_session ON a2ui_surfaces(session_id, seq);

CREATE TABLE IF NOT EXISTS a2ui_actions (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL,
  surface_id TEXT NOT NULL,
  action TEXT NOT NULL,
  context_json JSONB NOT NULL,
  source_component_id TEXT,
  timestamp TEXT,
  user_message TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  error TEXT,
  prompt_text TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS a2ui_actions_by_session ON a2ui_actions(session_id, seq);

CREATE TABLE IF NOT EXISTS a2a_tasks (
  exposure_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  context_id TEXT NOT NULL,
  state INTEGER NOT NULL,
  task_json JSONB NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (exposure_id, task_id)
);
CREATE INDEX IF NOT EXISTS a2a_tasks_by_exposure_context
  ON a2a_tasks(exposure_id, context_id);

CREATE TABLE IF NOT EXISTS memory_records (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('session','room','agent','project','global')),
  scope_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('fact','decision','preference','summary','procedure','lesson','artifact','note')),
  text TEXT NOT NULL,
  author_kind TEXT NOT NULL CHECK (author_kind IN ('user','agent','system')),
  author_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('active','proposed','archived')),
  confidence DOUBLE PRECISION CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  source_json JSONB,
  content_hash TEXT NOT NULL,
  supersedes TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  expires_at BIGINT,
  metadata_json JSONB
);
CREATE INDEX IF NOT EXISTS memory_records_scope
  ON memory_records(scope, scope_id, status, updated_at);
CREATE INDEX IF NOT EXISTS memory_records_hash
  ON memory_records(scope, scope_id, content_hash);
CREATE INDEX IF NOT EXISTS memory_records_supersedes
  ON memory_records(supersedes);
CREATE INDEX IF NOT EXISTS memory_records_status_updated
  ON memory_records(status, updated_at DESC, seq DESC);
CREATE INDEX IF NOT EXISTS memory_records_fts
  ON memory_records USING GIN (to_tsvector('simple', text));

CREATE TABLE IF NOT EXISTS memory_tombstones (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  deleted_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS memory_tombstones_scope
  ON memory_tombstones(scope, scope_id, deleted_at);

CREATE TABLE IF NOT EXISTS memory_embeddings (
  record_seq BIGINT NOT NULL REFERENCES memory_records(seq) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vector vector NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (record_seq, fingerprint)
);
CREATE INDEX IF NOT EXISTS memory_embeddings_by_fingerprint
  ON memory_embeddings(fingerprint);

CREATE TABLE IF NOT EXISTS memory_embedding_jobs (
  record_seq BIGINT NOT NULL REFERENCES memory_records(seq) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at BIGINT NOT NULL,
  last_error TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (record_seq, fingerprint)
);
CREATE INDEX IF NOT EXISTS memory_embedding_jobs_due
  ON memory_embedding_jobs(next_attempt_at, record_seq);

CREATE TABLE IF NOT EXISTS memory_embedding_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active_fingerprint TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  updated_at BIGINT NOT NULL
);
`

/**
 * When to use: headless startup needs the ordered Postgres schema migrations
 * for the already-async domains (registries, A2A tasks, memory).
 */
export const POSTGRES_MIGRATIONS: PostgresMigration[] = [
  {
    version: 1,
    name: 'baseline-async-domains',
    async up(tx) {
      await tx.query(BASELINE_SCHEMA)
    }
  }
]

/**
 * When to use: headless startup or a contract test needs pending Postgres
 * migrations applied once each inside a transaction, failing closed otherwise.
 */
export async function runPostgresMigrations(
  db: PostgresTransactor,
  migrations: PostgresMigration[] = POSTGRES_MIGRATIONS,
  now: () => number = Date.now
): Promise<number[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at BIGINT NOT NULL
    );
  `)
  const existing = await db.query<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version ASC'
  )
  const applied = new Set(existing.rows.map((row) => row.version))
  const ordered = [...migrations].sort((left, right) => left.version - right.version)
  for (const migration of ordered) {
    if (applied.has(migration.version)) continue
    try {
      await db.transaction(async (tx) => {
        await migration.up(tx)
        await tx.query(
          'INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)',
          [migration.version, migration.name, now()]
        )
      })
    } catch (error) {
      throw new PostgresMigrationError(
        `Postgres migration ${migration.version} (${migration.name}) failed: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }
  const finalRows = await db.query<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version ASC'
  )
  return finalRows.rows.map((row) => row.version)
}
