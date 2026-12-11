-- 心智系统 v4 · SQLite schema（L-Sem 主库 + L-Self 投影 + 治理台账）
--
-- 依据：v4.0 §3.2（两域两真源）、§4.1（4 方法契约）、§5.2（跨域提交）、
--       §5.9（状态三轴）、§10.1（备份切点）、§12.6（索引只含脱敏文本）、附录 E。
--
-- 平台约束（实测 2026-11-17）：node:sqlite 读取 >2^53 的整数会抛 ERR_OUT_OF_RANGE。
-- 因此：id/哈希一律 TEXT；时间一律 ISO8601 TEXT；只存 <2^53 的整数。
--
-- 诚实说明：这是按实现需要建立的**子集**（本文件末尾列出与设计 43 张表的差异）。

PRAGMA foreign_keys = ON;

-- ── 事件索引（投影幂等 + 水位，§5.2）────────────────────────
CREATE TABLE IF NOT EXISTS events_index (
  event_id     TEXT PRIMARY KEY,
  sequence     INTEGER NOT NULL,
  type         TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  session_id   TEXT NOT NULL,
  payload_ref  TEXT,
  payload_hash TEXT,
  refs_json    TEXT,
  applied_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_events_seq ON events_index(sequence);

-- ── 元数据与版本 ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- ── 跨域操作台账（§5.2：op_id 幂等；先 L-Sem 后事件）──────────
CREATE TABLE IF NOT EXISTS ops (
  op_id          TEXT PRIMARY KEY,
  kind           TEXT NOT NULL,              -- remember | correct | forget | restore
  payload_ref    TEXT,
  memory_id      TEXT,
  sem_commit_seq INTEGER,
  state          TEXT NOT NULL,              -- pending | orphan | persisted | failed
  request_hash   TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ops_state ON ops(state);

-- ── L-Sem 语义记忆主库（事实/原话的真源）────────────────────
CREATE TABLE IF NOT EXISTS memories (
  id                  TEXT PRIMARY KEY,
  owner_id            TEXT NOT NULL DEFAULT 'owner',
  scope_type          TEXT NOT NULL DEFAULT 'user',
  scope_id            TEXT,
  memory_type         TEXT NOT NULL,          -- identity|semantic|social|procedural|episodic|affective|prospective
  title               TEXT,                   -- 只允许脱敏短标签（§12.6）
  gist                TEXT,                   -- 概括（可错）
  detail              TEXT,                   -- 详情；敏感时为空（正文在载荷仓）
  quote               TEXT,                   -- 原话；永不改写；敏感时为空
  payload_ref         TEXT,                   -- 正文外置（§5.10）
  payload_kind        TEXT,                   -- plain | enc
  payload_hash        TEXT,                   -- 带密钥摘要 / sha256
  origin              TEXT NOT NULL,          -- heard|said|inferred|imported|dreamed
  epistemic_status    TEXT NOT NULL,          -- observed|confirmed|inferred|hypothesis|disputed|retracted
  confidence          REAL NOT NULL DEFAULT 0.5,
  importance          REAL NOT NULL DEFAULT 0.5,
  s_strength          REAL NOT NULL DEFAULT 1,
  memory_strength     REAL NOT NULL DEFAULT 1,
  half_life_days      REAL,
  fact_key            TEXT,                   -- 对象.方面（键里禁止写值）
  value               TEXT,
  sensitivity         TEXT NOT NULL DEFAULT 'personal',
  cloud_policy        TEXT NOT NULL DEFAULT 'redact',
  lifecycle           TEXT NOT NULL DEFAULT 'active',      -- L 轴
  lifecycle_before    TEXT,                                -- 撤回前的 L 轴（D-033：不能只存一个 withdrawn 标记）
  review              TEXT NOT NULL DEFAULT 'none',         -- R 轴
  epistemic_axis      TEXT NOT NULL DEFAULT 'current',      -- E 轴
  created_at          TEXT NOT NULL,
  occurred_at         TEXT,
  last_reinforced_at  TEXT,
  last_recalled_at    TEXT,
  last_user_accessed_at TEXT,
  valid_from          TEXT,
  valid_until         TEXT,
  local_date          TEXT,
  tz_offset           TEXT,
  supersedes_id       TEXT,
  content_hash        TEXT,
  commit_seq          INTEGER,                          -- 本条正文的 L-Sem 提交号（切点判据）
  pinned              INTEGER NOT NULL DEFAULT 0,
  needs_review        INTEGER NOT NULL DEFAULT 0,
  pack_key            TEXT
);
CREATE INDEX IF NOT EXISTS idx_mem_lifecycle ON memories(lifecycle);
CREATE INDEX IF NOT EXISTS idx_mem_review ON memories(review);
CREATE INDEX IF NOT EXISTS idx_mem_axis ON memories(epistemic_axis);
CREATE INDEX IF NOT EXISTS idx_mem_factkey ON memories(fact_key);
CREATE INDEX IF NOT EXISTS idx_mem_created ON memories(created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mem_content_hash ON memories(content_hash) WHERE content_hash IS NOT NULL;

-- ── 检索索引（可重建；只索引脱敏文本，§12.6）──────────────────
-- tokens 由 JS 生成（中文二元组 + 西文词），避免依赖分词器行为
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
  memory_id UNINDEXED,
  tokens
);

-- 向量（可选；无 embedding 模型时为空，β=0，见 DEVIATIONS）
CREATE TABLE IF NOT EXISTS memory_vectors (
  memory_id TEXT PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,
  dim       INTEGER NOT NULL,
  vec       BLOB NOT NULL,
  model     TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- ── 生命周期与访问审计 ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS memory_events (
  id         TEXT PRIMARY KEY,
  memory_id  TEXT NOT NULL,
  at         TEXT NOT NULL,
  kind       TEXT NOT NULL,                  -- archive|dormant|restore|withdraw|delete|quarantine|approve|reject|supersede|correct
  from_state TEXT,
  to_state   TEXT,
  actor      TEXT NOT NULL,
  note       TEXT
);
CREATE INDEX IF NOT EXISTS idx_mevents_mem ON memory_events(memory_id);

CREATE TABLE IF NOT EXISTS access_log (
  id            TEXT PRIMARY KEY,
  at            TEXT NOT NULL,
  memory_id     TEXT NOT NULL,
  actor         TEXT NOT NULL,               -- user|agent|system|admin
  access_source TEXT NOT NULL,               -- auto_recall|explicit_query|user_detail_view
  trace_id      TEXT
);

-- ── 治理 ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_logs (
  id               TEXT PRIMARY KEY,
  at               TEXT NOT NULL,
  actor            TEXT NOT NULL,
  action           TEXT NOT NULL,
  target           TEXT,
  payload_hash     TEXT,
  policy_version   INTEGER,
  policy_version_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_logs(at);

CREATE TABLE IF NOT EXISTS deletion_jobs (
  id         TEXT PRIMARY KEY,
  target     TEXT NOT NULL,
  mode       TEXT NOT NULL,                  -- delete|withdraw
  state      TEXT NOT NULL,                  -- pending|running|done|failed
  reason     TEXT,
  actor      TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approval_requests (
  id           TEXT PRIMARY KEY,
  binding_hash TEXT NOT NULL,
  scope_json   TEXT NOT NULL,
  purpose      TEXT,
  provider     TEXT,
  model        TEXT,
  expires_at   TEXT NOT NULL,
  status       TEXT NOT NULL,                -- pending|approved|denied|expired|used
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quarantine (
  id         TEXT PRIMARY KEY,
  at         TEXT NOT NULL,
  reason     TEXT NOT NULL,
  payload    TEXT,
  status     TEXT NOT NULL DEFAULT 'pending' -- pending|approved|rejected
);

-- ── 人格 ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS constitution (
  id         TEXT PRIMARY KEY,
  version    INTEGER NOT NULL,
  body       TEXT NOT NULL,
  locked     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS persona_versions (
  id         TEXT PRIMARY KEY,
  version    INTEGER NOT NULL,
  diff_json  TEXT NOT NULL,
  evidence   TEXT,
  actor      TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS traits (
  dim               TEXT PRIMARY KEY,
  value             REAL NOT NULL,
  enabled           INTEGER NOT NULL DEFAULT 1,
  injection_enabled INTEGER NOT NULL DEFAULT 0,
  evolution_enabled INTEGER NOT NULL DEFAULT 0,
  baseline_human    REAL,
  baseline_model    REAL,
  arc_lo            REAL,
  arc_hi            REAL,
  core              INTEGER NOT NULL DEFAULT 0,
  admission_json    TEXT,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trait_history (
  id         TEXT PRIMARY KEY,
  dim        TEXT NOT NULL,
  from_value REAL,
  to_value   REAL,
  reason     TEXT,
  evidence   TEXT,
  at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS state_kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS persons (
  id           TEXT PRIMARY KEY,
  name         TEXT,
  profile_json TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  role         TEXT,                 -- owner|friend|family|partner|stranger
  aliases_json TEXT,
  first_seen   TEXT,
  last_seen    TEXT,
  status       TEXT                  -- active|archived
);

CREATE TABLE IF NOT EXISTS person_facts (
  id            TEXT PRIMARY KEY,
  person_id     TEXT NOT NULL,
  fact_key      TEXT NOT NULL,
  value         TEXT,
  confidence    REAL,
  sensitivity   TEXT,
  evidence_refs TEXT NOT NULL DEFAULT '[]',
  quote         TEXT,
  first_seen    TEXT NOT NULL,
  last_seen     TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'current'   -- current|superseded
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_person_fact_current ON person_facts(person_id, fact_key) WHERE status='current';
CREATE INDEX IF NOT EXISTS idx_person_facts_person ON person_facts(person_id);

CREATE TABLE IF NOT EXISTS person_memories (
  person_id TEXT NOT NULL,
  memory_id TEXT NOT NULL,
  relation  TEXT,
  PRIMARY KEY(person_id, memory_id)
);

CREATE TABLE IF NOT EXISTS self_claims (
  id             TEXT PRIMARY KEY,
  claim          TEXT NOT NULL,
  kind           TEXT NOT NULL,              -- utterance|revise|refusal|scar|rule|stance_source
  evidence_refs  TEXT NOT NULL,              -- JSON array of memory ids
  evidence_count INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'candidate',
  created_at     TEXT NOT NULL,
  last_verified_at TEXT
);

CREATE TABLE IF NOT EXISTS milestones (
  id   TEXT PRIMARY KEY,
  at   TEXT NOT NULL,
  body TEXT NOT NULL
);

-- ── 叙事 / 意图 / 快照 / 评测 ────────────────────────────────
CREATE TABLE IF NOT EXISTS narratives (
  id   TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                        -- daily|week
  at   TEXT NOT NULL,
  body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS intentions (
  id     TEXT PRIMARY KEY,
  due_at TEXT,
  body   TEXT NOT NULL,
  state  TEXT NOT NULL DEFAULT 'open'        -- open|done|dropped
);

CREATE TABLE IF NOT EXISTS context_snapshots (
  id           TEXT PRIMARY KEY,
  at           TEXT NOT NULL,
  format_ver   INTEGER NOT NULL,
  persona_ver  INTEGER NOT NULL,
  prefix_hash  TEXT,
  tail_hash    TEXT,
  body_hash    TEXT,
  tokens_used  INTEGER,
  token_budget INTEGER,
  layers_json  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evaluation_runs (
  id         TEXT PRIMARY KEY,
  at         TEXT NOT NULL,
  name       TEXT NOT NULL,
  metrics    TEXT NOT NULL,
  command    TEXT,
  exit_code  INTEGER
);

-- ── 参数（内容与流水分离，§13.6）─────────────────────────────
CREATE TABLE IF NOT EXISTS policy_versions (
  id          TEXT PRIMARY KEY,
  key         TEXT NOT NULL,
  value_json  TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  reason      TEXT,
  scope       TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS parameter_versions (
  id         TEXT PRIMARY KEY,
  key        TEXT NOT NULL,
  value_json TEXT NOT NULL,
  config_version INTEGER NOT NULL,
  at         TEXT NOT NULL
);

-- ── 交付语义：工具副作用两阶段（§7.9）──────────────────────────
CREATE TABLE IF NOT EXISTS side_effect_ops (
  op_id      TEXT PRIMARY KEY,
  tool       TEXT NOT NULL,
  args_hash  TEXT,
  state      TEXT NOT NULL,               -- intent | did | unknown_delivery
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_side_effect_state ON side_effect_ops(state);

-- ── 承诺（§5.1 L-Self 实体）──────────────────────────────────
CREATE TABLE IF NOT EXISTS promises (
  id         TEXT PRIMARY KEY,
  text       TEXT NOT NULL,
  due_at     TEXT,
  state      TEXT NOT NULL DEFAULT 'open',   -- open | kept | broken | dropped
  source_id  TEXT,
  created_at TEXT NOT NULL,
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_promises_state ON promises(state);

-- ── 持久候选队列（§3.2 第 15 步 / §16.5-4）────────────────────
CREATE TABLE IF NOT EXISTS candidate_queue (
  id              TEXT PRIMARY KEY,
  idem_key        TEXT NOT NULL UNIQUE,
  session_id      TEXT,
  turn_id         TEXT NOT NULL,
  kind            TEXT NOT NULL,
  payload_json    TEXT NOT NULL,
  state           TEXT NOT NULL DEFAULT 'pending',   -- pending | committed | failed | rejected
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  next_attempt_at TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue_state ON candidate_queue(state);
CREATE INDEX IF NOT EXISTS idx_queue_due ON candidate_queue(state, next_attempt_at);

-- ── 写入幂等（G-Write §12.1）────────────────────────────────
CREATE TABLE IF NOT EXISTS write_idempotency (
  key          TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  result_id    TEXT,
  at           TEXT NOT NULL
);

-- ── 回合 trace（§13.4；不存原文）────────────────────────────
CREATE TABLE IF NOT EXISTS traces (
  id             TEXT PRIMARY KEY,
  turn_id        TEXT NOT NULL UNIQUE,
  at             TEXT NOT NULL,
  query_hash     TEXT,
  gate           TEXT,
  candidates     INTEGER NOT NULL DEFAULT 0,
  eligible       INTEGER NOT NULL DEFAULT 0,
  quota          INTEGER NOT NULL DEFAULT 0,
  max_c          REAL NOT NULL DEFAULT 0,
  injected_chars INTEGER NOT NULL DEFAULT 0,
  rejects_json   TEXT,
  egress_json    TEXT,
  snapshot_id    TEXT,
  params_json    TEXT
);
CREATE INDEX IF NOT EXISTS idx_traces_at ON traces(at);

-- ── 身份导入审批（§11.4-B；候选默认不生效）──────────────────
CREATE TABLE IF NOT EXISTS identity_imports (
  id             TEXT PRIMARY KEY,
  at             TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',   -- pending|approved|rejected
  digest         TEXT,
  bundle_json    TEXT NOT NULL,
  candidates_json TEXT NOT NULL,
  conflicts_json TEXT NOT NULL DEFAULT '[]',
  import_map_json TEXT NOT NULL DEFAULT '{}',
  approved_by    TEXT,
  approved_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_identity_imports_status ON identity_imports(status);

-- ── 人物印象 / 经历（P1）────────────────────────────────────
CREATE TABLE IF NOT EXISTS person_impressions (
  person_id     TEXT NOT NULL,
  dim           TEXT NOT NULL,
  value         REAL NOT NULL,
  evidence_refs TEXT NOT NULL DEFAULT '[]',
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (person_id, dim)
);
CREATE TABLE IF NOT EXISTS person_impression_log (
  id           TEXT PRIMARY KEY,
  person_id    TEXT NOT NULL,
  dim          TEXT NOT NULL,
  delta        REAL NOT NULL,
  evidence_ref TEXT,
  at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_impression_log_at ON person_impression_log(person_id, dim, at);
CREATE TABLE IF NOT EXISTS person_episodes (
  id         TEXT PRIMARY KEY,
  person_id  TEXT NOT NULL,
  at         TEXT NOT NULL,
  summary    TEXT NOT NULL,
  event_refs TEXT NOT NULL DEFAULT '[]',
  kind       TEXT NOT NULL DEFAULT 'event',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_person_episodes ON person_episodes(person_id, at);

-- ── 学习入口（P3）：来源 / 候选 / 兴趣 ───────────────────────
CREATE TABLE IF NOT EXISTS learning_sources (
  id           TEXT PRIMARY KEY,
  url          TEXT,
  source_kind  TEXT,
  title        TEXT,
  fetched_at   TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  note         TEXT
);
CREATE TABLE IF NOT EXISTS learning_candidates (
  id             TEXT PRIMARY KEY,
  source_id      TEXT NOT NULL,
  kind           TEXT NOT NULL,            -- topic|fact
  text           TEXT NOT NULL,
  quote          TEXT,
  confidence     REAL,
  status         TEXT NOT NULL DEFAULT 'quarantined',  -- quarantined|stable|rejected|promoted
  evidence_count INTEGER NOT NULL DEFAULT 1,
  first_seen     TEXT NOT NULL,
  last_seen      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learning_status ON learning_candidates(status);
CREATE INDEX IF NOT EXISTS idx_learning_text ON learning_candidates(kind, text);
CREATE TABLE IF NOT EXISTS learning_candidate_sources (
  kind       TEXT NOT NULL,
  text       TEXT NOT NULL,
  source_id  TEXT NOT NULL,
  at         TEXT NOT NULL,
  PRIMARY KEY (kind, text, source_id)
);
CREATE TABLE IF NOT EXISTS interests (
  id           TEXT PRIMARY KEY,
  topic        TEXT NOT NULL UNIQUE,
  weight       REAL NOT NULL DEFAULT 0,
  evidence_json TEXT NOT NULL DEFAULT '[]',
  status       TEXT NOT NULL DEFAULT 'candidate',  -- candidate|active|retired
  updated_at   TEXT NOT NULL
);

-- ── 习惯（P4-5）──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS habits (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  key        TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 1,
  first_seen TEXT NOT NULL,
  last_seen  TEXT NOT NULL,
  UNIQUE(kind, key)
);

CREATE TABLE IF NOT EXISTS person_lessons (
  id         TEXT PRIMARY KEY,
  person_id  TEXT NOT NULL,
  text       TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'manual',
  status     TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_person_lessons ON person_lessons(person_id, created_at);

CREATE TABLE IF NOT EXISTS self_chapters (
  id           TEXT PRIMARY KEY,
  title        TEXT,
  summary      TEXT NOT NULL,
  period_start TEXT,
  period_end   TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_links (
  parent_id TEXT NOT NULL,
  child_id  TEXT NOT NULL,
  at        TEXT NOT NULL,
  PRIMARY KEY (parent_id, child_id)
);
CREATE INDEX IF NOT EXISTS idx_memory_links_child ON memory_links(child_id);

CREATE INDEX IF NOT EXISTS idx_mem_created ON memories(created_at);
CREATE INDEX IF NOT EXISTS idx_mem_origin ON memories(origin);
CREATE INDEX IF NOT EXISTS idx_pf_person_status ON person_facts(person_id, status);

CREATE TABLE IF NOT EXISTS mental_state_slots (
  id                TEXT PRIMARY KEY,
  slot_key          TEXT NOT NULL,
  subject_kind      TEXT NOT NULL,
  subject_id        TEXT,
  value_json        TEXT NOT NULL,
  summary           TEXT NOT NULL,
  confidence        REAL NOT NULL DEFAULT 0.5,
  epistemic         TEXT NOT NULL DEFAULT 'observed',
  visibility        TEXT NOT NULL DEFAULT 'owner',
  valid_from        INTEGER,
  valid_to          INTEGER,
  status            TEXT NOT NULL DEFAULT 'active',
  source_refs_json  TEXT NOT NULL DEFAULT '[]',
  version           INTEGER NOT NULL DEFAULT 1,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mental_state_slot ON mental_state_slots(slot_key, subject_kind, subject_id, status);
CREATE INDEX IF NOT EXISTS idx_mental_state_updated ON mental_state_slots(status, updated_at);

CREATE TABLE IF NOT EXISTS mental_state_links (
  id                TEXT PRIMARY KEY,
  from_id           TEXT NOT NULL,
  to_id             TEXT NOT NULL,
  relation          TEXT NOT NULL DEFAULT 'related',
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  created_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mental_state_links_from ON mental_state_links(from_id);
CREATE INDEX IF NOT EXISTS idx_mental_state_links_to ON mental_state_links(to_id);
