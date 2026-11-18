# 完整版计划 v3：她会成长 · 她会记住人 · 她们能相处

> 状态：**计划（未实现）**。v3 在 v2 基础上补入用户 2026-11-18 的四个补充裁决（阈值 100、关系造卡时填、房间与聊天同源模型、入房语义）。
> 依据：v4.0 设计文档、`source/lib` 现有实现、2026-11-18 文档↔实现审计。
> 底座：事件真源 + 证据化写入 + 预算/弧线 + 可回滚 + 可观测。

## 0 · 六条裁决（本版的设计输入）

| # | 裁决 | 对设计的影响 |
|---|---|---|
| 1 | 贴吧只是例子；**不实现具体渠道**，但"能提升"的能力要有 | 做**通用学习入口**（文本进 → 候选出），来源可插拔；不内置爬虫 |
| 2 | 变化不需要告知，**变了就是变了** | 漂移**自动生效**，无审批弹窗；只留审计与回滚 |
| 2b | 关系 kind 变更阈值：**100 次**，可在参数页改 | `relation.kindFlipThreshold`（默认 100，参数页可调） |
| 3 | 关系**分别配置在每个人身上**，且**造卡时填** | 关系存每张卡的 sidecar（`cards/<id>/relations.json`）；卡片表单里有"关系"编辑器；对象按 person/card 匹配 |
| 4 | 创建后互相知道；**初始印象预设**，随时间变化但不脱离原始设定 | 关系带**基线 + 上下界 + 缓慢回归**；"爱变恨"概率极低且有硬边界 |
| 5 | 公开说话你能看到；**悄悄话用星号屏蔽**，你看不到，她俩知道 | 消息分 `public` / `private_between`；用户接口不返回私密正文；**仅接口/界面遮蔽**（不做角色密钥） |
| 6 | **默认无上限**，可手动配置 | 轮次/额度默认关闭，配置后生效 |
| 7 | 房间模型与聊天同源 | 房间每轮用宿主 llm 服务（与会话同一模型选择）；插件注入的 `compose()` 作为后备 |
| 8 | 入房不改变她原本的"她" | 人格与私有记忆原样带入；**会话原文不自动带入**；可选"入房摘要"把近期会话摘要成私有记忆 |

## 1 · 前提：先补地基

| # | 洞 | 现状 | 影响 |
|---|---|---|---|
| 1 | G-Write 没接线 | `checkWrite` 零调用 | 学习、人物事实、关系都缺来源校验 |
| 2 | G2 被写死 `normal/allow` | `api.js:819-822` | 私密关系会无差别外发 |
| 3 | 投影/漂移/人物层未接线 | `driftTrait` 无调用；`persons` 零读写 | 三件事都没有落脚点 |
| 4 | trace 不落盘 | 仅内存 | 成长与关系变化不可复盘 |

架构（新增 L-World / L-Learn，扩展 L-Card）：

```
L-World   共享世界：房间 / 消息（公开与私密） / 关系（按角色各自配置） / 世界事件
L-Learn   学习入口：任意文本源 → 过滤 → 抽取 → 写入闸 → 巩固 → 定级
L-Card    人物卡：人格 + 私有记忆 + 私有印象 + 关系视角
```

---

## 2 · 问题一：性格与表达随使用变丰富，基础不变

### 2.1 硬不变量

1. 宪法 + 身份锚（P0/P1）只来自卡与首启；任何学习/漂移不得改写。
2. 安全边界不受情绪、成长、亲密关系影响。
3. 每维有**弧线** `arc_lo/arc_hi`；越界即拒绝。
4. 每次漂移有事件、有旧值、可回滚。

### 2.2 四个可变层

| 层 | 速度 | 上限 | 驱动 |
|---|---|---|---|
| 性格维（19 维） | 慢（30 天级） | 预算 + 弧线 | 证据化事件 |
| 表达习惯 | 中（天级） | 句长/语气词/主动性区间 | 情绪 + 重复模式 |
| 偏好兴趣 | 慢（周级） | 兴趣 ≤12、偏好 ≤24 | 反复主题 / 明说 |
| 知识见闻 | 累积 | 记忆预算 | 学习入口 + 用户分享 |

### 2.3 学习入口（不绑定贴吧）

**只做能力，不做渠道。** 任何文本都能进来：

