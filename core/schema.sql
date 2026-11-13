-- 表结构（重写版）
--
-- 依据：§4.1 四级口径 / §4.2 记忆主表核心列 / §4.3 逻辑目录 43 张（★ = MVP 29 张）
-- 铁律：43 张逻辑表**一张不少、一张不多**；memories 的列必须覆盖 §4.2 全部条目。
-- 文档未给列定义的表，按其在设计中的用途做最小实现，记账见 `next/core/schema-notes.md`。
-- ★ = §4.3 的 MVP 标注（29 张），逐表映射也记在 schema-notes.md（§4.1 要求映射表）。
--
-- 表清单（★ = MVP）：
--   memories★ memory_sources★ memory_relations★ memory_revisions★ memory_conflicts★ memory_conflict_items★
--   facts★ memory_fts★ memory_fts_tri★ memory_gram★ access_log★ context_snapshots★ context_snapshot_items★
--   intentions★ audit_logs★ deletion_jobs★ approval_requests quarantine★ constitution★ persona_versions★
--   traits★ trait_history locks★ state_kv★ affect_events persons★ relationship_events habits★ habit_events
--   self_claims★ goals★ milestones beliefs★ belief_evidence plans★ plan_steps decisions★
--   learning_candidates skills skill_versions parameter_definitions parameter_versions evaluation_runs
-- 另加 2 张本版新增（尚需回写文档 §4.3）：memory_events / outbox

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
-- §14-6「SQLite 写竞争 → WAL + 单写者队列 + busy_timeout」：
-- WAL 已有；busy_timeout 在这里设（写锁被占时等待而不是立刻 SQLITE_BUSY）。
-- 单写者队列是**宿主进程内**的职责（DDL 保证不了"只有一个写者"），已登记在待批台账 P2-ENTITY-MAP 之外，见 docs/裁决清单.md。
PRAGMA busy_timeout = 5000;

