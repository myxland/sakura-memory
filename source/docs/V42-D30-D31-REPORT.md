# v42 D30–D31 实现报告（通道 token 轮换 / 配置导入导出）

- 仓库：`E:\WorkSpace\PersonalMemory`
- 分支：`mindcore-1a-impl-clean`
- 日期：2026-11-30
- 范围：`source/lib/channels/**`、`source/test/accept/**`、`source/docs/**`
- 本子任务未改：`lib/index.js`、`client.js`、数据库迁移文件（工作区中 `lib/index.js` / `client.js` 存在其他并行流的改动，非本子任务所为）
- 未执行：`git commit` / `git push`
- 网络：本轮新增代码与测试均不发起网络请求

## 交付文件

| 文件 | 说明 |
|---|---|
| `source/lib/channels/token-rotation.js` | D30 token 生成 / 轮换 / 宽限兼容 / 过期 / 撤销 / 审计（只存 hash） |
| `source/lib/channels/config-transfer.js` | D31 版本化配置导出 / 校验 / 导入 / 未知通道 / 冲突策略 |
| `source/lib/channels/webhook.js` | 鉴权接入轮换存储；保留环境变量与 v41 明文配置回退 |
| `source/lib/channels/policy.js` | 脱敏字段扩展；新增 `replaceChannelConfig`；轮换后 `webhookTokenSet` 仍为 true |
| `source/test/accept/channel-token-rotation.mjs` | D30 验收：12 项 |
| `source/test/accept/channel-config-transfer.mjs` | D31 验收：19 项 |
| `source/docs/CHANNELS.md` | 新增 D30 / D31 两节 |
| `source/docs/V42-D30-D31-REPORT.md` | 本报告 |

## D30 通道 token 轮换

### 数据与安全

- 表 `channel_tokens`：`channel` + `version` 唯一；只存 `sha256:<hex>`、可展示前缀、状态、来源、时间。
- 表 `channel_token_events`：只记录 `rotate` / `retire` / `import_legacy` / `expire` / `revoke` 等动作、版本、前缀，不记录明文或 hash。
- 明文 token 只在 `rotateChannelToken` 返回值中出现一次；配置、数据库、审计事件、控制台均无明文。
- token 用 `crypto.randomBytes(32).toString('base64url')` 生成；校验用常量时间比较。

### 状态机

| 状态 | 含义 |
|---|---|
| `active` | 当前 token |
| `retired` | 旧 token，仍在 `grace_until` 宽限期内 |
| `expired` | 宽限期已过，惰性清理后失效 |
| `revoked` | 手动撤销，立即失效 |

- `rotateChannelToken({ channel, graceMs, token, note })`：旧 `active` → `retired`（`graceMs=0` 时直接 `revoked`），插入新 `active`，版本单调递增。
- `verifyChannelToken`：`active` 通过；`retired` 且未过宽限期通过并返回 `retired:true`；过期/撤销返回稳定 reason。
- `revokeChannelToken`：按版本或整通道撤销。
- `expireRetiredTokens` / `listChannelTokens` / `getChannelTokenStatus`：支持惰性清理与 UI 摘要。
- `createChannelTokenRotator({ db, now })`：工厂，便于路由/测试注入时钟。

### 旧明文收编

首次轮换会：

1. 读取 `channels.<id>.webhookToken` 明文；
2. 把其 hash 作为 `legacy` 版本写入，状态 `retired`，享受同一宽限期；
3. 清空配置明文，只留 `webhookTokenRotated` / `webhookTokenVersion` / `webhookTokenRotatedAt`；
4. `redactChannelConfig` 输出 `webhookTokenSet:true`，不输出明文。

### webhook 鉴权顺序

1. 环境变量 `DSH_MIND_NAPCAT_TOKEN`（qq）/ `DSH_MIND_WEBHOOK_TOKEN`（其他）最优先；
2. 该通道一旦有轮换记录，只认 hash 存储，不再回退到配置明文；
3. 没有轮换记录时，继续兼容 v41 `channels.<id>.webhookToken` 明文比较；
4. 无 token 未配置时仍返回 `webhook_token_not_configured`。

## D31 通道配置导入/导出

### 导出

- 固定信封：`kind: "dsh-mind.channels.config"`、`version: 1`、`app`、`exportedAt`、`redacted: true`、`config`、`meta.knownChannels`。
- 永远脱敏：`webhookToken` / `token` / `secret` / `password` / `apiKey` / `accessToken` 全部移除，只留 `webhookTokenSet`。
- `exportChannelConfig({ redact:false })` 返回 `plaintext_export_disabled`；token 迁移走 D30 轮换流程。

