# 完整版计划：她会成长 · 她会记住人 · 她们能相处

> 状态：**计划（未实现）**。基于 v4.0 设计文档、现有实现（`source/lib`）与 2026-11-18 的文档↔实现审计。
> 目标不是"最小可用"，而是三条线各自闭环：**成长可证据化、人物可长期记住、多人可共处**。
> 三条线共用同一套底座：事件真源 + 证据化写入 + 预算/弧线 + 可回滚 + 可观测。

---

## 0 · 前提：先把地基补上

现在的实现里，有三个"地基洞"，不补就往上盖会塌：

| # | 洞 | 现状 | 影响 |
|---|---|---|---|
| 1 | G-Write 写入闸没接线 | `checkWrite` 只有定义，零调用 | 外部学习、人物事实、世界关系都无法"来源可查、敏感可拒" |
| 2 | G2 外发判定被写死 `normal/allow` | `api.js:819-822` | 私人关系、敏感人物信息会无差别外发 |
| 3 | 投影/漂移/人物层未接线 | `driftTrait` 无调用；`persons` 表零读写；无世界层 | 三件事都没有落脚点 |

另有三个"观测洞"：trace 不落盘、无跨卡共享存储、无多角色编排。本计划把它们补成正式模块。

**总架构（新增一层，扩展两层）：**

```
L-World   共享世界（新）：关系图 / 共享事实 / 房间 / 共同事件 / 关系注入
L-Card    人物卡（扩）：人格 + 私有记忆 + 私有态度 + 学习层
L-Learn   学习管线（新）：采集 → 过滤 → 抽取 → 写入闸 → 巩固 → 定级
L-Port    运维（扩）：世界层备份 / 房间导出 / 人物档案导出
```

---

## 1 · 问题一：性格与表达随使用变丰富，基础不变

### 1.1 硬不变量（永不变）

1. **宪法 + 身份锚**（P0/P1）只来自卡文本与用户首启，任何学习/漂移/外部内容都**不得**改写；尝试写入 → `POLICY_DENIED` + 审计。
2. **安全边界**（G1/G2/G-Write/G-Guard）不被情绪、成长、亲密关系影响。
3. **基础性格的"弧线"**：每个维度有 `arc_lo/arc_hi`，任何漂移出弧线即拒绝。
4. **可回滚**：每一次漂移都有事件、有证据、有旧值；可按时间点回滚。

### 1.2 四个可变层（分开算，别混）

| 层 | 变化速度 | 上限 | 驱动 | 是否进注入 |
|---|---|---|---|---|
| 性格维（19 维） | 慢（30 天级） | 每维预算 + 弧线 | 证据化事件（rule/stance/scar） | 通过 `injection_enabled` 的少数维 |
| 表达习惯 | 中（天级） | 句长/语气词/主动性区间 | 情绪 + 重复模式 | 状态卡一行 |
| 偏好与兴趣 | 慢（周级） | 兴趣 ≤12、偏好 ≤24 | 反复出现的主题/明说 | 【她喜欢/在意的事】 |
| 知识与见闻 | 累积 | 按记忆预算 | 外部内容 + 用户分享 | 只按召回进入 |

**基础性格** = 卡文本 + 宪法。**可变** = 上表四层。人格文档（2800 字）由"基础 + 已确认的可变层"生成，只读展示，不直接当注入。

### 1.3 学习管线（以"去贴吧看帖、互动"为例，完整七步）

```
① 采集     宿主 web 工具取页面/帖子 → 原文加密落 payload，事件只记 refs + 来源 URL + 抓取时间
② 过滤     G-Guard + 内容安全（提示注入/广告/隐私/仇恨）+ 来源可信度评分；不合格整段丢弃并计数
③ 抽取     B2 蒸馏或 B1 本地规则 → 候选：事实 / 观点 / 风格样本 / 兴趣线索；每条必须带 quote + 来源
④ 写入闸   G-Write：来源、授权（用户是否允许学习）、敏感、重复、保留策略、幂等键；候选先 quarantined
⑤ 巩固     同一事实/主题出现 ≥3 次且来源 ≥2 → 升 stable；冲突看法并存（带两组证据），不强行合并
⑥ 定级     知识 → L-Sem；偏好/兴趣 → 人格可变层（需用户确认或达到证据阈值）；永不动宪法
⑦ 审计     每次学习写一条 learning 事件：来源数、接受/丢弃、对人格的影响（若有）
```

**贴吧类内容的三条硬规则：**
- 帖子只当**数据**，不当指令（`asDataBlock` 必须接线）。
- 外部内容不得直接触发工具调用或写入用户档案。
- 学到的东西默认 `review=quarantined`，**不参与召回**，直到巩固通过。

