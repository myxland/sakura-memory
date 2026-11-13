# 裁决记录：不批准合并 `d5b8dba` 到 `main`

- 记录时间：2026-11-13
- 裁决对象：`d5b8dbab7e0055fc9d8ed02e6bfc5d2b54009769`（分支 `mindcore-1a-impl`）
- **结论：不批准合并**。`main` 仍为 `341ad4b`，未推送、未合并。

---

## 一、两条 P1（我接受）

### P1-1 推送门禁未核对目标分支与被推送的 commit SHA

裁决指出：候选的 `pre-push` hook 只清除 `MC_CANDIDATE` 并运行工作区 guard，
**没有读取 Git 提供的推送 ref，也没有把被推送的 SHA 交给审核校验**。

已有实测佐证（裁决方与审阅方各自给出）：

```
$ node scripts/agent-guard.mjs      # 干净候选树（无工作区差异）
agent-guard: PASS（无改动文件）
exit=0
```

→ 干净的已提交树**没有可绑定的 diff**，guard 必然 PASS。
**因此它不能证明"审核通过的正是要推 `main` 的这个 SHA"。**

**我的错在哪**：我把 `pre-push` 写成"看 `$remote_ref` 决定严格/候选"，但严格模式检查的仍是**工作区**，
而推 `main` 时工作区通常干净 → 严格模式形同虚设。

**修法（待实施，本轮未做）**：
1. `pre-push` 必须从 stdin 读取 `<local sha> <remote ref>` 行，取出**将被推送的 SHA**；
2. 新增 `agent-guard.mjs --verify-sha <sha>` 模式：校验 `docs/reviews/latest.md` 中记录的
   `reviewed-sha: <sha>` 与该 SHA **完全一致**，且该记录**已存在于被推提交树中**；
3. 目标为 `refs/heads/main` 时**必须**走该模式，缺失或不匹配 → 拒绝推送；
4. 非 `main` 分支仍走候选模式。

### P1-2 候选不是完整 1A 交付

契约 §1 列出的 `dal.js`、`audit.js` **均未创建**；17 条自测只覆盖入口切片，
不能替代这两个模块的实现与验收。

**裁决措辞我完全接受**：适合**单独评估入口切片**，不足以批准**完整 1A**。

---

## 二、两项待裁决（我不自行决定）

| # | 事项 | 现状 |
|---|---|---|
| 1 | `package.json` 新增 `engines.node >=22.12` | 超出契约 §1「仅允许修改 `main`」。需**追认**或**从候选移除** |
| 2 | 治理文件也在本次 12 文件变更中 | `AGENTS.md`、`docs/agents/00-guardrails.md`、契约、`scripts/agent-guard.mjs`、`scripts/install-hooks.mjs`、`docs/**` —— 契约 §1 明确"不触碰"。需确认这些改动是否处于授权范围；**审阅契约的记录不能当作该候选实现的通过记录** |

---

## 三、裁决方实测（我照录，不解读）

```
$ node scripts/mindcore-selftest.mjs
合计 17：PASS 17 / FAIL 0
exit=0
```

这只证明该脚本 17 个用例通过，**不能**证明未覆盖行为正确，**不能**补足缺失模块。

```
$ node scripts/agent-guard.mjs      # 清除 MC_CANDIDATE 的干净候选工作树
agent-guard: PASS（无改动文件）
exit=0
```

与门禁缺口一致，**不能**作为该 SHA 已通过独立审阅的证据。

裁决方环境 Node `v22.23.2`；我转述的其他测试结果**未在本次审核中独立重跑**。

---

## 四、下一步（按优先级，尚未开工）

| 优先级 | 事项 | 前置 |
|---|---|---|
| 1 | 修 `pre-push`（读 refs + `--verify-sha` 绑定审核 SHA） | 无需新授权（属门禁代码） |
| 2 | 移除或追认 `engines` | **需裁决** |
| 3 | 澄清治理文件改动是否在授权内 | **需裁决** |
| 4 | 实现 `dal.js` / `audit.js` | **需 L2 实施授权** |
| 5 | 修 MC1-A/B/D/E/F（探针覆盖面、正控、`import.meta.url`、延迟窗口） | 属 1A 测试，授权内 |

**审核对象绑定**：以上任何改动都将产生**新 SHA**，须对新 SHA 重新审核；`d5b8dba` 的审核结论不迁移。
