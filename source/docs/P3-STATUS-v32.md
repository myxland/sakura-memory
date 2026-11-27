# P3 状态（v32）

## A3 人格准入

- 合成演示卡：`card_mwym0c37qcq9l`（名字：准入演示）
- 基线标记：`synthetic-demo`
- `warmth` 八项完整，`canInject = ok`
- `setTraitAdmission` 同步：
  - `admission_json`
  - `baseline_human`
  - `baseline_model`
  - `arc_lo/arc_hi`
  - `injection_enabled`（显式）
- 迁移脚本：`scripts/apply-trait-admissions.mjs`
- 示例：`docs/trait-admission-manifest.example.json`
- 验证：`test/accept/trait-admission-migration.mjs` MIG-1

**这不是真实基线。** 真实卡仍需真实测量与复核。

## A10 设计差异

- 原件：`833d6250-...v4.0.md`，1969 行，SHA256 `9E272200...F1F2`（已校验）
- 分支修订：2161 行，SHA256 `C57931CD...B3B42`
- 差异表：`C:\Users\myxla\Desktop\mindcore-v4-design-diff.md`
- 新增/替换 435 行，删除/替换 243 行

仍需人工确认：

- D1：§0.4–0.11 导读合并是否完整保留原规范
- D2：§16.2 新增第 4 条未决的责任人
- D7：附录 A 方法映射是否覆盖旧调用点

## 外部/排除

- A4 七项真实基线：需数据集 + 独立复核
- A5 宿主投递/恢复/迁移：需重启演练
- NGA/知乎/贴吧：403/反爬
- i18n：按用户要求只中文
- 微信/QQ/桌面：平台/权限风险