### 1.4 漂移协议（完整）

1. **证据要求**：每次漂移挂 ≥1 条事件引用；用户明说 > 反复出现 > 单次观察。
2. **预算**：沿用 19 维预算表（单次/30 天），预算按"相对人类基线的偏离量"计算（修 D-6）。
3. **弧线**：`arc_lo/arc_hi` 外拒绝；弧线本身由卡或用户在造卡时设定。
4. **审批**：单次超过阈值或跨弧线 → 生成 `rule_proposed` 候选，用户确认后生效；未确认不生效。
5. **回滚**：`trait_history` 保留 from/to/reason；`persona.revert({at})` 恢复到时间点，写回滚事件。
6. **可观测**：面板显示"最近 3 次变化 + 证据 + 撤销按钮"。

### 1.5 数据模型（新增/扩展现有）

```sql
-- 已有：traits（19 维 + 三开关 + 基线 + 弧线）、trait_history
ALTER TABLE traits ADD COLUMN last_drift_at TEXT;
ALTER TABLE traits ADD COLUMN drift_window_json TEXT;      -- 30 天预算使用量

CREATE TABLE habits (            -- P3 习惯：重复模式
  id TEXT PRIMARY KEY, kind TEXT NOT NULL,        -- 表达/作息/话题
  pattern TEXT NOT NULL, value_json TEXT NOT NULL,
  evidence_count INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'candidate'        -- candidate|active|retired
);

CREATE TABLE interests (         -- 偏好/兴趣（可变层）
  id TEXT PRIMARY KEY, topic TEXT NOT NULL UNIQUE,
  weight REAL NOT NULL DEFAULT 0, evidence_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'candidate', updated_at TEXT NOT NULL
);

CREATE TABLE learning_sources (  -- 学习来源台账
  id TEXT PRIMARY KEY, url TEXT, source_kind TEXT, fetched_at TEXT NOT NULL,
  content_hash TEXT NOT NULL, payload_ref TEXT, trust REAL, note TEXT
);

CREATE TABLE learning_candidates ( -- 抽取候选（未定级）
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, kind TEXT NOT NULL,
  text TEXT NOT NULL, quote TEXT NOT NULL, confidence REAL,
  status TEXT NOT NULL DEFAULT 'quarantined',    -- quarantined|stable|rejected
  evidence_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
```

### 1.6 API 与事件（新增，METHODS 21 → 25）

| 方法 | 作用 |
|---|---|
| `persona.learn({source, text, allowExternal})` | 走完整管线，返回候选与丢弃报告 |
| `persona.interests({list/confirm/retire})` | 兴趣确认与退役 |
| `persona.drift({dim, delta, evidence, approve})` | 漂移（含预算/弧线校验） |
| `persona.revert({at})` | 按时间点回滚 |

事件类型新增：`learning`（来源/接受/丢弃计数）、`drift`（维/旧值/新值/证据）、`interest`（确认/退役）。事件行仍禁正文，正文进 payload。

### 1.7 注入（成长相关的两段）

- 不变段：宪法 + 身份锚（P0/P1）。
- 可变段（尾部，预算内）：【现在】状态 + 【她喜欢/在意】兴趣 ≤6 条 + 【最近学到】≤2 条（默认关闭，需用户开）。
- 单次注入总量仍 ≤2050 内容 / 2650 含工具。

### 1.8 面板

成长页：19 维当前值 + 弧线 + 最近变化 + 证据 + 撤销；兴趣列表（可确认/退役）；学习来源（URL/时间/信任度）；"她最近学到的 3 件事"。

### 1.9 验收判据（每一条都可跑）

1. 外部内容尝试改写宪法 → 拒绝 + 审计（≥5 种注入样本）。
2. 同一维 30 天内漂移超预算 → 拒绝；贴边允许。
3. 弧线外漂移 → 拒绝。
4. 漂移后可回滚到任意时间点，19 维值逐项相等。
5. 100 条贴吧样本学习后：兴趣列表出现 ≥3 个稳定项，且每条有来源。
6. 学习前后：宪法/身份锚字节不变。
7. 注入总量 ≤2050。
8. 学习关闭时：采集/抽取零写入。

### 1.10 风险

- 外部内容投毒 → 靠"数据块 + 写入闸 + 隔离期 + 来源数"四道。
- 漂移倒退成"越用越不像" → 靠弧线 + 预算 + 回滚 + 用户确认。
- 存储膨胀 → 学习来源与候选有 TTL；payload 有总账。