```
ingest({ text, source: {kind, url?, title?, at?}, allowExternal })
  → ① 过滤（G-Guard + 内容安全 + 来源可信度）
  → ② 抽取（B2 蒸馏 / B1 本地规则）：候选事实、观点、风格样本、兴趣线索
  → ③ G-Write：来源、授权、敏感、重复、保留、幂等键
  → ④ 隔离：候选默认 quarantined，不参与召回
  → ⑤ 巩固：同主题 ≥3 次且来源 ≥2 → stable
  → ⑥ 定级：事实 → L-Sem；偏好/兴趣 → 可变层；永不动宪法
  → ⑦ 审计：learning 事件（来源数、接受/丢弃、对人格的影响）
```

- "能提升"的判据：喂 100 条同主题文本后，**兴趣列表出现 ≥3 个稳定项**，每条可追溯到来源；问相关问题时召回率上升。
- 渠道（贴吧、网页、聊天记录、文件）由宿主或用户提供文本；插件不内置网络行为。

### 2.4 漂移协议（按裁决 2：自动生效，不通知）

1. 证据：每次漂移挂 ≥1 条事件引用。
2. 预算：19 维预算表（单次/30 天），按相对人类基线的偏离量计算。
3. 弧线：越界拒绝。
4. **自动生效**：不弹确认、不要求用户批准；写 `drift` 事件与 `trait_history`。
5. **静默但可查**：面板有"最近变化"列表与撤销按钮；没有提醒、没有打断。
6. 回滚：`persona.revert({at})` 恢复到时间点，写回滚事件。

### 2.5 数据模型

```sql
ALTER TABLE traits ADD COLUMN last_drift_at TEXT;
ALTER TABLE traits ADD COLUMN drift_window_json TEXT;     -- 30 天预算使用

CREATE TABLE habits (id, kind, pattern, value_json, evidence_count, first_seen, last_seen, status);
CREATE TABLE interests (id, topic UNIQUE, weight, evidence_json, status, updated_at);
CREATE TABLE learning_sources (id, url, source_kind, fetched_at, content_hash, payload_ref, trust, note);
CREATE TABLE learning_candidates (id, source_id, kind, text, quote, confidence, status, evidence_count, created_at);
```

### 2.6 API 与事件

`persona.ingest`、`persona.interests`、`persona.drift`、`persona.revert`、`traits.history`。
事件新增：`learning`、`drift`、`interest`。

### 2.7 注入

不变段：宪法 + 身份锚。可变段：【现在】+【她喜欢/在意】≤6 +【最近学到】≤2（默认关）。总量 ≤2050/2650。

### 2.8 面板

成长页：19 维当前值 + 弧线 + 最近变化 + 证据 + 撤销；兴趣列表；学习来源；"最近学到的 3 件事"。

### 2.9 验收

1. 外部内容改写宪法 → 拒绝 + 审计（≥5 种注入样本）。
2. 30 天预算越界 → 拒绝；弧线外 → 拒绝。
3. 漂移自动生效，**无确认弹窗**，事件与历史可查。
4. 回滚到任意时间点后 19 维逐项相等。
5. 100 条文本 → ≥3 个稳定兴趣，全部可溯源。
6. 学习前后宪法/身份锚字节不变。
7. 注入 ≤2050。

---

## 3 · 问题二：她怎么记住人（完整版）

### 3.1 实体

```
person ─┬─ facts（事实，带证据）
        ├─ impressions（印象：信任/亲近/敬重/心动/怨气…，带预算）
        ├─ episodes（共同经历）
        ├─ memories（多对多关联，不复制正文）
        └─ relations（她对这个人的关系视角；属于世界层，按角色存）
```

### 3.2 谁算人

显式（"这是小樱"）→ 建 person；隐式（同名 ≥2 次且有原话）→ 候选，用户确认；主人单例，`role='owner'`，不可删。

### 3.3 写入（全部过 G-Write）

| 输入 | 产物 |
|---|---|
| "我叫 M，在 X 工作" | fact（quote=原话） |
| "我喜欢猫" | fact + interest 候选 |
| 争吵/和好/被拒 | impression 更新 + episode |
| 一起做的事 | episode（时间/事件 id） |
| 用户改档案 | person.upsert（actor=user，证据=用户声明） |

印象公式固定：`delta = clamp(证据强度 × 方向, -预算, +预算)`；每次必须挂证据。

### 3.4 召回与注入

`recall(query, {personId})` 只召回该人相关；装配按在场的人注入【关于他/她】≤120 字（称呼 + 3 条事实 + 一句印象）。

### 3.5 数据模型

