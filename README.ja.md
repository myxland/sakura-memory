# dsh-mind

[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

**DSH の人物カードに、長期記憶・人格状態・関係・ルームを与えるローカルファーストなプラグイン。**

`dsh-mind` は汎用ベクトル DB でも、「会話ログをプロンプトに詰めるだけ」のラッパーでもありません。  
長期の関係性を、監査可能なパイプラインとして扱います。

```text
生の会話（L0）
  → セグメント / 記憶（L1.5 / L-Sem）
  → 出典付きメンタル状態
  → ターン単位の選択（状態 + エピソード）
  → 根拠チェック
  → 自然な返答
  → SMR 評価
```

現在は **DSH クライアントプラグイン**であり、単体アプリではありません。  
未リリースで、最新実装のみを維持します。

---

## 目次

- [なぜ作るか](#なぜ作るか)
- [機能](#機能)
- [アーキテクチャ](#アーキテクチャ)
- [記憶とメンタル状態](#記憶とメンタル状態)
- [人物・関係・ルーム](#人物関係ルーム)
- [実モデル SMR](#実モデル-smr)
- [クイックスタート](#クイックスタート)
- [テスト](#テスト)
- [データとセキュリティ](#データとセキュリティ)
- [研究参考と差分](#研究参考と差分)
- [制限](#制限)
- [ドキュメント](#ドキュメント)
- [License](#license)

---

## なぜ作るか

多くの AI 記憶システムが解く問題：

```text
過去に何を言ったか → 検索 → コンテキストに入れる
```

長期のキャラクター対話には、さらに次が必要です。

```text
その記憶は、今の態度になっているか
今は近づくべきか、距離を保つべきか
未完了の話題を今出すべきか
返答は原話に支えられているか
```

`dsh-mind` の中心は「もっと保存する」ことではありません。

```text
イベントが真実の源
状態は投影
選択はポリシー
返答は出典に戻れる
評価は「使えるか」を見る
```

---

## 機能

### イベントソーシング型の長期記憶

- 月別 L0 SQLite シャード、原話を保持
- `arc:<ulid>` ポインタ
- FTS5 検索
- L1.5 セグメント：位置特定のみ、要約しない
- L-Sem 記憶：事実・好み・出来事・出典
- 削除・撤回・墓碑・容量・ヘルスチェック
- バックアップ/復元。削除済みシャードは復活させない

### メンタル状態の投影

12 の汎用スロット：

```text
character.identity / principles / current_state
user.profile / preferences / current_needs / sensitivities
relationship.trust / commitments / conflicts
shared.open_loops / significant_events
```

6 のグループスロット：

```text
group.roles / shared_events / alliances
group.open_loops / commitments / rules
```

各状態は次を持ちます。

```text
source_refs
confidence
epistemic: observed | inferred
visibility
valid_from / valid_to
status: active | superseded
```

状態は第二の真実ではありません。

```text
イベント/原話 → 状態の投影
状態は変えられるが、原話は変えない
推論は inferred と明示
出典のない状態はプロンプトに入れない
```

### ターン単位の選択

「記憶を全部入れる」のではありません。

```text
場面 + 発話 + 関係 + 状態 + 候補エピソード
→ 最大 2 状態
→ 最大 2 エピソード
→ 文字予算
→ 根拠チェック
→ dropped 理由
→ trace
```

分類：

```text
required / supportive / irrelevant
```

### 自動 consolidation

```text
captureAutoFacts
→ consolidateAutoFacts
→ person_facts / person_preferences / person_episodes
→ ensureMentalStates
```

増分ルール：

```text
ソース署名が同じ → スキップ
変わった → 影響を受けた状態だけ更新
古い状態 → superseded
```

### 記憶の統合と関連

- 同一内容の記憶を統合
- 重複は `archived + superseded`
- `memory_links` で関連付け
- 既存の記憶グラフに関連辺を表示
- 同じ出来事が複数枠を占有しない

### 人物・関係・表現

- 人物カード：identity / principles / voice / reactions / world / routine
- 人格因果链と根拠
- 特質候補：承認/コミット/ロールバック
- 関係段階と repair
- 場面 register
- ターン計画：話す/黙る/長さ/質問/締め
- 感情の真正性
- スタイル進化
- 生活感と記憶コールバック
- BDI 要約：信念/欲求/未完了の約束。「未確認」と明示

### ルームとグループ

- 複数カードの同時会話
- 指名/配信
- 公開/非公開（ユーザー画面では `***`）
- オフライン pending
- 自動リレー、クールダウン、ラウンド上限
- ルームメッセージを L0 に保存
- グループ役割/私的互動を根拠から投影
- 可視性でグループ状態をフィルタ

### チャンネル

- Bilibili 匿名読み取り
- 貼吧（Tieba）スレ読み取り/日報。返信は BDUSS と外出設定が必要
- QQ / NapCat OneBot v11：送信、ネイティブ受信、HMAC-SHA1、許可リスト
- WeChat / Douyin：読み取りまたは下書きのみ
- レビュー、AI 表示、レート制限

### ケイパビリティセンター

`詳細設定 → プラグイン → ケイパビリティセンター`：

- Runtime / SQLite / データディレクトリ / KEK
- ローカル BGE / onnxruntime / オンライン embedding
- Playwright / Edge / 貼吧ログイン
- QQ/NapCat / 許可リスト / WeChat / Douyin
- L0 アーカイブ / 容量 / アンカー / バックアップ
- 書き込みロック / 読み取り専用 / 起動整合性

検出と案内のみ。無断インストールはしません。

### 実モデル SMR

単ターン：

```text
deepseek-flash が生成
deepseek-v4-pro が独立評価
20/20
```

マルチターン：

```text
5 シナリオ × 2 ターン
deepseek-flash が生成
deepseek-v4-pro が独立評価
5/5
```

対象：

```text
約束 / 未完了の話題 / 信頼 / 境界 / 現在の欲求
```

> SMR は工学上の受け入れテストであり、人間の盲測や公開ベンチマークの再現ではありません。

---

## アーキテクチャ

### コンポーネント概要

```mermaid
flowchart TB
    U["ユーザー / DSH セッション"] --> H["DSH ホスト"]
    H --> A["dsh-mind アダプタ<br/>routes / tools / prompt"]
    A --> C["共有コア"]
    C --> L0["L0 原話イベント<br/>月別シャード + arc"]
    C --> M["L-Sem 記憶<br/>FTS / ベクトル / セグメント"]
    C --> P["人格 / 関係 / 場面 / ターン"]
    C --> S["メンタル状態<br/>12 汎用 + 6 グループ"]
    L0 --> M
    M --> SEL["ターン選択器<br/>状態 2 + 原話 2"]
    S --> SEL
    SEL --> E["根拠チェック<br/>出典 / 支持 / 可視性"]
    E --> G["返答生成"]
```

### 1 ターンの流れ

```mermaid
sequenceDiagram
    participant U as ユーザー
    participant H as DSH ホスト
    participant M as dsh-mind
    participant L as L0 / arc
    participant S as 状態 / 選択器
    participant G as モデル

    U->>H: メッセージ
    H->>M: セッションイベント
    M->>L: 原話 + arc を保存
    M->>M: 事実/好み/出来事を抽出
    M->>S: 状態を増分投影
    M->>S: 状態 + 原話を選択
    S-->>M: 選択結果 + trace + 根拠
    M->>G: 場面/関係/状態/根拠
    G-->>U: 返答
```

### 状態選択とブロック

```mermaid
flowchart LR
    Q["現在の発話 + 場面"] --> F["可視性 / 関連性でフィルタ"]
    F --> R["状態をランキング"]
    R --> B["予算: 状態 2 + 原話 2"]
    B --> V["根拠チェック"]
    V -->|通過| P["プロンプトへ"]
    V -->|不通過| D["破棄 / フォールバック"]
```



```text
DSH ホスト
  セッション / モデル / ツール / クライアント slots / ルート
        │
dsh-mind アダプタ
  lib/index.js  routes / tools / prompt
  client.js     React クライアント bundle
        │
共有コア
  L0 / arc / 月別シャード / 墓碑
  L1.5 セグメント / L-Sem 記憶 / FTS / ベクトル
  人格 / 関係 / 感情 / 場面 / ターン計画
  メンタル状態 / 選択器 / 根拠チェック
  ルーム / チャンネル / レビュー / バックアップ / 診断
```

主なデータフロー：

```text
ユーザー発話
  → L0 に保存（arc）
  → 事実/好み/出来事の自動抽出
  → person 層
  → 状態の増分投影
  → 状態 2 + 原話 2 を選択
  → 根拠チェック
  → 場面/ターン/関係の制約
  → 生成
```

---

## 記憶とメンタル状態

| 層 | 内容 | 役割 |
|---|---|---|
| L0 | 原話/イベント | 真実の源 |
| L1.5 | セグメント | 位置特定、要約なし |
| L-Sem | 事実/好み/出来事/記憶 | 出典付きで検索 |
| L-Self | 感情/関係/約束/修復 | 自己と関係の状態 |
| L-Persona | 人格/原則/口調 | 安定した人格 |
| L-Presence | 在席/自発/リマインダー | 生活感 |
| L-Port | バックアップ/復元/診断 | 移植性 |

別の記憶ストアを作らない理由：

```text
原話/イベント = 真実
記憶/セグメント/状態 = 投影
```

状態は期限切れ、superseded、撤回があり得ます。  
原話を上書きすることはありません。

---

## 人物・関係・ルーム

### 人物カード

1 枚のカード = 1 つの長期人格。使い捨てプロンプトではありません。

```text
identity / principles / boundaries
voice / reactions / dialogue examples
world / routine
relational distance
```

各カードは独自のデータディレクトリ、DB、アーカイブ、書き込みロックを持ちます。

### 関係

- 関係段階
- 信頼と距離
- 約束
- 衝突と修復
- 記憶コールバック
- 感情の真正性

### ルーム

ルームは配信と回収のみ：

```text
各カードは自分の文脈/記憶を使う
ユーザーには公開メッセージ
非公開は ***
ルームメッセージは L0 へ
グループ状態は公開メッセージから投影
```

---

## 実モデル SMR

単ターン：

```text
op: smrEval
model: deepseek-flash
judge: deepseek-flash
```

現在：

```text
20 / 20
```

マルチターン：

```text
op: smrMultiEval
model: deepseek-flash
judge: deepseek-v4-pro
```

現在：

```text
5 / 5
```

正直な境界：

```text
SMR シナリオは工学用フィクスチャ
judge はモデル判断
人間の盲測は未実施
公開ベンチマークのデータセット再現は未実施
```

---

## クイックスタート

### 必要環境

```text
Node >= 22
DSH ホスト
任意: onnxruntime-node / playwright-core
```

実行時依存：

```json
"dependencies": {}
```

### DSH bundle として

`dsh.profile.bundles` に `dsh-mind` を追加、または：

```bash
dsh --profile <name> --patch ./cordis.patch.yml
```

### ローカル確認

```bash
npm run check
npm run test:l1
npm run ci
```

### CLI セルフチェック

```bash
node lib/cli.js status
node lib/cli.js selfcheck
node lib/cli.js backup
```

### データディレクトリ

```text
~/.dsh-mind/
  mind.db
  cards/<id>/data/mind.db
  archive/YYYY-MM.db
  archive/catalog.db
  memes.db
```

---

## テスト

現在のベースライン：

```text
349 files
pass 1469 / fail 0 / skip 5
```

主な対象：

```text
L0 / L1.5 / 記憶検索/統合/関連
人物カード / ルーム / 関係
人格因果链 / 特質候補 / 場面 / ターン
感情 / 修復 / 約束 / 日記
メンタル状態 / 選択 / 根拠チェック
単/マルチターン SMR
バックアップ / 復元 / 削除 / 容量 / セキュリティ
```

主要テスト：

```text
test/accept/mental-state-*.mjs
test/accept/smr-*.mjs
test/accept/room-archive.mjs
test/accept/memory-consolidate.mjs
test/accept/memory-graph.mjs
test/accept/qq-adapter-guard.mjs
test/accept/card-core-audit.mjs
```

---

## データとセキュリティ

- L0 の本文は平文。ディスク暗号化とディレクトリ権限に依存
- バックアップは既定で暗号化しない
- L1 外部アンカーは明示設定が必要。未設定の復元はブロック
- 状態/記憶に可視性。非公開メッセージはグループ状態に入らない
- 削除/撤回は墓碑。復活させない
- 機密フィールドは KEK で暗号化可能
- token / BDUSS / API key をコミットしない
- 実行時依存なし。任意機能は個別インストール

---

## 研究参考と差分

以下の問題意識と一部機構を参考にしています。  
**参考はコード再実装でも、データセット/学習済み重みの使用でもありません。**

### 主要参考

- **MindMem / *We Are What We Remember***  
  [arXiv:2611.16223](https://arxiv.org/abs/2611.16223)  
  [jiazhicheng7-ctrl/MindMem](https://github.com/jiazhicheng7-ctrl/MindMem)  
  参考：非同期 consolidation、source-linked states、ターン選択、SMR。  
  差分：40 スロットをそのまま採用しない。12+6。専用 reasoner は学習しない。状態はイベントソーシングの上に置く。

- **MemGPT** — [arXiv:2310.08560](https://arxiv.org/abs/2310.08560)  
  階層メモリ/ワーキングセット。モデルによる自己編集はしない。

- **Mem0** — [arXiv:2504.19413](https://arxiv.org/abs/2504.19413)  
  抽出、統合、重複排除、グラフ関係。外部記憶 API ではない。

- **A-Mem** — [arXiv:2502.12110](https://arxiv.org/abs/2502.12110)  
  記憶間の明示的リンク。リンクは投影であり真実ではない。

- **SimpleMem** — [arXiv:2601.02553](https://arxiv.org/abs/2601.02553)  
  圧縮と意図検索。原話は保持。

- **MemGuide** — [AAAI 2026](https://dl.acm.org/doi/abs/10.1609/aaai.v40i36.40313)  
  意図整合と欠落スロット。

- **MapDia** — [arXiv:2503.05150](https://arxiv.org/abs/2503.05150)  
  話題再提示のタイミング。低優先度ヒントのみ。

- **Self-RAG** — [arXiv:2310.11511](https://arxiv.org/abs/2310.11511)  
  検索後の自己チェック。出典/支持の確認であり、無限自己反省ではない。

- **DualMem / RoleMemo** — [arXiv:2605.25693](https://arxiv.org/abs/2605.25693)  
  事実と人格条件付き解釈の分離。observed/inferred と source_refs で実装。

- **ToMAgent** — [arXiv:2501.15355](https://arxiv.org/abs/2501.15355)  
  相手の心理状態。BDI は未確認の要約で、診断ではない。

- **PsyProbe** — ユーザー状態と情報ギャップ。伴走のみで心理療法ではない。

### 評価参考

- **MemUse** — [arXiv:2608.24189](https://arxiv.org/abs/2608.24189)
- **LoCoMo-Plus** — [arXiv:2602.10715](https://arxiv.org/abs/2602.10715)
- **MADial-Bench** — [NAACL 2025](https://aclanthology.org/2025.naacl-long.499.pdf)
- **StratMem-Bench** — [arXiv:2604.26243](https://arxiv.org/abs/2604.26243)
- **EverMemBench** — [arXiv:2602.01313](https://arxiv.org/abs/2602.01313)

---

## 類似システムとの差分

| 観点 | 汎用記憶システム | dsh-mind |
|---|---|---|
| 目的 | 事実想起、質問応答 | 長期の人物関係と現在の表現 |
| 真実 | 要約/ベクトル中心 | イベント/原話 |
| 状態 | 事実集合 | 出典・可視性・時間を持つ投影 |
| 人格 | 通常なし | カード/原則/口調/関係 |
| ルーム | 通常なし | 複数カード配信 + グループ状態 |
| 監査 | 弱い | arc + source_refs + trace |
| 評価 | DQA/検索中心 | DQA + SMR（知る vs 使う） |

核心：

```text
1. 記憶量ではなく、実行可能で追跡可能な状態
2. 類似だけでなく、選択 + 根拠 + 予算
3. 汎用 API ではなく、人物/関係/ルーム優先
4. 検索だけでなく、マルチターン SMR
```

正直な制限：

```text
公開ベンチマーク首位ではない
MemReal-Bench の再現ではない
人間の盲測は未実施
実 L2 は未デプロイ
実チャンネルは外部資格情報が必要
```

---

## 制限

実装済み：

```text
L0 / L1.5 / L-Sem / L-Self / L-Persona / L-Presence
イベントソーシング、ポインタ、墓碑、バックアップ/復元
12+6 メンタル状態、選択器、根拠チェック
自動 consolidation、記憶統合/関連
人物、関係、場面、ターン、修復、日記
ルーム、グループ状態、チャンネル
単/マルチターン SMR
```

未完了/外部：

```text
人間の盲測
QQ グループ許可
公式 QQ Bot（AppID/AppSecret + adapter）
Douyin 実アカウント
実チャンネル連携
L2 オンライン調整サービス
```

---

## ドキュメント

- [使用手册（中国語）](docs/使用手册.md)
- [全体設計 v4.0（中国語）](docs/心智系统-总体设计-v4.0.md)
- [メンタル状態計画（中国語）](docs/心智状态与记忆选择-实施计划.md)
- [チャンネル（中国語）](docs/频道.md)
- [コンテキスト方針（中国語）](docs/上下文策略.md)
- [記憶規律（中国語）](docs/记忆纪律.md)
- [脅威モデル（中国語）](docs/威胁模型.md)
- [テスト計画（中国語）](docs/测试计划.md)
- [TODO（中国語）](docs/待办.md)

---

## License

MIT。[LICENSE](LICENSE) を参照。

`cards/` のサンプル人物カードはデモ用です。公開配布・商用前にキャラクター IP とライセンスを確認してください。
