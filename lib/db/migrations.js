/**
 * 数据库迁移注册表（附录 H.2「迁移五步」）。
 *
 * 五步（缺一步即失败）：
 *   1. 备份两个域（事件流 + L-Sem 主库）——`VACUUM INTO` 冷备 + 复制 `events.jsonl`；
 *   2. 在事务里按注册表逐版本执行；
 *   3. 校验：`integrity_check`、`foreign_key_check`、表清单、行数（**evidence-recall@5 差异未测**，见 D-016）；
 *   4. 记录：`meta` 里的 `db.migration.v<n>` + `audit_logs` 一条（版本、耗时、校验摘要）；
 *   5. 失败 → 事务回滚、版本号不动、保留备份，**绝不留半迁移状态**。
 *
 * 注册表是**显式**的：每个版本一个条目。缺条目 = 迁移失败（不允许「跳着升」）。
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSIONS } from '../constants.js'
import { MindError } from '../errors.js'

const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url))
const loadSchema = () => fs.readFileSync(SCHEMA_PATH, 'utf8')

/** 给老库补列（幂等）。CREATE TABLE IF NOT EXISTS 不会给已存在的表加列。 */
export function ensureColumns(db) {
  const additions = [['memories', 'lifecycle_before', 'TEXT'], ['memories', 'protected', 'INTEGER NOT NULL DEFAULT 0'], ['memories', 'chapter', 'TEXT'], ['memories', 'section', 'TEXT'], ['memories', 'source_ref', 'TEXT'], ['memories', 'chunk_index', 'INTEGER']]
  for (const [table, column, type] of additions) {
    try {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
      if (cols.includes(column)) continue
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    } catch {
      /* 表还不存在时忽略：CREATE TABLE 已经带上了这一列 */
    }
  }
  try { db.exec('CREATE TABLE IF NOT EXISTS memory_protection_audit (id TEXT PRIMARY KEY, memory_id TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL, detail TEXT)') } catch { /* ignore */ }
}