```sql
ALTER TABLE persons ADD COLUMN role TEXT;          -- owner|friend|family|partner|stranger
ALTER TABLE persons ADD COLUMN aliases_json TEXT;
ALTER TABLE persons ADD COLUMN first_seen TEXT;
ALTER TABLE persons ADD COLUMN last_seen TEXT;
ALTER TABLE persons ADD COLUMN status TEXT;

CREATE TABLE person_facts (id, person_id, fact_key, value, confidence, evidence_refs, first_seen, last_seen, status);
CREATE UNIQUE INDEX ux_person_fact_current ON person_facts(person_id, fact_key) WHERE status='current';
CREATE TABLE person_impressions (person_id, dim, value, evidence_refs, updated_at, PRIMARY KEY(person_id, dim));
CREATE TABLE person_episodes (id, person_id, at, summary, event_refs);
CREATE TABLE person_memories (person_id, memory_id, relation, PRIMARY KEY(person_id, memory_id));
```

### 3.6 隐私

档案字段级加密；导出按人脱敏；删除人 → 关联解除 + 印象/事实物理删 + 审计。

### 3.7 面板

人物页：列表（名字/称呼/关系/最近见面）→ 档案（事实 + 印象 + 共同经历 + 证据链）→ 合并/改名/删除/导出。

### 3.8 验收

1. 首次见面 3 轮内建 person，问"我是谁"能答 ≥3 条事实。
2. 每条事实可点开证据（原话 + 时间 + 会话）。
3. 一次争吵 → 信任降 ≤ 预算；无证据的印象不写入。
4. 按人召回只出相关记忆。
5. 删除后档案不可读、关联解除、审计可查。
6. 无 KEK 档案不可读。

---

## 4 · 问题三：跨卡世界与多角色对话（完整版）

### 4.1 按裁决 3：关系是"每个人自己的视角"

不做全球唯一关系图。每个角色各存一份"她对在场者的关系"：

```sql
CREATE TABLE card_relations (       -- 每张卡（角色）自己的关系视角
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL,             -- 视角持有者
  subject_person TEXT NOT NULL,      -- 对象（人或其他角色）
  kind TEXT NOT NULL,                -- partner|beloved|friend|rival|family|colleague
  strength REAL NOT NULL,            -- 0..1
  baseline_kind TEXT NOT NULL,       -- 预设（裁决 4）
  baseline_strength REAL NOT NULL,
  floor_kind TEXT, ceiling_strength REAL,
  volatility REAL NOT NULL DEFAULT 0.05,   -- 变化幅度
  evidence_refs TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

例：小樱的卡里配置 `知世 partner 0.9`、`主人 beloved 1.0`；知世的卡里各自再配一份。
两边可以不同——她俩各自的认知本来就是各自的事。

### 4.2 按裁决 4：基线 + 上下界 + 缓慢回归

- 初始印象 = `baseline_kind / baseline_strength`（造卡/建关系时设）。
- 每次关系事件更新 `strength`，但受：
  - **上下界**：`floor_kind` / `ceiling_strength`（例如 partner 不会掉到 rival 以下，除非用户改设定）。
  - **缓慢回归**：每 30 天向基线回拉一定比例，避免单次事件永久改观。
  - **波动率**：单次变化 ≤ `volatility`；`kind` 变更需要**多次一致证据 + 概率阈值**（"爱变恨"概率极低；实现为"需要 N 次强负向且用户不反对"）。
- 用户可以在人物页手动设定/覆盖（覆盖写审计）。

### 4.2.1 kind 变更阈值（裁决 2b）

- 默认：同一对关系累计 **100 次同向强证据**（单次强度 ≥0.8）才允许 `kind` 变更；未达阈值只动 `strength`。
- 可配：参数页新增 `relation.kindFlipThreshold`（默认 100，范围 10–1000）。
- 变更写 `relation_change` 事件（旧 kind、新 kind、证据计数、自动）；可回滚。
- 上下界优先于阈值：即使 100 次，也不允许突破 `floor_kind`。

### 4.2.2 关系配置模型（裁决 3：造卡时填）

关系存在卡侧，不进世界唯一真值：

```
cards/<id>/relations.json
{
  "version": 1,
  "relations": [
    {
      "subject_kind": "owner | person | card | unlinked",
      "subject_ref": "person_id | card_id | 名字占位",
      "kind": "beloved",
      "strength": 1.0,
      "baseline_kind": "beloved",
      "baseline_strength": 1.0,
      "floor_kind": "beloved",
      "ceiling_strength": 1.0,
      "volatility": 0.05,
      "visibility": "private | public"
    }
  ]
}
```

**对象如何匹配（解决"怎么和人对上"）**

1. **主人**：固定 `subject_kind=owner`，指向唯一 owner person，不需要选。
2. **已认识的人**：下拉从 `persons` 选（显示名字 + 称呼）。
3. **尚未存在的人**：输入名字，建卡时创建 person（`role=friend`，`status=auto_created`），并立即绑定。
4. **另一张人物卡（角色）**：`subject_kind=card`。如果对方卡还没建，存**名字占位** `status=pending_link`；
   对方卡建好后，按名字自动绑定（同名唯一时），并在两卡面板提示"已链接"。
5. **重名**：不自动合并，面板要求选一个已有 person。

**表单怎么长**：人物卡表单加"关系"区——每行：对象（下拉：主人 / 已认识的人 / 新建名字 / 其他卡名字）、类型、强度、下界、单次波动、可见性；行可增删。

### 4.3 房间与消息（按裁决 5）

```sql
CREATE TABLE rooms (id, title, participants_json, policy_json, status, created_at);
CREATE TABLE room_messages (
  id TEXT PRIMARY KEY, room_id TEXT NOT NULL,
  speaker_card TEXT NOT NULL,       -- 谁说的
  at TEXT NOT NULL,
  visibility TEXT NOT NULL,         -- public | private_between
  private_to_json TEXT,             -- 私密时：可见的角色 id 列表
  payload_ref TEXT NOT NULL,        -- 正文在世界层 payload（加密）
  mask TEXT                         -- 给用户的遮蔽文本（如 "***（悄悄话，12 字）"）
);
```

- `public`：参与者与用户都能看到正文。
- `private_between`：**用户接口只返回 `mask`**，不返回正文；参与角色可读正文。
- 诚实边界：数据仍在本机存储里；"看不见"是接口与界面层面，不是对机器主人的密码学隐藏。若要更强，需要"角色密钥"方案（见 §7）。

### 4.4 对话编排（Room 服务，`lib/world/room.js`）

```
每轮：
1. 选说话人（轮流 / 话题驱动 / 可沉默，policy 可配）
2. 上下文 = 该卡人格前缀 + 私有记忆（按话题召回）
          + 她自己的关系视角（对在场者）
          + 房间最近 K 条**她可见**的消息（private_to 过滤；她自己的私密消息可见）
