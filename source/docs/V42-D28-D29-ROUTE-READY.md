# v42 清单 28–29 续：B站评论翻页 + 身份合并路由库层

- 日期：2026-11-30
- 分支：`mindcore-1a-impl-clean`
- 写作用域：`source/lib/channels/**`、`source/test/accept/**`、`source/docs/**`
- 未修改：`source/lib/index.js`、`source/client.js`
- 未 commit / 未 push
- 前置：同分支已有的 `V42-D28-D29-REPORT.md`（首版 B站深度读取 + identity-linker 库层）

## 1. 清单 28 续：B站评论翻页

### 文件

| 文件 | 变更 |
|---|---|
| `source/lib/channels/bili.js` | 评论页码/游标翻页、`hasMore`/`nextPage`/`nextCursor`、跨页去重、页数上限、翻页失败语义 |
| `source/test/accept/channel-bili.mjs` | 新增 BILI-9 ~ BILI-14，全部 fake fetch / fixture，不联网 |
| `source/docs/CHANNELS.md` | 补评论翻页参数、返回字段、去重与失败语义 |

### API

```js
// 页码模式：从第 1 页开始，一次翻 3 页，每页最多 2 条
await bili.read({ kind: 'comments', url, limit: 2, page: 1, pages: 3 })

// 增量模式：每次只翻 1 页，用返回的 nextPage 继续
const first = await bili.read({ kind: 'comments', url, pages: 1 })
const next = await bili.read({ kind: 'comments', url, page: first.nextPage, pages: 1 })

// 游标模式：传 cursor 自动走 x/v2/reply/main；也可显式 pagination:'cursor'
await bili.read({ kind: 'comments', url, cursor: 'c1', pages: 1 })
```

| 参数 | 默认 | 说明 |
|---|---|---|
| `limit` / `pageSize` | 8 | 每页顶层评论数，1–20 |
| `page` | 1 | 页码模式起始页（1 起） |
| `pages` / `maxPages` | 1 | 本次最多翻几页，1–`MAX_COMMENT_PAGES`（10） |
| `cursor` | `''` | 非空自动切游标模式；空串表示游标第一页 |
| `pagination` | `auto` | `auto` / `page` / `cursor`；非法返回 `bad_pagination` |

返回新增且成功/失败同键：

```json
{
  "total": 5,
  "page": 1,
  "pagesFetched": 3,
  "hasMore": false,
  "nextPage": null,
  "nextCursor": null,
  "deduped": 1
}
```

### 实现要点

- 页码模式请求 `x/v2/reply?...&ps=N&pn=P&oid=A`；游标模式请求 `x/v2/reply/main?...&ps=N&oid=A[&next=C]`。
- `hasMore`：页码模式优先用 `page.count` 与 `page.num * page.size` 判断，缺总数时用“本页是否满页”兜底；游标模式优先用 `cursor.is_end`，缺省时用“空页/无 next”兜底。
- 去重：每页先 `normalizeBiliComments`，再由导出的纯函数 `mergeBiliCommentPages(pages, { limit })` 合并；顶层评论与嵌套回复共用一个 id `seen` 集合，重复 id 只保留首次出现，`deduped` 计数。
- 限页：`pages` 上限 10；合并后顶层评论上限 200（`MAX_TOTAL_COMMENTS`），防止一次调用放大内存。
- 失败：任一页失败即整次 `read` 返回 `ok:false` + 该页 `reason`（如 `reply_api_risk_control`），`comments:null`，不返回半截评论；`pagesFetched` 告诉调用方已成功请求的页数。`kind=detail` 时仍保留已取到的 `video` 供诊断。需要部分读取时用 `pages:1` 逐页取。
- 仍只调公开接口、无 Cookie/Authorization、不登录、不绕验证码；风控码只报错。
- 稳定结构：`baseResult` 现在统一带 `reason/detail/apiCode`（成功为 `null`）和翻页字段，成功/失败键集合一致（BILI-14 断言）。

### 测试

`node test/accept/channel-bili.mjs`：14/14 pass。

| 用例 | 覆盖 |
|---|---|
| BILI-9 | 3 页合并：`total=5`、`pagesFetched=3`、跨页重复 id 去重（`deduped=1`）、`hasMore=false`、`pn=1/2/3`、`ps=2` |
| BILI-10 | 增量翻页：`pages:1` 返回 `nextPage=2`；`page:2,pages:2` 继续取且 `hasMore` 正确 |
| BILI-11 | 游标翻页：`reply/main`、`next=c1/c2`、`is_end` 终止、`nextCursor`；显式 `cursor` 起始页 |
| BILI-12 | 页数上限：`pages:99` 只请求 10 页，`nextPage=11`、`hasMore=true` |
| BILI-13 | 第 2 页风控只报错且不返回半截评论；`bad_pagination` 不发请求；越界页 `count=0` |
| BILI-14 | 成功/失败返回同键；`mergeBiliCommentPages` 去重/上限纯函数 |