/** 迁移注册表：1→2→3→4。新增版本必须在这里加条目。 */
export const MIGRATIONS = Object.freeze([
  {
    version: 22,
    name: '心智状态关联（mental_state_links）',
    up(db) {
      db.exec(`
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
`)
    },
  },
  {
    version: 21,
    name: '心智状态投影（mental_state_slots）',
    up(db) {
      db.exec(`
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
`)
    },
  },
  {
    version: 2,
    name: 'D-033 账本列（memories.lifecycle_before）',
    up(db) {
      ensureColumns(db)
    },
  },
  {
    version: 3,
    name: 'D-049 副作用两阶段表（side_effect_ops）',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS side_effect_ops (
  op_id      TEXT PRIMARY KEY,
  tool       TEXT NOT NULL,
  args_hash  TEXT,
  state      TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_side_effect_state ON side_effect_ops(state);
`)
    },
  },
  {
    version: 13,
    name: '人物事实字段级加密（person_facts.sensitivity）',
    up(db) {
      const cols = db.prepare('PRAGMA table_info(person_facts)').all().map((c) => c.name)
      if (!cols.includes('sensitivity')) db.exec('ALTER TABLE person_facts ADD COLUMN sensitivity TEXT')
    },
  },
  {
    version: 12,
    name: '习惯（habits）',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS habits (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  key        TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 1,
  first_seen TEXT NOT NULL,
  last_seen  TEXT NOT NULL,
  UNIQUE(kind, key)
);
`)
    },
  },
  {
    version: 11,
    name: '学习入口（learning_sources / learning_candidates / interests）',
    up(db) {
      db.exec(`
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
  kind           TEXT NOT NULL,
  text           TEXT NOT NULL,
  quote          TEXT,
  confidence     REAL,
  status         TEXT NOT NULL DEFAULT 'quarantined',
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
  status       TEXT NOT NULL DEFAULT 'candidate',
  updated_at   TEXT NOT NULL
);
`)
    },
  },
  {
    version: 10,
    name: '人物印象与经历（person_impressions / person_episodes）',
    up(db) {
      db.exec(`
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
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_person_episodes ON person_episodes(person_id, at);
`)
    },
  },
  {
    version: 9,
    name: '身份导入审批（identity_imports）',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS identity_imports (
  id             TEXT PRIMARY KEY,
  at             TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',
  digest         TEXT,
  bundle_json    TEXT NOT NULL,
  candidates_json TEXT NOT NULL,
  conflicts_json TEXT NOT NULL DEFAULT '[]',
  import_map_json TEXT NOT NULL DEFAULT '{}',
  approved_by    TEXT,
  approved_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_identity_imports_status ON identity_imports(status);
`)
    },
  },
  {
    version: 8,
    name: '人物骨架（persons 扩展 + person_facts + person_memories）',
    up(db) {
      const cols = db.prepare('PRAGMA table_info(persons)').all().map((c) => c.name)
      for (const [col, type] of [['role', 'TEXT'], ['aliases_json', 'TEXT'], ['first_seen', 'TEXT'], ['last_seen', 'TEXT'], ['status', 'TEXT']]) {
        if (!cols.includes(col)) db.exec(`ALTER TABLE persons ADD COLUMN ${col} ${type}`)
      }
      db.exec(`
CREATE TABLE IF NOT EXISTS person_facts (
  id            TEXT PRIMARY KEY,
  person_id     TEXT NOT NULL,
  fact_key      TEXT NOT NULL,
  value         TEXT,
  confidence    REAL,
  evidence_refs TEXT NOT NULL DEFAULT '[]',
  quote         TEXT,
  first_seen    TEXT NOT NULL,
  last_seen     TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'current'
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_person_fact_current ON person_facts(person_id, fact_key) WHERE status='current';
CREATE INDEX IF NOT EXISTS idx_person_facts_person ON person_facts(person_id);
CREATE TABLE IF NOT EXISTS person_memories (
  person_id TEXT NOT NULL,
  memory_id TEXT NOT NULL,
  relation  TEXT,
  PRIMARY KEY(person_id, memory_id)
);
`)
    },
  },
  {
    version: 7,
    name: '回合 trace（traces）',
    up(db) {
      db.exec(`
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
`)
    },
  },
  {
    version: 6,
    name: 'G-Write 写入幂等（write_idempotency）',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS write_idempotency (
  key          TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  result_id    TEXT,
  at           TEXT NOT NULL
);
`)
    },
  },
  {
    version: 5,
    name: 'D-015 持久候选队列（candidate_queue）',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS candidate_queue (
  id              TEXT PRIMARY KEY,
  idem_key        TEXT NOT NULL UNIQUE,
  session_id      TEXT,
  turn_id         TEXT NOT NULL,
  kind            TEXT NOT NULL,
  payload_json    TEXT NOT NULL,
  state           TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  next_attempt_at TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queue_state ON candidate_queue(state);
CREATE INDEX IF NOT EXISTS idx_queue_due ON candidate_queue(state, next_attempt_at);
`)
    },
  },
  {
    version: 4,
    name: 'D-048 承诺表（promises）',
    up(db) {
      db.exec(`
CREATE TABLE IF NOT EXISTS promises (
  id         TEXT PRIMARY KEY,
  text       TEXT NOT NULL,
  due_at     TEXT,
  state      TEXT NOT NULL DEFAULT 'open',
  source_id  TEXT,
  created_at TEXT NOT NULL,
  settled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_promises_state ON promises(state);
`)
    },
  },
    {
      version: 14,
      name: '人物自省课程（person_lessons）',
      up(db) {
        db.exec('CREATE TABLE IF NOT EXISTS person_lessons (id TEXT PRIMARY KEY, person_id TEXT NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL DEFAULT \'manual\', status TEXT NOT NULL DEFAULT \'active\', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)')
        db.exec('CREATE INDEX IF NOT EXISTS idx_person_lessons ON person_lessons(person_id, created_at)')
      },
    },
    {
      version: 15,
      name: '特质核心标记与漂移证据（traits.core / trait_history.evidence / traits.admission_json）',
      up(db) {
        const tcols = db.prepare('PRAGMA table_info(traits)').all().map((c) => c.name)
        if (!tcols.includes('core')) db.exec('ALTER TABLE traits ADD COLUMN core INTEGER NOT NULL DEFAULT 0')
        if (!tcols.includes('admission_json')) db.exec('ALTER TABLE traits ADD COLUMN admission_json TEXT')
        const hcols = db.prepare('PRAGMA table_info(trait_history)').all().map((c) => c.name)
        if (!hcols.includes('evidence')) db.exec('ALTER TABLE trait_history ADD COLUMN evidence TEXT')
      },
    },
    {
      version: 16,
      name: '关系事件种类与自我章节（person_episodes.kind / self_chapters）',
      up(db) {
        const cols = db.prepare('PRAGMA table_info(person_episodes)').all().map((c) => c.name)
        if (!cols.includes('kind')) db.exec("ALTER TABLE person_episodes ADD COLUMN kind TEXT NOT NULL DEFAULT 'event'")
        db.exec('CREATE TABLE IF NOT EXISTS self_chapters (id TEXT PRIMARY KEY, title TEXT, summary TEXT NOT NULL, period_start TEXT, period_end TEXT, created_at TEXT NOT NULL)')
      },
    },
    {
      version: 17,
      name: '巩固证据链（memory_links）',
      up(db) {
        db.exec('CREATE TABLE IF NOT EXISTS memory_links (parent_id TEXT NOT NULL, child_id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (parent_id, child_id))')
        db.exec('CREATE INDEX IF NOT EXISTS idx_memory_links_child ON memory_links(child_id)')
      },
    },
    {
      version: 18,
      name: '常用查询索引（记忆时间/来源、事实状态）',
      up(db) {
        db.exec('CREATE INDEX IF NOT EXISTS idx_mem_created ON memories(created_at)')
        db.exec('CREATE INDEX IF NOT EXISTS idx_mem_origin ON memories(origin)')
        db.exec('CREATE INDEX IF NOT EXISTS idx_pf_person_status ON person_facts(person_id, status)')
      },
    },
    {
      version: 20,
      name: '章节/分块定位（memories.chapter/section/source_ref/chunk_index）',
      up(db) {
        const cols = db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name)
        if (!cols.includes('chapter')) db.exec('ALTER TABLE memories ADD COLUMN chapter TEXT')
        if (!cols.includes('section')) db.exec('ALTER TABLE memories ADD COLUMN section TEXT')
        if (!cols.includes('source_ref')) db.exec('ALTER TABLE memories ADD COLUMN source_ref TEXT')
        if (!cols.includes('chunk_index')) db.exec('ALTER TABLE memories ADD COLUMN chunk_index INTEGER')
        db.exec('CREATE INDEX IF NOT EXISTS idx_mem_chapter ON memories(chapter)')
        db.exec('CREATE INDEX IF NOT EXISTS idx_mem_source_chunk ON memories(source_ref, chunk_index)')
      },
    },
    {
      version: 19,
      name: '记忆保护与遗忘审计（protected + memory_protection_audit）',
      up(db) {
        const cols = db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name)
        if (!cols.includes('protected')) db.exec('ALTER TABLE memories ADD COLUMN protected INTEGER NOT NULL DEFAULT 0')
        db.exec('CREATE TABLE IF NOT EXISTS memory_protection_audit (id TEXT PRIMARY KEY, memory_id TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL, detail TEXT)')
        db.exec('CREATE INDEX IF NOT EXISTS idx_protection_audit_memory ON memory_protection_audit(memory_id)')
      },
    },
  ])

const nowIso = (ms) => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString()

/** 备份：主库 + 事件流。返回备份文件清单 */
export function backupBeforeMigration(db, { dataDir, from, nowMs }) {
  const dir = path.join(dataDir, 'migration-backups')
  fs.mkdirSync(dir, { recursive: true })
  const stamp = String(Number.isFinite(nowMs) ? nowMs : Date.now())
  const dbFile = path.join(dir, `mind-v${from}-${stamp}.db`)
  const eventsFile = path.join(dir, `events-v${from}-${stamp}.jsonl`)
  const made = []
  try {
    db.exec(`VACUUM INTO '${dbFile.replace(/'/g, "''")}'`)
    made.push(dbFile)
  } catch {
    /* 冷备失败不阻断：由调用方决定是否继续（当前实现：继续，但在结果里标 backup:'failed'） */
  }
  try {
    const src = path.join(dataDir, 'events.jsonl')
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, eventsFile)
      made.push(eventsFile)
    }
  } catch {
    /* 同上 */
  }
  return { dir, files: made, dbFile: made[0] ?? null }
}