-- ══════════════ 记忆主表（§4.2 核心列，逐条覆盖）══════════════
CREATE TABLE IF NOT EXISTS memories (
  operation_id  TEXT,                       -- D2：幂等操作关联（recovery 判定业务是否已落地）
  id                  TEXT PRIMARY KEY,
  owner_user_id       TEXT,
  project_id          TEXT,
  memory_type         TEXT NOT NULL
                      CHECK (memory_type IN ('episodic','semantic','social','procedural','affective','prospective','identity')),
  title               TEXT,
  content             TEXT,                    -- 原始文本（detail 的载体之一）
  gist                TEXT NOT NULL,           -- 可错的摘要
  detail              TEXT,                    -- 永不删除
  quote               TEXT,                    -- 永不改写（抽取必须 indexOf 命中）
  epistemic_status    TEXT NOT NULL DEFAULT 'observed'
                      CHECK (epistemic_status IN ('observed','confirmed','inferred','hypothesis','disputed','retracted')),
  origin              TEXT NOT NULL DEFAULT 'heard'
                      CHECK (origin IN ('heard','said','inferred','imported','dreamed')),
  confidence          REAL NOT NULL DEFAULT 0.6,
  importance          REAL NOT NULL DEFAULT 0.5,
  s_strength          REAL NOT NULL DEFAULT 1 CHECK (s_strength >= 0),
  memory_strength     REAL NOT NULL DEFAULT 1, -- 对外名（唯一权威）
  -- 库内兼容列：用同表 CHECK 强制与 memory_strength 相等，任何一边单独改都会被拒（不靠触发器）
  r_strength          REAL NOT NULL DEFAULT 1
                      CHECK (r_strength = memory_strength),
  access_count        INTEGER NOT NULL DEFAULT 0,
  last_access_at      TEXT,                    -- 历史兼容；R25 起新代码**不得读取**（不参与衰减/生命周期）
  last_recalled_at    TEXT,                    -- 系统自动召回
  last_user_accessed_at TEXT,                  -- 用户主动查看（参与生命周期）
  last_reinforced_at  TEXT,                    -- 有效强化（参与衰减与生命周期）
  last_decay_at       TEXT,                    -- 上次结算衰减的时刻
  dormant_since       TEXT,                    -- §5.7：进入 dormant 的时刻（dormant→archived 的 90 天从这里起算）
  last_verified_at    TEXT,
  -- 【实现自设·约束】下界 > 0 是实现自设（文档未规定）；H ≤ 0 会让 e^(−Δt/τ) > 1，衰减变成增强。
  half_life_days      REAL CHECK (half_life_days IS NULL OR half_life_days > 0),  -- 每条自己的 H（必须 > 0）；NULL 时查参数
  valence             REAL,
  arousal             REAL,
  fact_key            TEXT,
  value               TEXT,
  sensitivity         TEXT NOT NULL DEFAULT 'personal'
                      CHECK (sensitivity IN ('normal','personal','sensitive','restricted')),
  -- §10.1：由 sensitivity 派生（normal→allow / personal→redact / sensitive→confirm / restricted→deny）
  -- 注意：**不给 DEFAULT**。§10.1 要求它由 sensitivity 派生，
  -- 若留 DEFAULT 'redact'，则 sensitivity=restricted 时默认值本身就违反派生约束（插入必失败）。
  -- 写入方必须先算派生值再插入（derive() 在批 6 落地）。
  cloud_policy        TEXT
                      CHECK (cloud_policy IS NULL OR (cloud_policy IN ('allow','redact','confirm','deny')
                             AND cloud_policy = CASE sensitivity
                                   WHEN 'normal' THEN 'allow'
                                   WHEN 'personal' THEN 'redact'
                                   WHEN 'sensitive' THEN 'confirm'
                                   ELSE 'deny' END)),
  scope_type          TEXT NOT NULL DEFAULT 'global',
  scope_id            TEXT,
  -- §4.5 六值：candidate / active / dormant / superseded / archived / deleted
  -- §10.3：DB 未回执的写入一律停留在 candidate，不得直接 active
  status              TEXT NOT NULL DEFAULT 'candidate'
                      CHECK (status IN ('candidate','active','dormant','superseded','archived','deleted')),
  occurred_at         TEXT,
  valid_from          TEXT,
  valid_until         TEXT,
  tz_offset           INTEGER,
  local_date          TEXT,
  supersedes_memory_id TEXT,
  content_hash        TEXT,
  pinned              INTEGER NOT NULL DEFAULT 0,
  needs_review        INTEGER NOT NULL DEFAULT 0,
  pack_key            TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT
);
-- §10.1：省略 cloud_policy 时按 sensitivity 派生（插入后补齐，再经 CHECK 复核）
CREATE TRIGGER IF NOT EXISTS trg_mem_cloud_policy_derive
AFTER INSERT ON memories
WHEN NEW.cloud_policy IS NULL
BEGIN
  UPDATE memories
     SET cloud_policy = CASE NEW.sensitivity
                          WHEN 'normal' THEN 'allow'
                          WHEN 'personal' THEN 'redact'
                          WHEN 'sensitive' THEN 'confirm'
                          ELSE 'deny' END
   WHERE id = NEW.id;
END;

CREATE INDEX IF NOT EXISTS idx_mem_active   ON memories(status, memory_type, occurred_at);
CREATE INDEX IF NOT EXISTS idx_mem_scope    ON memories(scope_type, scope_id, status);
CREATE INDEX IF NOT EXISTS idx_mem_fact     ON memories(fact_key, status);
CREATE INDEX IF NOT EXISTS idx_mem_owner    ON memories(owner_user_id, status);
-- §5.2：同 content_hash 的语义是**合并**（access_count 相加），不是插入失败，
-- 所以这里只建普通索引，不做 UNIQUE 约束
CREATE INDEX IF NOT EXISTS idx_mem_hash ON memories(content_hash) WHERE content_hash IS NOT NULL;

