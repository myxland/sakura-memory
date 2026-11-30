# v43 最终报告（18 项）

## 结论

18 项均已实现；其中 F44、F71 受宿主能力限制，采用可运行降级，不伪造不存在的接口。

## 逐项

1. F51 逐轮回复归因：`reply_traces` + `cards op=replyTrace` + 详情「加载逐轮记录」
2. F37 主题覆盖：dock/Info portal/命令面板/帮助浮层统一 data-theme
3. F42 封面/头像：支持 spec/markdown 字段 + localStorage 本地卡面；无后端字段时首字回退
4. F44 最近对话：检测 `uiWorkspace.openSession`；有接口则跳转，无接口明确提示
5. F49 动态虚拟化：ResizeObserver + 动态累计行高
6. F57 骨架屏：旧“载入中”清零，统一 Skeleton
7. F58 空状态：旧“还没有”清零，统一 EmptyState
8. F59 全块重试：全局/通道/令牌/学习/关系/房间/备份/诊断
9. F60 撤销：参数、保护、学习、房间参与者等可逆操作
10. F61 确认 diff：删卡/删房/令牌/清空学习/回滚/忘记记忆
11. F64 自定义快捷键：改绑、冲突检测、恢复默认
12. F65 roving tabindex：卡列表、详情工具栏、关系图节点
13. F66 捏合缩放：关系图 + 图表
14. F67 JS 断点：窄屏列表/dock 布局切换
15. F71 按需加载：`CODE_SPLIT.available=false`，重型面板 DeferredPanel 同 bundle 按需渲染
16. E34 定时器诊断：`lastDrainSnapshot` + `channels op=timers`
17. D28 B站评论翻页：page/cursor/hasMore/去重/限页
18. D29 身份合并：路由 + 设置页“绑定通道身份/查看身份”

## 验证

```
client-bundle：7/7
client-runtime：6/6
client-dataflow：167/167
channel-bili：14/14
channel-identity：20/20
routes-http：82/82
CI：175 文件
pass 1240 / fail 0 / skip 5
```

5 个 skip 是真实模型红队，缺凭据。

## 宿主限制

- F44 真实跳转依赖宿主 `uiWorkspace.openSession`；当前宿主没有该接口时只提示，不伪造跳转
- F71 宿主单 bundle，无法真正拆 chunk；已明确标记 `available:false`，用按需渲染降级
- F42 卡详情 API 无 cover/avatar 字段，当前用 localStorage；未来字段已兼容

## 未验证

- 真机像素级视觉回归
- 真实宿主 `uiWorkspace` 跳转
- 真实 B站翻页
- 真实模型红队