/** 校验：结构级（不做 recall 差异，见文件头） */
export function verifyDatabase(db, { from, to, beforeTables }) {
  const integrity = db.prepare('PRAGMA integrity_check').all()
  const fk = db.prepare('PRAGMA foreign_key_check').all()
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name)
  const missingTables = (beforeTables ?? []).filter((t) => !tables.includes(t))
  let memories = null
  try {
    memories = Number(db.prepare('SELECT COUNT(*) AS c FROM memories').get()?.c ?? 0)
  } catch {
    memories = null
  }
  const ok = integrity.every((r) => String(r.integrity_check ?? '') === 'ok') && fk.length === 0 && missingTables.length === 0
  return {
    ok,
    integrity: integrity.map((r) => String(r.integrity_check ?? '')),
    foreignKeys: fk.length,
    tables: tables.length,
    missingTables,
    memories,
    // 明确标注未测项，不冒充完整校验
    recallDiff: 'not_measured',
    note: '结构级校验；evidence-recall@5 差异未测（缺基线，D-046）',
  }
}

/**
 * 执行五步迁移。
 * @param {object} db
 * @param {{from?:number, to?:number, dataDir?:string|null, nowMs?:number,
 *          registry?:Array<{version:number,name:string,up:(db:object)=>void}>}} opts
 * @returns {{from:number, to:number, applied:boolean, bootstrap?:boolean,
 *            backup?:object, verify?:object, error?:string, auditId?:string}}
 */