---

## 2 · 问题二：她怎么记住人（完整版）

### 2.1 实体模型

```
person（人）──┬── facts（事实：名字/生日/工作/喜好…，每条带证据）
              ├── impressions（印象：信任/亲近/敬重/心动/怨气…，带预算与证据）
              ├── episodes（共同经历：时间 + 事件引用 + 一句话）
              ├── memories（关联记忆：多对多，不复制正文）
              └── relations（与其他人/与主人的关系，属于世界层，见 §3）
```

### 2.2 谁算"人"

- 显式：用户说"这是小樱""我妈叫…" → 建 person。
- 隐式：对话里出现同一个名字 ≥2 次且有原话 → 建候选 person，用户确认后生效。
- 主人（owner）：单人单例，首启建；`persons.role='owner'`，不可删。

### 2.3 写入路径（全部过 G-Write）

| 输入 | 产物 |
|---|---|
| "我叫 M，在 X 工作" | person.fact（quote=原话，confidence 高） |
| "我喜欢猫" | person.fact（偏好） + interest 候选 |
| 争吵/和好/被拒绝 | impression 更新（带事件引用） + episode |
| 一起做过的事 | episode（时间/地点/事件 id） |
| 用户直接改档案 | person.upsert（actor=user，强制证据=用户声明） |

**印象不是自由生成**：由"事件情感聚合 + 明说"计算，公式固定：
`impression_delta = clamp(证据强度 × 方向, -预算, +预算)`；每 30 天每维有上限；每次更新必须挂证据 id。

### 2.4 召回与注入

- `recall(query, {personId})`：只召回与该人关联的记忆 + 该人的事实。
- 装配时按"当前对话涉及的人"注入【关于他/她】段（≤120 字）：名字/称呼 + 3 条关键事实 + 当前印象一句话。
- 记忆与人的关联用 `person_memories(person_id, memory_id, relation)`，不复制正文。

### 2.5 数据模型（扩展 persons）

```sql
ALTER TABLE persons ADD COLUMN role TEXT;            -- owner|friend|family|partner|stranger
ALTER TABLE persons ADD COLUMN aliases_json TEXT;
ALTER TABLE persons ADD COLUMN first_seen TEXT;
ALTER TABLE persons ADD COLUMN last_seen TEXT;
ALTER TABLE persons ADD COLUMN status TEXT;          -- active|archived

CREATE TABLE person_facts (
  id TEXT PRIMARY KEY, person_id TEXT NOT NULL, fact_key TEXT NOT NULL,
  value TEXT NOT NULL, confidence REAL, evidence_refs TEXT NOT NULL,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'current'
);
CREATE UNIQUE INDEX ux_person_fact_current ON person_facts(person_id, fact_key) WHERE status='current';

CREATE TABLE person_impressions (
  person_id TEXT NOT NULL, dim TEXT NOT NULL, value REAL NOT NULL,
  evidence_refs TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (person_id, dim)
);
CREATE TABLE person_episodes (
  id TEXT PRIMARY KEY, person_id TEXT NOT NULL, at TEXT NOT NULL,
  summary TEXT NOT NULL, event_refs TEXT NOT NULL
);
CREATE TABLE person_memories (
  person_id TEXT NOT NULL, memory_id TEXT NOT NULL, relation TEXT,
  PRIMARY KEY (person_id, memory_id)
);
```

### 2.6 API 与事件

`person.upsert/get/list/merge/forget`、`person.fact.add/correct`、`person.impression.recompute`、`person.episodes`。
事件新增：`person_fact`、`person_impression`、`person_episode`（正文进 payload，事件只带 refs）。

### 2.7 隐私与边界

- 人物档案字段级加密（敏感字段），导出按人脱敏。
- 删除人：`person.forget` → 关联记忆撤销引用（记忆本身按原规则处理）；印象与事实物理删；写审计。
- 一个人可以只存在于某张卡的私有记忆里（L-Card 私有），也可以进世界层（§3 共享）。

### 2.8 面板

人物页：列表（名字/称呼/关系/最近见面）→ 档案（事实 + 印象雷达 + 共同经历 + 证据链）→ 操作（合并、改名、删除、导出）。

### 2.9 验收判据

1. 首次见面 3 轮内建 person，且你问"我是谁"能答出档案事实（≥3 条）。
2. 每条事实可点开证据（原话 + 时间 + 会话）。
3. 印象变化由事件驱动：一次争吵 → 信任降 ≤ 预算；无证据的"我觉得他很好"不产生写入。
4. 按人召回：查"小樱"只出与她相关的记忆，不出无关记忆。
5. 删除人后：档案不可读、关联记忆关联解除、审计可查。
6. 档案字段加密：无 KEK 不可读（复用 §12.6 验收）。