### 导入

- 输入可以是对象或 JSON 字符串；先校验后写库，失败不落库。
- 校验：`kind` / `version`（仅 1）/ `config` / `channels` / 通道名 / 字段类型 / 范围 / `quiet` 格式 / `allowlist`；未知字段进 `warnings` 后忽略。
- 未知通道：`reject`（默认，整份拒绝）或 `ignore`（跳过 + warning）。
- 冲突策略：
  - `merge`：按通道深合并；
  - `replace`：全量替换，未出现通道回默认值；
  - `skip`：有差异的通道整条跳过并记录；
  - `error`：有差异直接 `config_conflict`，不写库。
- 安全默认：除非 `allowLive:true`，全局 `enabled` 强制 `false`、导入通道强制 `dryRun:true`，写入 `applied.forcedSafety`。
- 明文 token 导入必须 `allowSecrets:true`，否则 `secret_import_requires_opt_in`。
- 脱敏导入不会覆盖已有 token 与轮换元数据（merge / replace 均保留）。

## 测试与证据

命令（在 `source` 下）：

```bash
node test/accept/channel-token-rotation.mjs
node test/accept/channel-config-transfer.mjs
```

结果：

| 测试文件 | 结果 |
|---|---|
| `channel-token-rotation.mjs` | 合计 12 项：pass 12 / fail 0 |
| `channel-config-transfer.mjs` | 合计 19 项：pass 19 / fail 0 |

本轮同时回归了既有通道测试（全部通过）：

| 文件 | 结果 |
|---|---|
| `channels-core.mjs` | 5 / 5 |
| `channels-inbox.mjs` | 2 / 2 |
| `channels-mock-e2e.mjs` | 2 / 2 |
| `channel-bili.mjs` | 8 / 8 |
| `channel-identity.mjs` | 13 / 13 |
| `channel-napcat-webhook.mjs` | 23 / 23 |
| `channel-qq-health.mjs` | 3 / 3 |
| `channel-qq.mjs` | 3 / 3 |
| `channel-readonly.mjs` | 3 / 3 |
| `channel-target.mjs` | 3 / 3 |
| `channel-wechat-douyin.mjs` | 3 / 3 |

关键断言：

- 数据库行只有 `sha256:` hash 与前缀，不包含明文；
- 旧 token 宽限期内可用，`grace_until` 之后返回 `token_expired`；
- 撤销后立即 `token_revoked`；
- 轮换/校验/撤销全程控制台无输出，审计事件无明文；
- 跨重启 hash 持久化，token 仍有效；
- 导出 JSON 不含明文 token；
- 导入默认把全局外发关掉、通道强制干跑；
- 未知通道、错误版本、错误类型、超范围、坏 `quiet`、坏 `allowlist` 均有稳定错误码；
- merge / replace / skip / error 四种冲突策略与 token 保留均按预期；
- 把 `globalThis.fetch` 替换成抛错桩后，轮换 / 校验 / 导出 / 导入仍全部通过，证明全程无网络调用。

## 未完成 / 已知边界

1. **未接 HTTP / UI**：本子任务未改 `lib/index.js` 与 `client.js`，因此没有 `rotateToken` / `exportConfig` / `importConfig` 路由和界面入口；库层可直接被主 agent 的后续集成批次接入。
2. **环境变量 token 不可轮换**：`DSH_MIND_NAPCAT_TOKEN` / `DSH_MIND_WEBHOOK_TOKEN` 仍是外部覆盖且优先级最高；轮换服务不读取也不改写环境变量。若部署依赖环境变量，需要外部自行轮换。
3. **无后台过期定时器**：过期采用 `verify` / `list` / `status` 时的惰性清理，不额外起 timer；长时间无请求时数据库中 `retired` 会停留在 `retired`，但语义上已过 `grace_until`，校验会拒绝。
4. **hash 未加密**：token 本身高熵，使用 SHA-256 存储；不是可逆加密。若需要防离线爆破可后续换 HMAC/pepper，需额外密钥管理。
5. **配置导入不迁移 token hash**：配置 JSON 只导出 token 元数据；跨库迁移 token 需要在新库重新轮换或显式导入明文（`allowSecrets:true`）。
6. **未知通道只支持 reject / ignore**：未实现“原样保留未知通道”的 include 模式，避免旧版本写入无法识别的配置。
7. **skip 粒度是整条通道**：当前有任一字段冲突就跳过整个通道，不是逐字段跳过；文档已注明。
8. **未跑全量 CI**：本轮跑了全部通道相关验收文件；未跑 `scripts/ci.mjs` 全量（客户端/评测等与本轮无关的耗时套件）。