-- 记忆来源（谁说的、在哪一轮）
CREATE TABLE IF NOT EXISTS memory_sources (
  id TEXT PRIMARY KEY,
  memory_id TEXT NOT NULL,
  session_id TEXT,
  turn_id TEXT,
  speaker TEXT,                 -- user / assistant / tool / system
  quote_ref TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msrc_mem ON memory_sources(memory_id);

-- 记忆之间的关系（删除时按引用计数处理，不误删共享边）
CREATE TABLE IF NOT EXISTS memory_relations (
  id TEXT PRIMARY KEY,
  from_memory_id TEXT NOT NULL,
  to_memory_id   TEXT NOT NULL,
  -- 关系类型的取值**文档未定义**（§4.3 只列出表名，全文无 contradicts/supports/refines 等词）。
  -- 按"不得编造"原则：此处不设枚举 CHECK，只要求非空；待文档补充后再收紧。
  -- 【实现自设·约束】文档未规定该列可空性；一条关系边没有类型即脏数据，故要求 NOT NULL。
  relation       TEXT NOT NULL,
  weight         REAL NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mrel_from ON memory_relations(from_memory_id);
CREATE INDEX IF NOT EXISTS idx_mrel_to   ON memory_relations(to_memory_id);

-- 修订史
CREATE TABLE IF NOT EXISTS memory_revisions (
  id TEXT PRIMARY KEY,
  memory_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  diff TEXT,
  actor TEXT,
  created_at TEXT NOT NULL
);

-- 冲突（成组）
CREATE TABLE IF NOT EXISTS memory_conflicts (
  id TEXT PRIMARY KEY,
  fact_key TEXT,
  status TEXT NOT NULL DEFAULT 'open',   -- open/resolved
  resolution TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS memory_conflict_items (
  id TEXT PRIMARY KEY,
  conflict_id TEXT NOT NULL,
  memory_id TEXT NOT NULL
);

-- 事实键（同事实只留最新 active）
CREATE TABLE IF NOT EXISTS facts (
  fact_key TEXT PRIMARY KEY,
  value TEXT,
  memory_id TEXT,
  updated_at TEXT NOT NULL
);

-- 全文检索：三索引（自检第 2 项要求"三索引均可查询"）
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts     USING fts5(memory_id UNINDEXED, gist, detail, content, tokenize='unicode61');
CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts_tri USING fts5(memory_id UNINDEXED, gist, detail, tokenize='trigram');
CREATE TABLE IF NOT EXISTS memory_gram (
  memory_id TEXT NOT NULL,
  gram TEXT NOT NULL,
  pos INTEGER
);
CREATE INDEX IF NOT EXISTS idx_gram_gram ON memory_gram(gram);
CREATE INDEX IF NOT EXISTS idx_gram_mem  ON memory_gram(memory_id);

-- 观测
CREATE TABLE IF NOT EXISTS access_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id TEXT,
  -- §4.4：actor 四值、access_source 六值（原 kind 列与 access_source 重复，已删除）
  -- 只有 actor=user 且 access_source ∈ {explicit_query, user_detail_view, timeline_view}
  -- 才更新 last_user_accessed_at（admin_view 不在名单内）
  actor TEXT NOT NULL
        CHECK (actor IN ('user','agent','system','admin')),
  access_source TEXT NOT NULL
        CHECK (access_source IN ('auto_recall','explicit_query','user_detail_view','admin_view','timeline_view','eval_replay')),
  query TEXT,
  channel TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_access_mem ON access_log(memory_id, at);

CREATE TABLE IF NOT EXISTS context_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  session_id TEXT,
  model TEXT,                 -- §7.4：本次组装面向的模型（不同模型预算不同，必须记）
  created_at TEXT NOT NULL,
  text TEXT,
  prefix_hash TEXT,           -- §12.6 / 快照字段要求
  tail_hash TEXT,
  persona_ver INTEGER,
  constitution_ver INTEGER,   -- §7.4：宪法版本
  profile_ver INTEGER,        -- §7.4：档案版本（锚/偏好变更即递增）
  policy_applied TEXT,        -- §7.4：本次生效的隐私策略（G2 结果摘要）
  body_hash TEXT,             -- §7.4：正文哈希（去重与复现）
  tokens_used INTEGER,
  token_budget INTEGER,
  total_budget INTEGER
);
CREATE TABLE IF NOT EXISTS context_snapshot_items (
  id TEXT PRIMARY KEY,
  snapshot_id TEXT NOT NULL,
  layer TEXT NOT NULL,        -- CTX-C0..C6
  ref_id TEXT,
  chars INTEGER,
  cut_priority INTEGER
);

-- 意图
CREATE TABLE IF NOT EXISTS intentions (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  due_at TEXT,
  memory_id TEXT,
  created_at TEXT NOT NULL
);

-- 治理
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  actor TEXT,
  -- §10.4/§10.5：审计**不得存正文**（只存 id/动作/摘要）。写入方必须守，schema 无法完全约束，
  -- 故此处只加长度上限作为兜底：detail 超过 512 字符基本可以判定是把正文塞进来了。
  -- 【实现自设·约束】512 是实现自设的兜底（文档只要求审计不得成为隐藏正文存储）。
  detail TEXT CHECK (detail IS NULL OR length(detail) <= 512),
  prev_hash TEXT,
  hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_logs(at);

CREATE TABLE IF NOT EXISTS deletion_jobs (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL DEFAULT 'memory',
  target_id TEXT NOT NULL,
  reason TEXT,
  -- §10.4 回执四态：completed / partially_completed / failed / pending_backup_expiry
  -- 另保留 pending / running 表示作业尚未跑完（回执只在终态给出四态之一）
  -- 【实现自设】文档 §10.4 只给出四种**回执**状态；pending/running 是作业进行态，文档未枚举其名。
  -- 登记位置：schema-extra-columns.md「实现自设枚举」。
  status TEXT NOT NULL DEFAULT 'pending'
         CHECK (status IN ('pending','running','completed','partially_completed','failed','pending_backup_expiry')),
  -- §10.4 七步固定顺序（与文档逐字一致）：raw → summary → fts → vector → cache → backup → relations
  -- 即：原文 → 摘要 → 全文索引 → 向量索引 → 缓存 → 备份 → 关系边
  -- steps_json 形如 {"raw":"done","summary":"pending",…}；键集必须 ⊆ 上述七步（由触发器校验）
  steps_json TEXT NOT NULL DEFAULT '{}'
             CHECK (json_valid(steps_json)),
  created_at TEXT NOT NULL,
  finished_at TEXT
);

-- §10.4：steps_json 只允许七个步骤作为键（插入与更新都校验）
CREATE TRIGGER IF NOT EXISTS trg_deletion_steps_keys_ins
BEFORE INSERT ON deletion_jobs
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.steps_json)
   WHERE key NOT IN ('raw','summary','fts','vector','cache','backup','relations')
)
BEGIN
  SELECT RAISE(ABORT, 'steps_json 含未登记的删除步骤');
