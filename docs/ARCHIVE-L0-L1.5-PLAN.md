# L0 归档与 L1.5 片段：改造清单

更新时间：2026-12-09  
状态：设计已定，待实现。  
前提：系统未上线，不做旧版本兼容、不做旧加密迁移。

## 0. 已定决策

- L0 不再做字段级加密。
- 隐私交给整盘/卷加密、文件权限、访问控制。
- 使用 SQLite，但归档、记忆、梗库分库，不合并成一个大库。
- L0 按月分库；默认月库，不按天分。
- 使用 ULID 作为事件 ID，门牌为 `arc:<ulid>`。
- 片段索引 L1.5 放在 catalog，不放进月库，避免跨月片段被切断。
- 不做旧 `archive/index.db`、旧 `enc:v1` 归档兼容。
- 跨库不使用 `ATTACH` 事务，不做跨库原子写；用 ID + catalog 关联。

## 1. 目标结构

```
~/.dsh-mind/
  mind.db                        宿主全局（保持）
  cards/<id>/data/mind.db        每张卡（保持）
  memes.db                       梗库（保持）
  archive/
    catalog.db                   月库清单、片段、墓碑、提取记录
    2026-12.db                   当月 L0 + FTS
    2027-01.db
```

### 为什么月库

- 2 年只有 24 个库，数量可控
- 当前只写当月，库不会无限增长
- 备份/删除/保留按月
- 单月损坏不影响全部
- 查最近对话只开 1–3 个库

### 分片月份口径

- 事件 `at` 存 UTC ISO8601。
- 月库按 **UTC 月份** 分片，避免时区边界导致 ULID 推导不一致。
- 界面仍显示本地时间。

## 2. SQLite 统一层

新增 `lib/db/sqlite.js`：

- `openSqlite({ path, readonly, migrations })`
- 统一 PRAGMA：
  ```
  journal_mode=WAL
  synchronous=NORMAL
  busy_timeout=5000
  foreign_keys=ON
  ```
- 统一 `schema_meta(version, applied_at)`
- 统一 `withTx`
- 统一 `backupTo`（`VACUUM INTO` 或关闭写后复制）
- 只读连接不创建目录、不跑写迁移

现有 `mind.db`、`cards/*/mind.db`、`memes.db` 逐步接入同一 helper，但**不合并文件**。

## 3. L0 月库 schema

每个 `YYYY-MM.db`：

```sql
CREATE TABLE events (
  id TEXT PRIMARY KEY,          -- ULID，arc:<id>
  at TEXT NOT NULL,             -- UTC ISO8601
  local_date TEXT,              -- 展示用
  role TEXT NOT NULL,           -- user|assistant|tool|system
  kind TEXT NOT NULL,           -- message|tool|attachment|edit|delete
  session_id TEXT,
  turn_id TEXT,
  channel TEXT,
  text TEXT NOT NULL,
  hash TEXT,
  meta_json TEXT
);

CREATE INDEX idx_events_session ON events(session_id, at);
CREATE INDEX idx_events_at ON events(at);

CREATE VIRTUAL TABLE events_fts USING fts5(
  text,
  content='events',
  content_rowid='rowid'
);

CREATE TABLE schema_meta (
  version INTEGER NOT NULL,
  applied_at TEXT NOT NULL
);
```

说明：

- `events` 保留隐式 `rowid`，供 FTS external content 使用。
- `id` 是业务门牌，不用自增。
- `kind` 为后续工具/附件/编辑事件留位。
- 附件不存正文，`meta_json` 存 hash/路径引用。

## 4. catalog.db schema

```sql
CREATE TABLE shards (
  period TEXT PRIMARY KEY,       -- 2026-12
  path TEXT NOT NULL,
  first_at TEXT,
  last_at TEXT,
  count INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'active', -- active|deleted
  schema_version INTEGER
);

CREATE TABLE segments (
  id TEXT PRIMARY KEY,           -- seg:<ulid>
  start_id TEXT NOT NULL,        -- arc:<ulid>
  end_id TEXT NOT NULL,
  session_id TEXT,
  day TEXT,
  topic TEXT,
  people_json TEXT,
  kind TEXT,                     -- chat|conflict|promise|study|event
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE tombstones (
  target TEXT NOT NULL,          -- arc:<ulid> / seg:<id> / shard:2026-12
  at TEXT NOT NULL,
  reason TEXT
);

CREATE TABLE extractions (
  id TEXT PRIMARY KEY,
  stage TEXT NOT NULL,           -- segment|episode|fact|journal
  from_ref TEXT,
  to_ref TEXT,
  model TEXT,
  prompt_version TEXT,
  status TEXT NOT NULL,
  at TEXT NOT NULL,
  meta_json TEXT
);
```

## 5. 门牌与定位

```
arc:<ulid>
seg:<ulid>
shard:2026-12
```

解析：

1. ULID 时间 → UTC 月份
2. 打开 `YYYY-MM.db`
3. 主键命中

不扫全文件，不解析整天，不需要字节偏移。

## 6. L1.5 片段索引

目的：从“一天/一次会话”缩小到“一段话题”。

初始切分规则（不依赖模型）：

