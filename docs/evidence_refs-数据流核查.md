# `evidence_refs` 数据流核查结果（回答"maintain 是否必然 missing"）

状态：只读核查。**未改任何代码**。探针脚本用后即删，未入库。

---

## 0. 结论先说

**您质疑得对，但方向相反：**

| 问题 | 答案 |
|---|---|
| 当前 `refreshRefs` 写回时**保留** `completeness` 吗？ | **不保留 —— 实测丢失** |
| 是"没有持久化能力"吗？ | **不是**。写回对象是**显式字段清单新建**的，只是**没把 `completeness` 列入清单** |
| 因此 maintain 必然 missing？ | **在当前代码下是**；但这是**可修的**，且修法有先例 |

**所以"maintain 必然 missing"不是一个不可改变的设计结论，而是一个当前实现遗漏。**

---

## 1. 实测证据（真实执行，非推断）

我用 in-memory DB 跑了一遍完整链路：

```
encode:  incoming = [{ memory_id:'m1', completeness:'complete', contentCompleteness:'unknown' }]
         refreshRefs(..., trigger:'encode')
```

**写回的 ref 对象（实测）**：

```json
{
  "memory_id": "m1",
  "status": "valid",
  "reason": null,
  "ratio": 1,
  "first_seen_at": "2026-03-05T10:00:00Z",
  "last_checked_at": "2026-03-05T10:00:00Z",
  "evaluation_origin": "three_state",
  "decision_model": "three_state",
  "current_evaluation": "three_state",
  "algorithm_version": "bigram-coverage-v1",
  "context": { "claim_scope": null, "context_category": null, "source_reliability": null },
  "fact_identity": null,
  "status_history": [ … ]
}
```

```
encode 输出含 completeness:        false
maintain 输出含 completeness:      false
```

**即：传进去的 `completeness:'complete'` 与 `contentCompleteness:'unknown'` 都被丢弃了。**

---

## 2. 三个具体位置（您要求逐条核实）

| # | 问题 | 核实结果 |
|---|---|---|
| 1 | `refreshRefs` 是否把 `incoming` 的原始 ref 对象写回？ | **否**。`claims.js:563-586` 用 `refs.push({ memory_id, status, reason, ratio, first_seen_at, last_checked_at, evaluation_origin, decision_model, current_evaluation, algorithm_version, context, fact_identity, status_history })` —— **显式字段清单新建对象**，不是 `{...raw}` 展开 |
| 2 | 写回前是否存在白名单/对象重建/序列化清洗？ | **是「对象重建」**（显式字段清单）。无 JSON 转换清洗，就是重建时没列该字段 |
| 3 | maintain 读到的 `refsNow` 能保留 encode 写入的 completeness 吗？ | **不能**（因为写入时已被丢弃）；但 `refsNow` 本身是**完整的持久化 JSON**，只要写入时列入清单即可保留 |

---

## 3. 关键先例：`context` 已经是"逐条粘性"

`claims.js:536-541` 与 `577-582` 显示，**同样的模式已经在用**：

```js
// 本次传入的上下文只用于**本轮新增**的引用；历史引用保持自己存的值（逐条粘性）
const ctx = {
  claimScope: (isNewThisRound ? claimScope : null) ?? raw.context?.claim_scope ?? null,
  ...
}
refs.push({ ..., context: { claim_scope: ctx.claimScope, ... } })
```

**`completeness` 完全可以照这个先例做**：

- 新引用 → 用本次传入的 `ref.completeness`；
- 历史引用 → 用自身持久化的 `completeness`；
- 都没有 → `missing`。

这样 maintain **就不再必然 missing**。

---

## 4. 修订后的结论与设计

| 项 | 原结论（v2） | 修订后 |
|---|---|---|
| encode 路径 | 可做证据级 | **仍成立** |
| maintain 路径 | **必然 missing** | **取决于是否把 completeness 列入写回清单** |
| 设计取向 | 接受 missing | **应持久化**（与 `context` 同构） |

**建议字段**（写回时新增两项，均为可选，缺省 `null`）：

```js
refs.push({
  ...,
  completeness: resolvedCompleteness,        // 'complete'|'partial'|'unknown'|null
  context: { ..., }                          // 已有
})
```

**冲突规则**（按您裁决）：
| 输入 | 处理 |
|---|---|
| 只有 `ref.completeness` | 用该值 |
| 只有 `ref.contentCompleteness` | 用该值 |
| 两者同值 | 接受 |
| 两者异值 | `content_completeness_conflict`（不择一、不落库） |
| 都没有 | `missing`（写回 `null`） |
| 越界值 | `invalid`（写回 `null`） |

**硬约束**：不得因 ref 有 `quote`/`content` 就推导 `complete`；不得跨 ref 借值。

---

## 5. 这带来一个新的实施项（需授权）

原 I1–I4 没有这项，因为当时假定 maintain 必然 missing。现在需要增加：

| 新项 | 内容 | 文件 |
|---|---|---|
| **I2b** | `refreshRefs` 写回时持久化 `completeness`（逐条粘性，与 `context` 同构） | `core/claims.js` |

**影响**：`self_claims.evidence_refs` 的 JSON **增加一个字段**（向后兼容：旧数据无该字段 → `null` = missing）。
**不新增数据库列**，不改 schema。

---

## 6. 仍需您裁决

| # | 问题 | 建议 |
|---|---|---|
| 1 | 是否批准 **I2b**（持久化 completeness，逐条粘性）？ | 批准 —— 否则 maintain 永远缺信息，系统无法恢复 |
| 2 | 写回字段名用 `completeness`（与 ref 输入同名）？ | 是 |
| 3 | 旧数据无该字段时 → `null`（= missing），是否接受？ | 接受 |

**当前仍未授权：`claims.js`、`api.js` 的任何修改；判据、fixture、切片 C/D/E。**
