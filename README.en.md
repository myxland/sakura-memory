# dsh-mind

[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

**A local-first memory, persona, and relationship layer for DSH character cards.**

`dsh-mind` is not another vector database and not a prompt wrapper that stuffs chat logs into context.  
It treats long-term companionship as an auditable pipeline:

```text
raw dialogue (L0)
  → segments / memories (L1.5 / L-Sem)
  → source-linked mental states
  → turn-level selection (states + episodes)
  → evidence check
  → natural reply
  → SMR evaluation
```

The project is currently a **DSH client plugin**, not a standalone app.  
It is pre-release; only the latest implementation is maintained.

---

## Contents

- [Why](#why)
- [Capabilities](#capabilities)
- [Architecture](#architecture)
- [Memory and mental state](#memory-and-mental-state)
- [Persona, relationships, rooms](#persona-relationships-rooms)
- [Real-model SMR](#real-model-smr)
- [Quick start](#quick-start)
- [Testing](#testing)
- [Data and security](#data-and-security)
- [Research references and differences](#research-references-and-differences)
- [Limitations](#limitations)
- [Docs](#docs)
- [License](#license)

---

## Why

Most AI memory systems solve:

```text
what was said → retrieve it → put it in context
```

Long-term character dialogue needs more:

```text
Did the memory become a present attitude?
Should she move closer or keep distance?
Is this the right moment to bring up an unfinished topic?
Is the reply supported by source evidence?
```

The core of `dsh-mind` is not “store more”:

```text
events are the source of truth
states are projections
selection is a policy
replies must be traceable
evaluation measures use, not only recall
```

---

## Capabilities

### Event-sourced long-term memory

- Monthly L0 SQLite shards with raw dialogue
- `arc:<ulid>` pointers for traceability
- FTS5 retrieval
- L1.5 segments: time/turn based grouping, no summaries
- L-Sem memories: facts, preferences, events, provenance
- Delete, withdraw, tombstones, capacity and health checks
- Backup/restore without reviving deleted shards

### Mental-state projection

12 universal slots:

```text
character.identity / principles / current_state
user.profile / preferences / current_needs / sensitivities
relationship.trust / commitments / conflicts
shared.open_loops / significant_events
```

6 group slots:

```text
group.roles / shared_events / alliances
group.open_loops / commitments / rules
```

Each state carries:

```text
source_refs
confidence
epistemic: observed | inferred
visibility
valid_from / valid_to
status: active | superseded
```

States are not a second truth:

```text
events/raw dialogue → state projection
states may change; raw text may not
inferences must be marked inferred
states without sources never enter the prompt
```

### Turn-level selection

Not “inject every memory”:

```text
scene + query + relationship + states + candidate episodes
→ at most 2 states
→ at most 2 episodes
→ character budget
→ evidence check
→ dropped reasons
→ trace
```

States are classified as:

```text
required / supportive / irrelevant
```

### Automatic consolidation

Chat messages flow through:

```text
captureAutoFacts
→ consolidateAutoFacts
→ person_facts / person_preferences / person_episodes
→ ensureMentalStates
```

Incremental rules:

```text
source signature unchanged → skip
source changed → update only affected states
old state → superseded
```

### Memory merge and links

- Merge duplicate memories
- Mark duplicates `archived + superseded`
- `memory_links` edges
- Existing memory graph displays link edges
- Prevent one event from taking several memory slots

### Persona, relationships, expression

- Character cards: identity, principles, voice, reactions, world, routine
- Persona causality with evidence
- Trait candidates: admit/commit/rollback
- Relationship stages and repair
- Scene register
- Turn plan: speak/silence/length/question/close
- Emotional authenticity
- Style evolution
- Life moments and callbacks
- BDI brief: beliefs/needs/open commitments, marked unconfirmed

### Rooms and groups

- Multiple cards in one room
- Addressing / delivery
- Public/private (`***` in the user view)
- Offline pending
- Auto relay, cooldown, round caps
- Room messages archived to L0
- Group roles/private interactions projected from evidence
- Group states filtered by visibility

### Channels

- Bilibili anonymous read-only
- Tieba read threads/daily digest; replies require BDUSS and outing settings
- QQ / NapCat OneBot v11: outbound, native inbound, HMAC-SHA1, allowlist
- WeChat / Douyin: read-only or draft adapters only
- Review, AI labeling, rate limits

### Capability center

`Advanced → Plugins → Capability Center`:

- Runtime / SQLite / data dir / KEK
- Local BGE / onnxruntime / online embedding
- Playwright / Edge / Tieba login
- QQ/NapCat / allowlist / WeChat / Douyin
- L0 archive / capacity / anchor / backup
- Write lock / read-only / startup integrity

Detection and guidance only; no silent installs.

### Real-model SMR

Single-turn:

```text
deepseek-flash generates
deepseek-v4-pro independently judges
20/20
```

Multi-turn:

```text
5 scenarios × 2 turns
deepseek-flash generates
deepseek-v4-pro independently judges
5/5
```

Coverage:

```text
commitments / open loops / trust / boundaries / current needs
```

> SMR is engineering acceptance, not human blind evaluation or public benchmark reproduction.

---

## Architecture

### Component overview

```mermaid
flowchart TB
    U["User / DSH session"] --> H["DSH host"]
    H --> A["dsh-mind adapter<br/>routes / tools / prompt"]
    A --> C["Shared core"]
    C --> L0["L0 raw events<br/>monthly shards + arc"]
    C --> M["L-Sem memories<br/>FTS / vectors / segments"]
    C --> P["Persona / relationships<br/>scene / turn plan"]
    C --> S["Mental states<br/>12 universal + 6 group"]
    L0 --> M
    M --> SEL["Turn selector<br/>2 states + 2 episodes"]
    S --> SEL
    SEL --> E["Evidence check<br/>source / support / visibility"]
    E --> G["Reply generation"]
```

### One chat turn

```mermaid
sequenceDiagram
    participant U as User
    participant H as DSH host
    participant M as dsh-mind
    participant L as L0 / arc
    participant S as State / selector
    participant G as Model

    U->>H: message
    H->>M: session event
    M->>L: raw text + arc
    M->>M: extract facts/preferences/events
    M->>S: incremental state projection
    M->>S: select states + episodes
    S-->>M: selection + trace + evidence
    M->>G: scene/relationship/state/evidence
    G-->>U: reply
```

### State selection and blocking

```mermaid
flowchart LR
    Q["Query + scene"] --> F["Visibility / relevance filter"]
    F --> R["Rank states"]
    R --> B["Budget: 2 states + 2 episodes"]
    B --> V["Evidence check"]
    V -->|pass| P["Build prompt"]
    V -->|fail| D["Drop / fallback"]
```



```text
DSH host
  sessions / models / tools / client slots / routes
        │
dsh-mind adapter
  lib/index.js  routes / tools / prompt
  client.js     React client bundle
        │
shared core
  L0 / arc / monthly shards / tombstones
  L1.5 segments / L-Sem memories / FTS / vectors
  persona / relationships / emotion / scene / turn plan
  mental states / selector / evidence check
  rooms / channels / review / backup / diagnostics
```

Key data flow:

```text
user message
  → archive L0 (arc)
  → auto fact/preference/event extraction
  → person layer
  → incremental mental-state projection
  → select 2 states + 2 episodes
  → evidence check
  → scene/turn/relationship constraints
  → generation
```

---

## Memory and mental state

| Layer | Content | Role |
|---|---|---|
| L0 | raw dialogue/events | source of truth |
| L1.5 | segments | locating, no summaries |
| L-Sem | facts/preferences/events/memories | retrievable with provenance |
| L-Self | emotion/relationship/commitments/repair | self and relationship state |
| L-Persona | identity/principles/voice | stable persona |
| L-Presence | presence/proactive/reminders | life-like presence |
| L-Port | backup/restore/diagnostics | portability |

Why not another memory store:

```text
raw dialogue/events = truth
memories/segments/states = projections
```

States may expire, be superseded, or be withdrawn.  
They never overwrite raw dialogue.

---

## Persona, relationships, rooms

### Character cards

One card = one long-lived persona, not a one-shot prompt:

```text
identity / principles / boundaries
voice / reactions / dialogue examples
world / routine
relational distance
```

Each card has its own data dir, database, archive, and write lock.

### Relationships

- Relationship stages
- Trust and distance
- Commitments
- Conflicts and repair
- Memory callbacks
- Emotional authenticity

### Rooms

Rooms only relay:

```text
each card keeps its own context/memory
users see public messages
private messages render as ***
room messages enter L0
group states are projected from public messages
```

---

## Real-model SMR

Single-turn:

```text
op: smrEval
model: deepseek-flash
judge: deepseek-flash
```

Current:

```text
20 / 20
```

Multi-turn:

```text
op: smrMultiEval
model: deepseek-flash
judge: deepseek-v4-pro
```

Current:

```text
5 / 5
```

Honest boundaries:

```text
SMR scenarios are engineering fixtures
judge is a model judgment
no human blind test yet
no public benchmark dataset reproduction yet
```

---

## Quick start

### Requirements

```text
Node >= 22
DSH host
optional: onnxruntime-node / playwright-core
```

Runtime dependencies:

```json
"dependencies": {}
```

### As a DSH bundle

Add `dsh-mind` to `dsh.profile.bundles`, or:

```bash
dsh --profile <name> --patch ./cordis.patch.yml
```

### Local checks

```bash
npm run check
npm run test:l1
npm run ci
```

### CLI self-check

```bash
node lib/cli.js status
node lib/cli.js selfcheck
node lib/cli.js backup
```

### Data directory

```text
~/.dsh-mind/
  mind.db
  cards/<id>/data/mind.db
  archive/YYYY-MM.db
  archive/catalog.db
  memes.db
```

---

## Testing

Current baseline:

```text
349 files
pass 1469 / fail 0 / skip 5
```

Coverage includes L0, L1.5, memory recall/merge/links, persona, rooms, relationships, mental states, evidence checks, single/multi-turn SMR, backup/restore, deletion, capacity, and security.

Key tests:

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

## Data and security

- L0 raw text is plaintext; rely on full-disk encryption and directory permissions
- Backups are unencrypted by default
- L1 external anchor must be configured; restore is blocked without it
- States/memories carry visibility; private messages never enter group states
- Deletes/withdrawals use tombstones and are not revived
- Sensitive fields can be encrypted with KEK
- Never commit tokens, BDUSS, or API keys
- No runtime dependencies; optional capabilities are installed separately

---

## Research references and differences

The implementation was informed by the following work.  
**Reference does not mean code reproduction, nor use of datasets or trained weights.**

### Core references

- **MindMem / *We Are What We Remember***  
  Paper: [arXiv:2611.16223](https://arxiv.org/abs/2611.16223)  
  Code/project: [jiazhicheng7-ctrl/MindMem](https://github.com/jiazhicheng7-ctrl/MindMem)  
  Adopted: asynchronous state consolidation, source-linked states, turn-level selection, SMR evaluation.  
  Differences: no wholesale 40-slot schema; 12+6 slots; no trained reasoner; states sit on event-sourced dialogue.

- **MemGPT** — [arXiv:2310.08560](https://arxiv.org/abs/2310.08560)  
  Tiered memory/working-set ideas. No model self-editing memory.

- **Mem0** — [arXiv:2504.19413](https://arxiv.org/abs/2504.19413)  
  Extraction, consolidation, deduplication, graph relations. Not an external memory API.

- **A-Mem** — [arXiv:2502.12110](https://arxiv.org/abs/2502.12110)  
  Explicit links between memories. Links are projections, not truth.

- **SimpleMem** — [arXiv:2601.02553](https://arxiv.org/abs/2601.02553)  
  Compression and intent-aware retrieval. Raw dialogue is preserved.

- **MemGuide** — [AAAI 2026](https://dl.acm.org/doi/abs/10.1609/aaai.v40i36.40313)  
  Intent alignment and missing slots.

- **MapDia** — [arXiv:2503.05150](https://arxiv.org/abs/2503.05150)  
  Topic reintroduction timing; low-priority hint only.

- **Self-RAG** — [arXiv:2310.11511](https://arxiv.org/abs/2310.11511)  
  Retrieval self-check. We check source/support, not infinite self-reflection.

- **DualMem / RoleMemo** — [arXiv:2605.25693](https://arxiv.org/abs/2605.25693)  
  Fact vs persona-conditioned interpretation; implemented via observed/inferred and source_refs.

- **ToMAgent** — [arXiv:2501.15355](https://arxiv.org/abs/2501.15355)  
  Mental-state modeling. BDI is an unconfirmed summary, not diagnosis.

- **PsyProbe** — structured user state and information gaps. Used only for companionship, not therapy.

### Evaluation references

- **MemUse** — [arXiv:2608.24189](https://arxiv.org/abs/2608.24189)
- **LoCoMo-Plus** — [arXiv:2602.10715](https://arxiv.org/abs/2602.10715)
- **MADial-Bench** — [NAACL 2025](https://aclanthology.org/2025.naacl-long.499.pdf)
- **StratMem-Bench** — [arXiv:2604.26243](https://arxiv.org/abs/2604.26243)
- **EverMemBench** — [arXiv:2602.01313](https://arxiv.org/abs/2602.01313)

---

## Differences from similar systems

| Dimension | Generic memory systems | dsh-mind |
|---|---|---|
| Goal | recall facts, answer queries | long-term character relationships and current expression |
| Truth | often summaries/vectors | events/raw dialogue |
| State | fact collection | source-linked, visible, time-scoped projections |
| Persona | usually absent | cards/principles/voice/relationships |
| Rooms | usually absent | multi-card relay + group states |
| Audit | weak | arc pointers + source_refs + traces |
| Evaluation | mostly DQA/recall | DQA + SMR (knowing vs using) |

Core differences:

```text
1. Not more memory; executable, traceable states
2. Not similarity-only; selection + evidence + budget
3. Not a generic API; persona/relationship/rooms first
4. Not recall-only; multi-turn SMR as well
```

Honest limits:

```text
not a public benchmark leader
no MemReal-Bench reproduction
no human blind test
no deployed real L2
real channels require external credentials
```

---

## Limitations

Implemented:

```text
L0 / L1.5 / L-Sem / L-Self / L-Persona / L-Presence
event sourcing, pointers, tombstones, backup/restore
12+6 mental states, selector, evidence checks
automatic consolidation, memory merge/links
persona, relationships, scene, turn plan, repair, journal
rooms, group states, channel adapters
single/multi-turn SMR
```

Not completed / external:

```text
human blind test
QQ group authorization
official QQ Bot (AppID/AppSecret + adapter)
real Douyin account
real channel integration
L2 online coordination service
```

---

## Docs

- [Usage guide (Chinese)](docs/使用手册.md)
- [Design v4.0 (Chinese)](docs/心智系统-总体设计-v4.0.md)
- [Mental state plan (Chinese)](docs/心智状态与记忆选择-实施计划.md)
- [Channels (Chinese)](docs/频道.md)
- [Context policy (Chinese)](docs/上下文策略.md)
- [Memory discipline (Chinese)](docs/记忆纪律.md)
- [Threat model (Chinese)](docs/威胁模型.md)
- [Test plan (Chinese)](docs/测试计划.md)
- [TODO (Chinese)](docs/待办.md)

---

## License

MIT. See [LICENSE](LICENSE).

Sample cards under `cards/` are for demonstration. Check character IP and licensing before public distribution or commercial use.
