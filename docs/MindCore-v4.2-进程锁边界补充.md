# Mind Core v4.2 补充：进程锁边界

状态：v4.1 的 §1.4 补充，只改这一条。其余条款保留。

---

## 1. 锁记录

```json
{
  "instanceId": "uuid-v4",          // 每次启动生成，唯一标识实例
  "pid": 12345,
  "hostBootId": "Linux btime / Windows boot time",  // 防 PID 复用
  "bootedAt": "2026-11-12T06:00:00Z",
  "heartbeatAt": "2026-11-12T06:00:10Z",
  "schemaVersion": "1"
}
```

键：`state_kv('core:writer_lock')`。

## 2. 启动判定（五条，缺一不可）

| # | 观察 | 动作 |
|---|---|---|
| L1 | 无锁 | ✅ 获取锁并启动 |
| L2 | 有锁，`heartbeatAt` 新鲜（≤ 3×心跳间隔）**且实例存活**（pid 存在、`hostBootId` 相同） | ❌ **拒绝启动**（第二个 Core） |
| L3 | 有锁，心跳**过期** | ⚠️ **不得直接接管**，进入存活确认（§3） |
| L4 | 存活确认通过（确认旧实例已退出） | ✅ 接管锁 → 执行 pending 恢复 |
| L5 | **无法确认**旧实例状态 | ❌ **拒绝启动**，要求人工处理（打印 instanceId/pid/bootedAt/lastHeartbeat） |

## 3. 存活确认（心跳过期后）

**心跳过期 ≠ 进程已退出**（长任务、系统卡顿、心跳更新失败都会造成过期）。

判定顺序：

```
① hostBootId 不同 → 主机已重启 → 旧实例必已退出 → 可接管
② hostBootId 相同 且 pid 不存在 → 退出 → 可接管
③ hostBootId 相同 且 pid 存在 但 instanceId 与锁记录不符 → PID 被复用 → 视为旧实例已退出，可接管
④ hostBootId 相同 且 pid 存在 且无法读取 instanceId（跨用户/权限） → **无法确认 → 拒绝启动**
```

## 4. 与 pending 恢复的关系

**顺序强制**：确认独占 → 接管锁 → **才**执行 `recoverPendingOperations`。
未取得锁**禁止**执行恢复（否则双实例同时改状态）。

## 5. 心跳

每 `heartbeatIntervalMs`（默认 5s）更新 `heartbeatAt`；
`succeeded/rejected/failed` 写入后无需特殊处理 —— 恢复只看 `pending`。

## 6. 未做

未实现锁机制（待授权）；未定义跨主机共享存储时的分布式锁（MVS 单机单写者）。
