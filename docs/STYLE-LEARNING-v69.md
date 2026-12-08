# v69 风格学习与画像

日期：2026-12-08

## 目标

从语料学习“怎么说”，不是背原句。

```
公开语料 / 自身回复 / 用户反馈
→ 聚合特征
→ 风格画像
→ 慢更新
→ 注入生成
```

## 已实现

### 特征

`lib/self/style-profile.js`

- 平均句长
- 问句比例
- 感叹比例
- emoji 比例
- 语气词比例
- 列表比例
- 第一人称比例
- 来源 / 样本数 / 版本

不保存原句。

### 存储

`lib/self/style-store.js`

- `style_profiles` current
- `style_profile_history` 版本历史
- `learnStyle` 慢更新（alpha 默认 0.2）
- `rollbackStyle`

### 注入

`buildInjection` 注入：

```
【说话习惯】句子偏短；常反问；语气词自然；少列清单。
```

### API

```
POST /api/dsh-mind/cards
{ "op": "styleProfile", "id": "..." }

{ "op": "styleLearn", "id": "...", "texts": ["..."], "source": "bili" }

{ "op": "styleRollback", "id": "...", "version": 2 }
```

不传 `texts` 时，用这张卡自己的 `reply_samples`。

## 还没做

- B站/Tieba 自动采集入口
- 用户反馈到风格画像的自动闭环
- 风格防漂移阈值
- 真人盲测

## 验证

```
STY-1 pass
CI：222 文件
pass 1325 / fail 0 / skip 5
```

## v69 语料入口

新增：

- `learnStyleFromBili`：公开评论 → 风格画像
- `learnStyleFromTieba`：公开帖文本 → 风格画像
- API：`styleLearnFrom`

测试：

```
SC-1 pass
```

## v69 用户反馈

新增 `style_feedback`：

- `too_long` / `too_short`
- `too_service`
- `too_many_lists`
- `too_cold` / `too_warm`
- `like`

注入：

```
【最近的调整】别客服腔；短一点。
```

API：

```
styleFeedback
styleFeedbackList
```

测试：SF-1 pass。

## v69 防漂移

`styleDrift` 取特征最大偏移。

如果已有画像样本 ≥3 且漂移 > 0.65：

```
learnStyle → ok:false, reason:'style_drift'
```

不会直接覆盖原风格。

测试：STY-1 pass。

## v69 画像 UI 与盲测包

- 卡片详情 → 更多 → 设置：风格画像
- 从她的回复学习
- `scripts/blind-pack.mjs` 生成 12 场景盲测包

## v69 置信度

风格画像新增 `confidence`：

```
min(1, samples / 20)
```

慢更新后按总样本重算。