## 2. 清单 29 续：身份合并路由所需库层

### 文件

| 文件 | 变更 |
|---|---|
| `source/lib/channels/identity-linker.js` | `bind`/`resolve`/`unlink`/`list`/`conflicts`/`resolveConflict` 稳定返回结构；新增 `bindMany` 批量绑定；冲突列表对象化 |
| `source/test/accept/channel-identity.mjs` | 更新既有 13 项适配新结构；新增 ID-14 ~ ID-20 |
| `source/docs/CHANNELS.md` | 补稳定返回结构、批量绑定、冲突列表与不兼容说明 |

### 稳定返回结构

所有库层方法成功/失败返回**同一组键**，失败统一 `ok:false` + `reason`：

| 方法 | 主要字段 |
|---|---|
| `bind` | `ok, reason, action, created, duplicate, reassigned, nameUpdated, personId, canonicalPersonId, previousPersonId, existingPersonId, channel, senderId, senderName, item, conflict` |
| `bindMany` / `bindBatch` | `ok, reason, personId, canonicalPersonId, total, bound, created, duplicates, reassigned, updated, failed, partial, conflicts, items, results` |
| `resolve` / `resolveInbound` | `ok, reason, linked, channel, senderId, senderName, personId, canonicalPersonId, merged, personMissing, item` |
| `list` / `forPerson` | `ok, reason, personId, channel, limit, count, total, items` |
| `unlink` | `ok, reason, removed, conflictsClosed, personId, channel, senderId, item` |
| `conflicts` | `ok, reason, status, open, count, total, limit, items` |
| `resolveConflict` | `ok, reason, action, status, channel, senderId, personId, conflict` |

路由接入可以直接 `json(linker.bind(body))` / `json(linker.list(body))`，不需要区分数组/对象或自行兜底键。

### 批量绑定

```js
linker.bindMany({
  personId,
  bindings: ['qq:10001', { channel: 'wechat', senderId: 'wxid_x', senderName: '小李' }],
  reassign: false,
})
// { ok, total, bound, created, duplicates, reassigned, updated, failed, partial, conflicts, items, results }
```

- 逐条调用 `bindChannelIdentity`，每条独立事务；整批**不是原子操作**，某条冲突不影响其他条。
- `ok = failed === 0`；`partial = bound > 0 && failed > 0`；`results` 给逐条 `{ok, reason, action, channel, senderId, senderName, personId, conflict}`。
- 同一批里重复的 `channel+senderId` 会按幂等处理，`items` 去重后返回。
- 上限 `MAX_BATCH_IDENTITIES = 100`，超过返回 `too_many_bindings`。
- 校验：`bad_bindings`（不是数组）、`no_bindings`（空数组）、`person_not_found` / `person_merged`（人物不可绑定）、单条 `bad_sender_ref` 进 `results`。

### 冲突列表

```js
linker.conflicts({ status: 'open', limit: 20 })
// { ok: true, status: 'open', open: 1, count: 1, total: 1, limit: 20, items: [...] }
linker.conflicts({ status: null })   // 全部，status 回显 'all'
linker.conflicts({ status: 'bad' })  // { ok:false, reason:'bad_status', items:[] }
```

`open` 是全局 open 冲突数，`total` 是当前过滤条件总数，`count` 是本次返回条数（受 `limit` 限制）。

### 不兼容变更

`listChannelIdentities` / `listIdentityConflicts` 从裸数组改为对象（条目在 `items`）。这是为路由层稳定结构刻意做的变更；除本模块测试外，最初的调用方只有并行工作流接线中的 `lib/index.js` 身份 op，已同步为直接使用对象，因此现在没有“按数组消费”的遗留调用方。

### 测试

`node test/accept/channel-identity.mjs`：20/20 pass。

| 用例 | 覆盖 |
|---|---|
| ID-14 | 六类方法成功/失败键集合一致（含 batch） |
| ID-15 | 批量绑定多通道、计数、逐条结果；重复项幂等、`items` 去重 |
| ID-16 | 批量部分冲突：`ok=false/partial=true`、成功项保留、冲突进 `conflicts`、不覆盖 |
| ID-17 | 批量校验：bad/no/too many/person 不存在/逐条非法/部分成功 |
| ID-18 | 冲突列表：open/resolved/dismissed 过滤、`open`/`total`、`limit`、`bad_status` |
| ID-19 | `list`：person/channel 过滤、`count`/`total`/`limit`、`bad_channel`、空查询 |
| ID-20 | `resolve` 未绑定/人物缺失（`personMissing`）、`unlink` 幂等与返回旧绑定 |