- 同一会话
- 时间间隔超过阈值（如 20 分钟）切段
- 明确话题切换词/空行（可选）
- 段上限（如 200 条/2 小时）

字段：

```
id
start_id / end_id
session_id
day
topic（可空，不写总结）
people_json
kind
status
created_at
```

API：

```
segmentsList({ sessionId, day, person, kind })
segmentGet(id)
segmentBuild({ sessionId | day })
```

UI：

```
记忆册 → 片段
按会话/天/人查看
点片段 → 开头/结尾原话
```

## 7. 八项待补

### 7.1 摄入完整性

现状：L0 主要只有用户/助手文本。

要补：

- 工具调用（只存摘要 + 参数 hash + 结果引用）
- 附件/图片（文件外置，按 hash 引用）
- 多人群聊/频道消息
- 编辑/删除事件
- 系统事件

验收：

- 一条工具事件、一条附件事件能写入并读回
- 附件正文不进入 `events.text`
- 编辑/删除有独立 `kind`

### 7.2 精确 provenance 与删除传播

要补：

- 记忆 `source_ref` 使用 `arc:<ulid>`
- 片段/事件引用链
- 删除事件 → 片段标失效 → 记忆标“无证据”

验收：

- 删一条原话，相关片段/记忆能显示失效
- 不允许静默留下“有记忆、无证据”

### 7.3 提取管线版本化

要补：

- `extractions` 记录阶段/模型/prompt 版本/时间/状态
- 重跑不覆盖旧记录
- 可对比两次提取

验收：

- 同一段 L0 重跑两次，产生两条 extraction
- 旧结果仍可查

### 7.4 检索层

要补：

- FTS5 全文
- 按时间/会话/人物过滤
- 结果按时间/相关度合并
- 以后可加向量，不阻塞现在

验收：

- 关键词检索只开相关月份
- 结果能回到 `arc:<ulid>`

### 7.5 删除与保留

要补：

- 按月删除整个 shard
- 单事件/片段墓碑
- 保留天数策略
- 备份同步

验收：

- 删一个月库后 catalog 标记 deleted
- 门牌查询返回“已删除”，不是 404 空白

### 7.6 健康检查

要补：

- shard 文件是否存在
- catalog count 与 events count 是否一致
- FTS 是否落后
- 孤儿 segments/tombstones
- 索引重建

验收：

- 删除一个 shard 文件，健康检查能报出
- 重建 FTS 后数量一致

### 7.7 隐私边界

要补：

- 整盘加密说明
- 目录 0700、文件 0600
- 导出脱敏
- 多人人物卡隔离
- 删除权

验收：

- 默认路径权限正确
- 导出不包含附件正文/凭证
- 删除后索引/片段/记忆可追踪失效

### 7.8 未来语料治理

要补：

- 导出 NDJSON 命令
- 时间/人物/会话筛选
- 去重、脱敏、质量过滤
- 训练/评估切分
- 明确同意与用途边界

验收：

- 能导出指定月份/会话的干净 JSONL
- 不把私聊直接当公开语料
- 不直接无脑微调

## 8. 实施顺序

### P0 基础设施

- [ ] `lib/db/sqlite.js` 统一打开/PRAGMA/迁移
- [ ] `archive-month.js`：月份解析、月库打开、建表
- [ ] `catalog.js`：shards/segments/tombstones/extractions

### P1 L0 月库

- [ ] 事件写入：ULID、明文、FTS
- [ ] 事件读取：`arc:<ulid>`
- [ ] 按会话/时间/关键词查询
- [ ] 月库切换与只读历史月
- [ ] 删除旧 `archive/index.db` / `enc:v1` 兼容

### P2 L1.5 片段

- [ ] 确定性切段
- [ ] segments 写入 catalog
- [ ] 片段查询 API
- [ ] 记忆册片段 UI

### P3 精确 provenance

- [ ] 记忆 `source_ref` 改为 `arc:<ulid>`
- [ ] 删除传播
- [ ] 门牌精确回取

### P4 八项补强

- [ ] 摄入完整性
- [ ] 提取版本化
- [ ] 检索层
- [ ] 删除/保留
- [ ] 健康检查
- [ ] 隐私
- [ ] 语料导出

## 9. 当前未提交原型

工作区有未提交的 L0 明文 + 偏移索引原型：

```
M lib/self/archive.js
M test/accept/archive.mjs
?? lib/self/archive-index.js
```

这套原型是“每日 NDJSON + 偏移索引”，已被本方案的“按月 SQLite”取代。  
实现时直接删除/替换，不要提交这版原型，避免两套 L0 并存。

## 10. 不做

- 不做旧加密归档迁移
- 不做单库 + 偏移索引双写
- 不把附件正文/工具大输出塞进 events
- 不做跨库事务
- 不把 mind.db、memes.db、archive 合并
- 不做无同意的直接微调
- 不引入运行时依赖

## 11. 待确认

- 月库路径是否用 `archive/YYYY-MM.db`
- catalog 是否叫 `archive/catalog.db`
- 片段切分阈值（20 分钟/200 条）
- 是否保留旧 `archive/` 历史数据用于开发测试

确认后从 P0 开始实现。