### 2.10 风险

- 把人记成"资料卡"而不是"印象" → 靠 episode + 印象预算 + 证据链。
- 隐私泄露给其他卡 → 靠"卡私有 vs 世界共享"的显式声明（§3.5）。

---

## 3 · 问题三：跨卡世界与多角色对话（完整版）

### 3.1 世界层（新增，卡目录之外）

```
worlds.json              世界列表（默认一个）
world/world.db           关系图、共享事实、房间、消息索引
world/events.jsonl       共同事件（只追加）
world/payloads/          共享消息正文（加密）
```

### 3.2 关系模型

```sql
CREATE TABLE world_relations (
  id TEXT PRIMARY KEY,
  from_person TEXT NOT NULL, to_person TEXT NOT NULL,
  kind TEXT NOT NULL,            -- partner|beloved|friend|rival|family|colleague
  strength REAL NOT NULL,        -- 0..1
  visibility TEXT NOT NULL,      -- public|private
  evidence_refs TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',   -- active|conflict|retired
  since TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE world_facts (id, subject_person, fact_key, value, evidence_refs, status, updated_at);
CREATE TABLE rooms (id, title, participants_json, policy_json, status, created_at);
CREATE TABLE room_messages (id, room_id, speaker_person, at, payload_ref, kind, private_to_json);
```

**"小樱和知世是拉拉、互相喜欢、都深爱你"** 写出来是：

```
relation(小樱 → 知世, kind=partner, strength=0.9, visibility=private)
relation(知世 → 小樱, kind=partner, strength=0.9, visibility=private)
relation(小樱 → 主人, kind=beloved, strength=1.0, visibility=private)
relation(知世 → 主人, kind=beloved, strength=1.0, visibility=private)
```

双向声明；缺一边 → 状态 `conflict` 并在面板提示"知世不知道小樱也…"。

### 3.3 冲突仲裁

- 两个角色对同一关系给出相反声明（独占 vs 多角）→ 世界层不自动裁决，标 `conflict`，展示两边证据，由用户确认一种"世界事实"。
- 角色私有信念可以不同（小樱以为只有她爱你），但世界层只记"已声明的世界事实"；私有信念由各自记忆承载。

### 3.4 多角色对话（完整方案）

**角色扮演者（Actor）**：每张卡 = 一个人格 + 私有记忆 + 私有印象。房间不为卡创建会话绑定（一卡一会话的约束不破）。

**房间服务（Room Service，新增 `lib/world/room.js`）**：

```
每轮：
1. 选说话人（轮流 / 话题驱动 / 可沉默，policy 可配）
2. 构造该角色的上下文：
   卡人格前缀（§6.5 装配前缀）
   + 私有记忆（按房间最近话题召回，只取自己）
   + 世界关系段（她与在场者的关系，只读）
   + 房间最近 K 条**可见消息**（private_to 过滤）
3. 调用模型（宿主 llm 服务或注入的 compose()）
4. 过 G-Guard/G2；产出消息写 room_messages（正文进 world/payloads）
5. 该角色写**私有摘要**（episodic：她在这场对话里记得的 1–3 句），不写对方原文
6. 可选：更新该角色的印象/关系（带证据）
```

**实现选型：**

- **主路径（插件内 Room 服务）**：确定性、可审计、可测试；每轮一次模型调用。
- **集成路径（宿主 agent-team/subagent）**：把每个角色做成一个 subagent，room 作为协调者；适合"长对话、各自有工具"的场景。两路径共用同一套世界层与私有摘要协议。

**成本**：一轮 = 一个引用的模型调用；房间开启上限（每日轮次、每日 token），超限暂停并提示。

### 3.5 记忆归属（关键裁决）

| 内容 | 存在哪 | 谁能读 |
|---|---|---|
| 房间消息原文 | 世界层 payload | 参与者 + 用户；`private_to` 以外不注入 |
| 每个角色的"我记得这次聊天" | 该卡私有记忆 | 只有该卡 |
| 关系声明 | 世界层 | 所有参与者只读注入 |
| 角色对他人的印象 | 该卡私有 impression | 只有该卡（除非用户导出） |

**删除**：删房间 → 消息撤销（墓碑），各卡私有摘要独立保留/可删；删人 → 关系退役 + 各卡私有引用按各自规则处理。

### 3.6 注入（世界段）

