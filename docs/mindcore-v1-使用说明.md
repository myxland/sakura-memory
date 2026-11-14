# Mind Core 首版 · 使用说明

适用提交：分支 `mindcore-1a-impl-clean`，本文件随首版三片（`a358343` 运行时、`12d8828` Provider/记忆、`30a2ba0` CLI）交付。
**状态：功能闭环可运行；真实在线模型调用尚未验证（外部验证阻断，见 §7）。**

---

## 1. 环境要求

| 项 | 要求 |
|---|---|
| Node.js | ≥ 22.12（使用 `node:sqlite`） |
| 数据库 | SQLite，由程序自建；无需预装服务 |
| 网络 | 仅 `chat` 需要，且需自备模型 API 凭据 |

## 2. 配置（全部通过环境变量）

| 变量 | 作用 | 默认 |
|---|---|---|
| `MINDCORE_DB` | 数据库文件路径 | `./mindcore.db` |
| `MINDCORE_API_KEY` 或 `OPENAI_API_KEY` | 在线模型密钥 | 无（缺失时 `chat` 退出码 3） |
| `MINDCORE_BASE_URL` | 模型 API 基址（OpenAI 兼容） | `https://api.openai.com/v1` |
| `MINDCORE_MODEL` | 模型名 | `gpt-4o-mini` |
| `MINDCORE_TIMEOUT_MS` | 单次调用超时（毫秒） | `15000` |
| `MINDCORE_LIMIT` | `recall` 默认返回条数 | `5` |

密钥**不会**出现在任何输出、日志或审计正文中；`status` 只报告 `keyPresent` 与 `keyLength`。

## 3. 初始化

```powershell
# 用当前目录下的文件；如需固定目录请先自行创建（例如 C:\data）
$env:MINDCORE_DB = ".\mindcore.db"
node scripts\mindcore-cli.mjs init
# initialised {"dbPath":".\\mindcore.db","schemaVersion":1,"identity":"<uuid>","backup":null}
```

- 新库：建表并写入 `user_version = 1`。
- 已有库且版本落后：**先复制备份**（`<db>.bak-<时间戳>`）再升级。
- 库版本高于程序支持：拒绝启动，错误码 `E_SCHEMA_TOO_NEW`。
- 迁移失败：阻止启动，错误码 `E_MIGRATION_FAILED`，并在消息中给出备份路径。

## 4. 启动与状态

```powershell
node scripts\mindcore-cli.mjs status
# status {"schemaVersion":1,"identity":"<uuid>","lock":{"acquired":true},
#         "recovery":{"resumed":0,"markedFailed":0,"stillPending":0,"needsReview":[],"failures":[]},
#         "provider":{"keyPresent":false,...}}
```

启动顺序固定为：**迁移 → 建立/读取持久身份 → 取得独占锁 → 恢复 pending → 就绪**。

- 第二个实例在同一数据库上启动时，若无法证明旧实例已退出，则拒绝启动（`E_LOCK_HELD`）。
- 仅当 `hostBootId` 不同（说明机器重启过）或旧实例 PID 已不存在时才允许接管。
- 恢复只在取得锁**之后**执行；被拒绝的实例不会改动 pending。

## 5. 对话与检索

```powershell
$env:MINDCORE_API_KEY = "..."        # 自备
node scripts\mindcore-cli.mjs chat 我住在杭州
# reply: <模型答复>
# meta  {"model":"...","memories":1,"stored":"succeeded"}

node scripts\mindcore-cli.mjs recall 杭州
# recall {"query":"杭州","hits":[{"id":"mem-...","gist":"用户说：我住在杭州",...}]}

node scripts\mindcore-cli.mjs quit
# 无状态命令：CLI 每条命令执行完即释放锁，quit 只打印 bye 并退出
```

`chat` 的内部顺序：检索相关记忆 → 拼进 system 上下文 → 调在线模型 → **本地治理**判定是否落记忆 → 打印答复。

治理规则（本地，不问模型）：长度 4–4000 字符；排除 `sensitivity=secret`；排除形如 `password=...`/`api_key=...` 的内容。
被拒的候选**不写记忆**，幂等记录标记 `rejected`，`error_code = governance_<原因>`。

## 6. 数据、迁移与恢复

| 项 | 说明 |
|---|---|
| schema 版本 | `PRAGMA user_version = 1` |
| 迁移范围 | v0 → v1：建 `operation_keys` 表与索引；为 `memories` 补 `extraction_status` / `evaluation_status` |
| 备份 | 迁移前自动生成 `<db>.bak-<ISO时间戳>` |
| 恢复 | 停止程序 → 用备份覆盖数据库文件 → 重新 `init` |
| 事务 | 记忆写入、审计、幂等终态同一事务提交；不可用审计时该行不落终态 |

重启后身份与记忆都保留：同一 `MINDCORE_DB` 上的 `status` 会显示相同 `identity`，`recall` 能检索到此前写入的记忆。

## 7. 已知限制与未验证项

| 项 | 状态 |
|---|---|
| **真实在线模型调用** | **未验证（外部验证阻断）**：本环境无 API 密钥。`chat` 只用桩 provider 验证过链路 |
| 检索 | 确定性分词匹配（ASCII 词 + 中文二元组），**无向量语义检索**，同义改写会漏 |
| 记忆类型 | 首版只写 `semantic`；不做人格演化、自动计划、复杂评估 |
| 并发 | 单进程单实例；真实多进程竞争与 WAL 未验证 |
| 平台标识 | `hostBootId` 由 `os.uptime()` 取整推算，非操作系统原生 boot id |
| 人工核查队列 | 无独立表；`listNeedsReview(db)` 按 `error_code` 查询 |
| 未实现能力 | 跨版本自动迁移（>v1）、多供应商适配、`dlcm` 均未实现 |

## 8. 测试

```powershell
node test\mindcore\s9-runtime.test.mjs            # 运行时/迁移/启动
node test\mindcore\s10-provider-memory.test.mjs   # Provider/治理写入/检索/重启
node test\mindcore\s11-cli.test.mjs               # chat 编排/CLI/跨进程重启
node test\run-all.mjs                             # 汇总（自动包含 test/mindcore/**）
```

## 9. 故障排查

| 现象 | 原因与处理 |
|---|---|
| `chat` 退出码 3，`E_PROVIDER_NO_KEY` | 未设置密钥；设置 `MINDCORE_API_KEY` 或 `OPENAI_API_KEY` |
| `E_PROVIDER_HTTP` 带 status | 凭据无效或额度不足；按 status 判断（401/429/5xx） |
| `E_PROVIDER_TIMEOUT` | 超过 `MINDCORE_TIMEOUT_MS`；网络问题或调大超时 |
| `E_LOCK_HELD` | 另一实例持有写锁；先停掉它，或确认其已退出后重启 |
| `E_SCHEMA_TOO_NEW` | 数据库由更新版本程序创建；改用对应版本程序，或从备份恢复 |
| `E_MIGRATION_FAILED` | 迁移失败，程序已阻止启动；用消息中的备份路径回滚 |