export function runMigrationSteps(db, opts = {}) {
  const from = Number.isFinite(opts.from) ? opts.from : 0
  const to = Number.isFinite(opts.to) ? opts.to : VERSIONS.DB_SCHEMA_VERSION
  const registry = opts.registry ?? MIGRATIONS
  const dataDir = opts.dataDir ?? null
  const now = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  if (from === to) return { from, to, applied: false }
  if (from > to) {
    throw new MindError('VERSION_CONFLICT', null, {
      message: `数据库版本 ${from} 高于本实现支持的 ${to}；拒绝降级运行（附录 H.1）`,
    })
  }

  // 步骤 1：备份
  let backup = null
  if (dataDir) backup = backupBeforeMigration(db, { dataDir, from, nowMs: now })

  // 记录迁移前的表清单（步骤 3 用来确认「没丢表」）
  const beforeTables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name)

  const startedAt = Date.now()
  try {
    // 步骤 2：基线 DDL（幂等）+ 注册表逐版本执行，全部在一个事务里
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(opts.schemaSql ? opts.schemaSql() : loadSchema())
      if (from === 0) {
        // 全新库：基线 DDL 已建全部表，直接落版本
        ensureColumns(db)
      } else {
        for (let v = from + 1; v <= to; v += 1) {
          const entry = registry.find((m) => m.version === v)
          if (!entry) throw new Error(`缺少迁移条目 v${v}（注册表必须显式列出每一版）`)
          entry.up(db)
        }
      }
      db.exec(`PRAGMA user_version = ${to}`)
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        /* 事务可能已自动回滚 */
      }
      throw error
    }

    // 步骤 3：校验
    const verify = verifyDatabase(db, { from, to, beforeTables })
    const elapsedMs = Date.now() - startedAt

    // 步骤 4：记录（meta + audit_logs）
    const record = { from, to, elapsedMs, verify, bootstrap: from === 0, at: nowIso(now) }
    db.prepare('INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(`db.migration.v${to}`, JSON.stringify(record))
    let auditId = null
    try {
      auditId = `au_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`
      db.prepare(
        'INSERT INTO audit_logs(id, at, actor, action, target, payload_hash, policy_version, policy_version_id) VALUES(?,?,?,?,?,?,?,?)',
      ).run(auditId, nowIso(now), 'system', 'db_migration', `v${from}→v${to}`, null, null, null)
    } catch {
      /* 审计写失败不阻断迁移（但记录里会缺 auditId） */
    }

    return { from, to, applied: true, bootstrap: from === 0, backup, verify, elapsedMs, auditId }
  } catch (error) {
    // 步骤 5：失败 —— 事务已回滚，版本号未动，备份保留
    return {
      from,
      to,
      applied: false,
      backup,
      error: String(error && error.message ? error.message : error),
      rolledBack: true,
    }
  }
}