3. 调模型（宿主 llm 或注入的 compose）
4. 过 G-Guard / G2；写入 room_messages（正文进 world/payloads）
5. 该角色写私有摘要（1–3 句，episodic），不复制对方原文
6. 可选：更新她自己的关系视角（受 §4.2 约束）与印象
```

**两种运行方式**：插件内 Room 服务（主路径，确定性、可测）；宿主 agent-team/subagent（集成路径，复用宿主能力）。共用同一套世界层与私有摘要协议。

**配额（裁决 6）**：默认无上限；配置项 `room.dailyTurns`、`room.dailyTokens`、`room.maxTurns`，超限暂停并提示。

### 4.4.1 模型来源（裁决 7：与聊天同源）

- **主路径**：插件通过宿主的 llm 服务发起生成，使用**当前会话的模型选择**（provider/model/effort）。
  这样角色说话的模型与用户平时聊天一致，不需要另配密钥。
- **后备**：宿主不暴露 llm 服务时，用注入的 `compose()`（与在场层同一模式）。
- 判据：房间内生成使用与会话相同的 provider/model；日志记录每次调用的 provider/model/耗时。

### 4.4.2 入房语义（裁决 8）

**她原本的上下文哪些保留？**

| 层 | 入房时 | 说明 |
|---|---|---|
| 人格（卡文本 + 宪法 + 身份锚） | **原样保留** | 这是"她" |
| 私有记忆（L-Sem / 事件流） | **原样保留** | 她记得的事不变 |
| 私有印象与关系视角 | **原样保留** | 她对你的印象、对知世的印象不变 |
| 之前的 DSH 会话原文 | **不自动带入** | 会话日志属于那个会话，不属于卡 |
| 房间里的新对话 | 新开 | 这是她新的一段经历 |

**想让她"记得之前那几次聊天"怎么办**：入房时做一次**入房摘要**——
如果宿主能提供该卡最近会话的历史，就摘要成 1–3 条私有 episodic（"上次和你聊到…"）写进她的卡记忆；
拿不到历史就只用她已有的记忆。摘要写不写、写几条，入房时可勾选。

### 4.4.3 并发写约束（重要）

同一个卡的数据目录当前**同一时间只允许一个写者**（`lib/sys/lock.js` 的写权语义）。
所以房间加入一个正在自己会话里活跃的卡时：

1. 房间对卡数据只开**只读**（读人格、记忆、印象）；
2. 房间产生的"私有摘要 / 关系更新"先写进**待提交队列**（世界层）；
3. 等那张卡的会话释放写权（结束或空闲）后，再由下次启动 / 空闲时提交进她的记忆；
4. 提交是幂等的（带 room/message id），不会重复写。

这避免两处同时写同一个 mind.db（Windows 上会直接 EBUSY，也可能写坏锁语义）。

### 4.5 记忆归属

| 内容 | 位置 | 可见性 |
|---|---|---|
| 消息正文 | 世界层 payload | public / private_between |
| "我记得这次聊天" | 各卡私有记忆 | 只有该卡 |
| 关系视角 | 各卡的 card_relations | 只有该卡（注入自己） |
| 私人印象 | 各卡私有 | 只有该卡 |

### 4.6 隐私与知情（按裁决 4/5）

- 创建后互相知道存在（角色卡配置里声明在场者）。
- 初始印象预设；变化受基线约束。
- 悄悄话：用户看 `***`；角色知道内容。
- 删除房间：消息撤销、正文删、私密遗留按各自规则；私有摘要独立保留/可删。

### 4.7 注入

【你们之间】≤200 字：在场者称呼 + 她自己的关系（kind/strength）+ 基线提示；不含对方的私有印象。

### 4.8 面板

- 关系页：按角色查看她自己的关系视角（可编辑基线/上下界）。
- 房间页：创建（参与者/话题/轮次策略）、对话流（公开可见，私密显示 `***（悄悄话，N 字）`）、导出、结束。
- 对比视图：同一对象在两张卡里的印象并排。

### 4.9 验收

1. 两卡配置关系后，各自注入出现"你们之间"；未配置则无。
2. 20 轮对话：每条消息有 speaker/时间/正文 ref；无跨角色正文泄漏（私密测试）。
3. 私密消息：用户接口只返回 mask；参与角色能召回其内容。
4. 关系变化受上下界：1000 次强负向事件后 `kind` 不越界；strength 不低于 floor。
5. 基线回归：30 天后 strength 向 baseline 回拉。
6. 删房间：消息不可读，私有摘要仍在。
7. 房间服务停掉：单卡对话不受影响。
8. 配额配置后生效；默认无上限。

---

## 5 · 分期

| 期 | 内容 | 依赖 | 粗估 |
|---|---|---|---|
| P0 | 地基：G-Write 接线、G2 真策略、G-Guard block、trace 落盘、persons 读写 | — | 5–8 人日 |
| P1 | 人物层：facts/impressions/episodes + 按人召回 + 人物页 | P0 | 8–12 |
| P2 | 关系视角：card_relations + 基线/上下界/回归 + 关系页 | P1 | 6–10 |
| P3 | 学习入口：ingest 管线 + 兴趣/习惯 + 学习页 | P0/P1 | 8–12 |
| P4 | 人格漂移：自动生效 + 预算/弧线 + 回滚 + 成长页 | P1/P3 | 8–12 |
| P5 | 房间：Room 服务 + 宿主 llm 同源 + 公开/私密 + 私有摘要 + 入房摘要 + 房间页 | P1/P2 | 14–20 |
| P6 | 评测：新指标 + 714 基线 + 房间一致性 + 发布门扩展 | 全部 | 8–12 |

合计约 **58–88 人日**（v3 新增关系配置器、入房摘要、模型同源接线）。

## 6 · 新增指标

- 成长：`drift_in_budget_rate=100%`、`drift_revert_exact=100%`、`external_write_blocked=100%`、`interest_traceable=100%`。
- 人物：`person_recall@5 ≥95%`、`impression_evidence_coverage=100%`、`person_delete_completeness=100%`。
- 关系：`relation_bound_violation=0`、`baseline_regression_ok`、`kind_flip_rate < 1%`（人工抽检）。
- 房间：`room_private_leak=0`、`private_mask_exact=100%`、`room_turn_cost ≤ 配额`。

## 7 · 仍待定

1. **入房摘要**：是否默认开启？需要宿主提供会话历史接口；拿不到时降级为"只用已有记忆"。
2. **私密消息的边界**：接口遮蔽（已定）之外，是否允许用户显式"解锁查看"（需要二次确认 + 审计）？
3. **关系可见性 default**：新建关系默认 `private` 还是 `public`？

## 8 · 顺序建议

P0 → P1 → P2 → P3 → P4 → P5 → P6。P3/P4 可并行；P5 必须在 P1/P2 之后。
