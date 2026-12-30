-- Schema of the live misty-haze-db D1 database (read Dec 29, 2026).
-- src/worker.js uses the memories table; observations is kept for telemetry.
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  content TEXT NOT NULL,
  source TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.7,
  relevance REAL NOT NULL DEFAULT 0.7,
  metadata TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_memories_type_created ON memories(type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_content ON memories(content);
CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);

CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  task_id TEXT,
  agent TEXT NOT NULL,
  model TEXT NOT NULL,
  tool TEXT,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER,
  cost_estimate REAL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_observations_session ON observations(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_observations_task ON observations(task_id, created_at DESC);