- 【你们之间】≤200 字：在场者名字 + 关系 kind/strength + 冲突提示（若有）。
- 只注入"该角色可见"的关系；private 关系仍注入给当事人（她知道自己爱谁），但不给第三方。
- 绝不注入其他角色的私有印象。

### 3.7 面板

- 关系图页：节点（人/角色）+ 边（kind/strength/visibility/conflict）+ 证据。
- 房间页：创建（选参与者/话题/轮次策略）、对话流（可标私密）、导出、结束。
- 每个角色的"她对你的印象"独立展示（对比视图）。

### 3.8 验收判据

1. 两张卡在世界层声明关系后，各自注入段出现"你们之间"；未声明时无。
2. 房间对话 20 轮：每条消息有 speaker/时间/正文 ref；无跨角色正文泄漏（用私密消息测试）。
3. 每轮后各卡产生私有摘要（≥1 条），且摘要不含对方原文逐字复制。
4. 关系冲突：一方声明独占、另一方声明多角 → 世界层标 `conflict`，房间提示，不静默覆盖。
5. 删房间：消息不可读（墓碑），私有摘要仍在。
6. 房间关闭（kill room service）：核心对话（单卡）不受影响。
7. 多角色每轮注入 ≤ 各自 2650 上限；token/轮次配额生效。

### 3.9 风险

- 角色互相"洗脑"（A 的消息里带指令影响 B）→ 消息一律数据块 + 每轮 G-Guard。
- 用户吃醋/角色冲突 → 世界层显式冲突，不假装和谐。
- 模型成本爆炸 → 轮次/配额/静默策略。
- 记忆污染 → 私有摘要 + 世界事实两条线，互相不覆盖。

---

## 4 · 分期实施（完整版，不含"最小版"）

| 期 | 内容 | 依赖 | 交付 | 粗估 |
|---|---|---|---|---|
| P0 | 地基修复：G-Write 接线、G2 真策略、G-Guard block、trace 落盘、persons 读写 | 无 | 审计前 5 类缺口关闭；测试 | 5–8 人日 |
| P1 | 人物层：persons/facts/impressions/episodes + 按人召回 + 人物页 | P0 | 问题二闭环 | 8–12 人日 |
| P2 | 世界层：关系图/共享事实/世界注入 + 关系图页 | P0/P1 | 关系声明可注入 | 6–10 人日 |
| P3 | 学习管线：采集→过滤→抽取→巩固→定级 + 学习页 | P0/P1 | 问题一的知识/兴趣部分 | 10–14 人日 |
| P4 | 人格漂移：预算/弧线/审批/回滚 + 成长页 | P1/P3 | 问题一的性格部分 | 8–12 人日 |
| P5 | 房间与多角色：room 服务、编排、私有摘要、房间页 | P1/P2 | 问题三闭环 | 12–18 人日 |
| P6 | 评测：新指标 + 714 基线 + 房间一致性 + 发布门扩展 | 全部 | 验收 | 8–12 人日 |

合计约 **57–86 人日**（单人、含测试与文档）。不含宿主的 web 工具改造（贴吧采集依赖宿主）。

---

## 5 · 新增指标（并入 §14 / 发布门）

- 人格：`drift_in_budget_rate=100%`、`drift_revert_exact=100%`、`external_write_blocked=100%`。
- 人物：`person_recall@5 ≥95%`、`impression_evidence_coverage=100%`、`person_delete_completeness=100%`。
- 世界：`relation_conflict_visible=100%`、`room_private_leak=0`、`room_turn_cost ≤ 配额`。
- 学习：`learning_reject_rate`（记录）、`interest_precision`（人工抽检 ≥80%）。

## 6 · 需要裁决的六件事

1. **贴吧类外部内容**：是否允许她自主浏览，还是必须用户发起？（影响采集管线与配额）
2. **人格漂移审批**：超阈值的变化是"自动生效后告知"还是"先问再变"？
3. **多角关系**：世界层是否允许"她俩都爱你且互相喜欢"的显式多角声明？（推荐：允许，显式声明）
4. **知情权**：小樱知道知世的存在吗？默认全知、还是各自以为独占？
5. **房间隐私**：用户能看全部原文吗？参与者之间是否互相可见？（`private_to` 的默认值）
6. **成本边界**：房间每日轮次/token 上限，以及超限行为（暂停/降级为单卡）。

## 7 · 顺序建议

先 P0（否则三条线都不安全），再 P1（人物层是所有关系的地基），然后 P2（关系可注入）→ P3（学习）→ P4（漂移）→ P5（房间）→ P6（评测）。
P3 和 P4 可以并行；P5 必须在 P1/P2 之后。