END;

CREATE TRIGGER IF NOT EXISTS trg_deletion_steps_keys_upd
BEFORE UPDATE OF steps_json ON deletion_jobs
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.steps_json)
   WHERE key NOT IN ('raw','summary','fts','vector','cache','backup','relations')
)
BEGIN
  SELECT RAISE(ABORT, 'steps_json 含未登记的删除步骤');
END;

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  tool TEXT,
  args_json TEXT,
  risk TEXT,
  -- 【实现自设】文档 §10.2 提到审批票的生命周期，但未逐一枚举状态字符串；此处为实现自设。
  status TEXT NOT NULL DEFAULT 'pending'
         CHECK (status IN ('pending','approved','denied','expired','used')),
  -- §10.1 审批必须绑定的 7 项
  memory_ids TEXT,
  payload_hash TEXT,
  provider TEXT,
  model TEXT,
  purpose TEXT,
  action_hash TEXT,
  expires_at TEXT,
  decided_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

-- 隔离区（独立表，不属 status 生命周期轴）
CREATE TABLE IF NOT EXISTS quarantine (
  id TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  payload_hash TEXT,
  raw_path TEXT,             -- 坏候选落盘路径；**不得**在此表存正文（§10.5）
  chars INTEGER,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

-- 人格
CREATE TABLE IF NOT EXISTS constitution (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  hash TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS persona_versions (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  diff TEXT,
  hash TEXT,
  actor TEXT,
  created_at TEXT NOT NULL,
    reason TEXT
);
CREATE TABLE IF NOT EXISTS traits (
  dim TEXT PRIMARY KEY,
  -- §6.6：维度分值一律 0–100
  value REAL NOT NULL CHECK (value >= 0 AND value <= 100),
  -- 【实现自设】文档 §6.3 分"6 基础 / 13 扩展"，但未规定字段名与取值；kind 为实现自设。
  kind TEXT NOT NULL CHECK (kind IN ('basic','extended')),
  -- §6.6 三开关（由种子数据按 kind 落默认值；见下方 INSERT）
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  injection_enabled INTEGER NOT NULL DEFAULT 0 CHECK (injection_enabled IN (0,1)),
  evolution_enabled INTEGER NOT NULL DEFAULT 0 CHECK (evolution_enabled IN (0,1)),
  rules_count INTEGER NOT NULL DEFAULT 0 CHECK (rules_count >= 0),  -- §6.3：≥3 条规则才允许注入
  updated_at TEXT NOT NULL,
  -- §6.3/§6.6：没有规则或未启用时，不得开启行为注入
  CHECK (injection_enabled = 0 OR (enabled = 1 AND rules_count >= 3))
);

-- §6.3/§6.6：19 维种子（6 基础维默认开启；13 扩展维默认关闭，需显式开启并配齐 ≥3 条规则）
INSERT OR IGNORE INTO traits (dim, value, kind, enabled, injection_enabled, evolution_enabled, rules_count, updated_at) VALUES
  -- rules_count = 0：§15-5 明确 18 条规则正文仍属 [未决]，不得在数据层谎称"已配齐 ≥3 条"
  ('warmth',80,'basic',1,0,1,0,'seed'), ('rationality',85,'basic',1,0,1,0,'seed'),
  ('initiative',65,'basic',1,0,1,0,'seed'), ('humor',45,'basic',1,0,1,0,'seed'),
  ('patience',90,'basic',1,0,1,0,'seed'), ('verbosity',70,'basic',1,0,1,0,'seed'),
  ('openness',50,'extended',0,0,0,0,'seed'), ('conscientiousness',50,'extended',0,0,0,0,'seed'),
  ('extraversion',50,'extended',0,0,0,0,'seed'), ('agreeableness',50,'extended',0,0,0,0,'seed'),
  ('neuroticism',50,'extended',0,0,0,0,'seed'), ('sharpness',50,'extended',0,0,0,0,'seed'),
  ('clinginess',50,'extended',0,0,0,0,'seed'), ('curiosity',50,'extended',0,0,0,0,'seed'),
  ('orderliness',50,'extended',0,0,0,0,'seed'), ('expressiveness',50,'extended',0,0,0,0,'seed'),
  ('affect_display',50,'extended',0,0,0,0,'seed'), ('boundary_sense',50,'extended',0,0,0,0,'seed'),
  ('self_deprecation',50,'extended',0,0,0,0,'seed');

CREATE TABLE IF NOT EXISTS trait_history (
  id TEXT PRIMARY KEY,
  dim TEXT NOT NULL,
  old_value REAL,
  new_value REAL,
  evidence TEXT,
  version INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS locks (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL
      CHECK (kind IN ('HARD', 'ANCHOR', 'clamp', 'ratchet', 'freeze')),  -- §6.2：kind 只能取这五种锁
  text TEXT NOT NULL,
  source TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS state_kv (
  k TEXT PRIMARY KEY,
  v TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS affect_events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  appraisal TEXT,
  emotion TEXT,
  intensity REAL,
  valence REAL,
  arousal REAL,
  source TEXT
);

-- 关系与习惯
CREATE TABLE IF NOT EXISTS persons (
  id TEXT PRIMARY KEY,
  name TEXT,
  relation TEXT,
  -- §6.5：四维区间 [0,1]
  familiarity REAL NOT NULL DEFAULT 0 CHECK (familiarity >= 0 AND familiarity <= 1),
  closeness REAL NOT NULL DEFAULT 0 CHECK (closeness >= 0 AND closeness <= 1),
  trust REAL NOT NULL DEFAULT 0 CHECK (trust >= 0 AND trust <= 1),
  mood_debt REAL NOT NULL DEFAULT 0 CHECK (mood_debt >= 0 AND mood_debt <= 1),
  -- 【实现自设】文档 §6.5 用中文描述四个跃迁（陌生→认识→熟悉→亲近→依赖），未规定英文状态名。
  stage TEXT CHECK (stage IN ('stranger','acquaintance','familiar','close','dependent')),
  stage_since TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS relationship_events (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,          -- 幂等键一列，禁止 NULL（NULL 会绕过 UNIQUE）
  event_kind TEXT NOT NULL,
  delta_json TEXT,
  at TEXT NOT NULL,
  UNIQUE (person_id, evidence_id, event_kind)     -- §6.5 幂等键
);
CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY,
  cue TEXT NOT NULL,
  routine TEXT NOT NULL,
  h REAL NOT NULL DEFAULT 0 CHECK (h >= 0 AND h <= 1),   -- §6.5：h ∈ [0,1]
  fire_count INTEGER NOT NULL DEFAULT 0 CHECK (fire_count >= 0),
  last_fire_at TEXT,
  last_decay_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS habit_events (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL,
  kind TEXT NOT NULL,          -- reinforce / decay / promote
  at TEXT NOT NULL,
  period_start TEXT NOT NULL,  -- §6.5 幂等：每周期只处理一次（NULL 会绕过 UNIQUE）
  delta REAL,
  UNIQUE (habit_id, period_start)   -- 键里**不含** kind（同一周期不允许 decay/promote 各写一行）
);

-- 自我与认知
CREATE TABLE IF NOT EXISTS self_claims (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  -- 裁决 R8-2（2026-11-10，人类）：
  --   · evidence_refs 存**可追溯的记忆引用**（JSON 数组，元素至少含 memory_id）；
  --   · evidence_count **不再是独立事实来源**，而是 count(distinct 有效 memory_id) 的**派生缓存**，
  --     激活判断时必须按"当前有效引用"重算，不得只信写入时算过的旧值；
  --   · 无效引用（记忆不存在/已删除/不可访问）、重复引用、关联性不通过的引用，都不计入。
  evidence_refs TEXT NOT NULL DEFAULT '[]',
  evidence_count INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT,
  last_seen_at TEXT,
  weight REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  horizon TEXT NOT NULL DEFAULT 'now'
      CHECK (horizon IN ('now', 'week', 'month', 'long')),   -- §8.1 四档（按截止时间）
  progress REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  due_at TEXT,
  closed_at TEXT,
  close_evidence TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  at TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 0.5,
  note TEXT
);
CREATE TABLE IF NOT EXISTS beliefs (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS belief_evidence (
  id TEXT PRIMARY KEY,
  belief_id TEXT NOT NULL,
  memory_id TEXT,
  weight REAL NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  plan_scope TEXT NOT NULL DEFAULT 'default',   -- 同一 scope 内只允许一个 active
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_scope_active ON plans(plan_scope) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS plan_steps (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  idx INTEGER NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo',
  due_at TEXT,
  done_at TEXT
);
CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  based_on TEXT,               -- 基于哪些证据
  excluded TEXT,               -- 排除了什么（§8 要求）
  at TEXT NOT NULL
);

-- 学习与技能
CREATE TABLE IF NOT EXISTS learning_candidates (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload TEXT,
  confidence REAL,
  evidence_count INTEGER,
  span_days INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  body TEXT,
  h REAL NOT NULL DEFAULT 0.5,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skill_versions (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  body TEXT,
  created_at TEXT NOT NULL
);

-- 参数与评测
CREATE TABLE IF NOT EXISTS parameter_definitions (
  key TEXT PRIMARY KEY,
  default_json TEXT,
  desc_text TEXT
);
CREATE TABLE IF NOT EXISTS parameter_versions (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  value_json TEXT,
  version INTEGER NOT NULL,
  by_who TEXT,
  reason TEXT,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS evaluation_runs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,          -- experiment_a / experiment_b / lifecycle_l0 / lifecycle_l1
  dataset TEXT,
  algorithm_version TEXT,
  config_version INTEGER,
  metrics_json TEXT,
  at TEXT NOT NULL
);

-- ══════════════ 重写版新增（不在 43 张逻辑目录内，需回写文档 §4.3）══════════════
-- 诚实记账：以下 2 张是新实现需要的，文档 §4.3 尚未登记。
-- §5.6.1 V（向量）通道的候选向量存储（文档未在 §4.3 建表 → 文档外表，登记在 registry.EXTRA_TABLES）
-- 设计决策：**不往 memories 加列**（每行会胖 ~2 KB，且换模型要重写业务表），
-- 单独一张小表支持"多模型/多版本 + 只重建向量"。
CREATE TABLE IF NOT EXISTS memory_embeddings (
  memory_id  TEXT NOT NULL,
  model      TEXT NOT NULL,           -- 例：bge-small-zh-v1.5
  dim        INTEGER NOT NULL,
  vec        BLOB NOT NULL,           -- float32 小端连续存储（512 维 = 2048 B）；比 JSON 文本小 5 倍、读快 4–17 倍（实测见 docs）
  created_at TEXT NOT NULL,
  PRIMARY KEY (memory_id, model)
);
CREATE INDEX IF NOT EXISTS idx_memb_model ON memory_embeddings(model);

CREATE TABLE IF NOT EXISTS memory_events (
  id TEXT PRIMARY KEY,
  memory_id TEXT NOT NULL,
  -- 【实现自设】文档 §5.8.5 只给事件语义（创建/强化/纠正/状态转换/恢复），未规定字符串。
  -- 登记位置：registry.js 的 ENUM_OWN（memory_events.kind）。
  kind TEXT NOT NULL
       CHECK (kind IN ('created','reinforced','corrected','status','restored','history_complete')),
  at TEXT NOT NULL,            -- 事件时间（逻辑时钟）
  seq INTEGER NOT NULL,
  payload TEXT
);
CREATE INDEX IF NOT EXISTS idx_mev_mem ON memory_events(memory_id, seq);
CREATE INDEX IF NOT EXISTS idx_mev_at  ON memory_events(at, seq);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL
       CHECK (type IN ('memory.encoded','memory.recalled','memory.archived',
                       'affect.changed','relationship.updated',
                       'persona.proposed','persona.committed',
                       'intention.due','context.assembled','goal.proposed','turn.ended')),
  payload TEXT,
  -- 【实现自设】文档 §9.2 只描述"退避→死信待人工"，未给出状态字符串；pending/processing/done/dead 为实现自设。
  status TEXT NOT NULL DEFAULT 'pending'
         CHECK (status IN ('pending','processing','done','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,        -- §9.2：指数退避 1s→2s→4s，上限 5min
  last_error TEXT,
  created_at TEXT NOT NULL,
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_outbox_due ON outbox(status, next_attempt_at);

CREATE TABLE IF NOT EXISTS learnings (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload TEXT,
  status TEXT NOT NULL DEFAULT 'committed',
  created_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  diff TEXT
);
CREATE TABLE IF NOT EXISTS learning_observations (
  id TEXT PRIMARY KEY,
  learning_id TEXT NOT NULL,
  at TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  degraded INTEGER NOT NULL DEFAULT 0,
  verdict_json TEXT
);
CREATE TABLE IF NOT EXISTS learning_rollbacks (
  id TEXT PRIMARY KEY,
  learning_id TEXT NOT NULL,
  at TEXT NOT NULL,
  reason TEXT,
  verdict_json TEXT,
  payload_json TEXT
);
CREATE TABLE IF NOT EXISTS stumbles (
  id TEXT PRIMARY KEY,
  signature TEXT NOT NULL,
  at TEXT NOT NULL
);


-- §4.5 (TRIGGER, not a column constraint):：`deleted` 只能由删除作业置位（绕过 deletion_jobs 即 bug）
CREATE TRIGGER IF NOT EXISTS trg_memories_deleted_requires_job
BEFORE UPDATE OF status ON memories
FOR EACH ROW
WHEN NEW.status = 'deleted'
 AND NOT EXISTS (SELECT 1 FROM deletion_jobs WHERE target_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'MIND_DELETED_REQUIRES_JOB: deleted 必须经由 deletion_jobs');
END;

-- ═══════════════════════════════════════════════════════════════
-- Mind Core 1A · D1–D4（L2 授权批，仅此四项）
--   D1 operation_keys 表；D2 索引；
--   D3/D4 memories 两个状态列（默认 'unknown'，**不得**回填为 pending）
-- ═══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS operation_keys (
  scope_type   TEXT NOT NULL,
  scope_id     TEXT NOT NULL,                 -- 全局作用域用 '__global__'，禁止真 NULL
  operation_id TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('pending','succeeded','rejected','failed')),
  result_ref   TEXT,
  error_code   TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (scope_type, scope_id, operation_id),
  CHECK (status <> 'succeeded' OR (result_ref IS NOT NULL AND length(result_ref) > 0))
);

CREATE INDEX IF NOT EXISTS idx_operation_keys_status ON operation_keys(status, updated_at);

ALTER TABLE memories ADD COLUMN extraction_status TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE memories ADD COLUMN evaluation_status TEXT NOT NULL DEFAULT 'unknown';