## 3. 验证

本域：

```text
node test/accept/channel-bili.mjs       -> 14 项：pass 14 / fail 0
node test/accept/channel-identity.mjs   -> 20 项：pass 20 / fail 0
node test/accept/routes-http.mjs        -> 82 项：pass 82 / fail 0（含 channels 相关路由回归）
node scripts/syntax-check.mjs           -> 474 文件，失败 0（含并行工作流新增文件）
node scripts/check-test-inventory.mjs   -> 1 项：pass 1 / fail 0
node scripts/check-docs.mjs             -> 19 项：pass 19 / fail 0
node scripts/check-errors.mjs           -> 5 项：pass 5 / fail 0
node scripts/check-contract.mjs         -> 8 项：pass 8 / fail 0
```

全量 CI：`node scripts/ci.mjs`（日志 `source/.cache/v42-ci-d28-d29-round2.log`），结果见 §5。

## 4. 未完成 / 边界

1. **未做路由级测试**。库层已就绪，`lib/index.js` 的身份 op 由并行工作流接线（不在本 agent 写作用域），现已与 envelope 匹配；但 `test/accept/routes-http.mjs` 还没有 identity 用例，本轮只验证库层。
2. **B站未真实联网验证**。全部用 fixture；`x/v2/reply/main` 游标接口的真实字段、风控/登录墙未在 CI 验证。代码不绕过登录/验证码，遇到 `-352` 只报错。
3. **页码 `hasMore` 是启发式**。依赖接口返回 `page.count` / `page.num` / `page.size`；若真实响应缺这些字段，退化为“本页满页则继续”，可能多请求一页或提前停止。游标模式同理依赖 `cursor.is_end`。
4. **一次 read 不做半截返回**。中途失败会丢弃已取页；需要断点续读请用 `pages:1` 自己循环。
5. **批量绑定非原子**。整批不包大事务，部分成功是明确语义（`partial`）；需要全有或全无的集成方需自行预检/回滚。
6. **`list` / `conflicts` 返回类型变更**。裸数组改为对象；仓库内调用方（`index.js` 身份 op）已同步，外部若已按数组消费需自行适配。
7. **冲突表仍只增不减**。保留/清理策略未做。
8. **人物合并与通道绑定仍未自动联动**。`mergePersons` 后仍需显式 `mergeChannelIdentities`。

## 5. 全量 CI

`node scripts/ci.mjs`（2026-11-30 快照，日志 `source/.cache/v42-ci-d28-d29-round2.log`）：

```text
175/175 个文件（含环境门禁 2）
pass 1225 / fail 1 / skip 5
结论：失败 1 项
```

唯一失败：

```text
❌ client-bundle.mjs
| CB-6 | 不直接改 document.body、不挂全局副作用（portal 目标除外） | ❌ fail | 不得往 window 上挂全局 |
```

该失败来自并行工作流对 `source/client.js` 的未提交修改：`client.js` 里新增的 `typeof window.dispatchEvent === 'function'` 被 CB-6 的宽松正则 `window\.\w+\s*=` 误判为“给 window 挂全局”。与本期 `lib/channels/**` / `test/accept/**` / `docs/**` 改动无关；本域两个测试文件在 CI 汇总中均无失败行，单独运行分别为 14/14、20/20，未修改该失败链路。

环境门禁：`e2e-live.mjs` 5/5 pass；`redteam-live.mjs` 规则段 5/5 pass，真实模型 5 项因无凭据 SKIP（不计 pass）。

并行工作流修正 `index.js` 身份路由后，又单独重跑 `routes-http.mjs`：82/82 pass（日志 `source/.cache/v43-routes-http.log`）。

## 6. 集成状态（并发工作流）

运行全量 CI 期间，工作区里出现了并行工作流对 `source/lib/index.js` 的身份路由接线（第 3007–3012 行）。最初 `identityList` / `identityConflicts` 两行按旧的“返回裸数组”写，已通过消息同步并修正为直接使用库层稳定对象：

```js
if (op === 'identityList') return json(listChannelIdentities(mind.db, { personId: body?.personId, channel: body?.channel, limit: body?.limit }))
if (op === 'identityConflicts') return json(listIdentityConflicts(mind.db, { status: body?.status, limit: body?.limit }))
```

其余 `identityBind` / `identityUnlink` / `identityResolve` / `identityConflictResolve` 直接 `json(库层返回值)` 即可。`index.js` 的改动由并行工作流完成，不在本 agent 写作用域；本轮未触碰 `index.js` / `client.js`。
