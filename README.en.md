# sakura-memory

[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white)](#getting-started)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen)](#getting-started)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> A local long-term memory and mental-state plugin for DSH character cards: she remembers what happened between you, and knows when to speak up and when to step back.

sakura-memory is not a retrieval layer that stuffs old messages back into context. It is a layered memory and persona runtime for long-running character dialogue. Raw conversation is the single source of truth; facts, relationships, mood, and present state are traceable projections. On every turn it decides whether a memory should be used, whether there is evidence, and only then what to say and how to say it.

| Item | Status |
|---|---|
| Version | 4.0.0 |
| Runtime | Node.js >= 22 · DSH host |
| Runtime dependencies | None (`"dependencies": {}`, Node built-ins only) |
| Data model | Local-first: SQLite primary store + append-only event stream |
| License | MIT |
| Stage | Engineering preview; local acceptance passing, live channels and human blind tests pending external inputs |

---

## Why sakura-memory

Most AI memory does one job: find relevant text and put it back into context. In a long relationship, finding it is only the first step. The character still has to judge:

- whether this is a good moment to bring it up;
- whether mentioning it would cross a boundary;
- whether to come closer or give the other person space;
- whether the line sounds like something she would actually say.

So this project adds one more step: **remember first, judge next, and only then decide whether to speak.**

| Common memory setup | sakura-memory |
|---|---|
| Centered on fact retrieval | Centered on long-term relationships, persona consistency, and present expression |
| Retrieve whenever similarity is high | Check relevance and boundaries first, then choose a state and a raw source |
| Memories are summaries or vectors | Raw conversation is the root; memories and states are rebuildable projections |
| Usually no persona or relationship model | Character cards, relationship stages, promises, conflict, and repair |
| Usually single-session | Multi-card rooms with public and private messages |
| Mostly tested on direct Q&A | Tested on both knowing and using a memory naturally |

---

## Capabilities

### Layered, traceable memory

- **Raw archive**: conversation text and attachment references live in an external payload store; event rows keep metadata only.
- **Semantic memory**: facts, preferences, events, promises, and relationship episodes live in a SQLite primary store with keyword and optional vector recall.
- **Event source of truth**: L-Self uses an append-only event stream, rotates segments into `events.d/` by size, and keeps a sha256 segment manifest.
- **Rebuildable projections**: event indexes, state cards, and recall results can be replayed from the event stream.

### Stable persona and boundaries

- Character cards hold identity, voice, principles, boundaries, and relationship settings.
- Supports persona constitution, values, traits, rules, and beliefs; changes go through the `self.propose` / `self.commit` approval flow, with unified growth candidates, risk screening, explanations, version rollback, and periodic growth review whose automatic low/medium-risk policies are opt-in and never cover high-risk changes.
- Prompting uses a **stable prefix + dynamic tail**: persona and rules stay stable while state and memory packs update per turn, instead of putting persona text in the middle of the system prompt.

### Relationships, mood, and daily life

- Relationship stages, trust and distance, promises, unresolved conflict, and open loops all leave state.
- Mood, energy, social battery, and current needs shape each turn's expression.
- Replies can be traced back to source events and current evidence, reducing unsupported fills.

### Proactive presence with consent

- Supports schedules, energy, daily/weekly quotas, hot windows, and backoff after repeated non-responses.
- Proactive speech is off by default; she asks first and only enables it after the user agrees. A decline stops re-asking.
- One sentence triggers an emergency stop; in-flight delivery has its own audit trail and `pending_sync` semantics.
- When the host provides a model and session delivery, the automatic loop uses the host `llm` + `sessionController` by default.

### Multi-card rooms and channels

- Several character cards can share a room with addressing, yielding, public/private messages, and isolated per-card data directories.
- Channel adapters and review configuration for Bilibili, Tieba, QQ, WeChat, and Douyin; external credentials and real accounts never enter the repository.
- Panels for character cards, rooms, mood, relationships, memory, learning, and a capability center.

### Local-first and recoverable

- Data stays on the local machine by default; external capabilities are optional.
- Delete, withdraw, and reauthorize are modeled separately; ledger tombstones prevent deleted content from returning during restore.
- Backups include a unified manifest and cut points, with L0/L1/L2 freshness sources; an embedded L2 service can push ledger heads and orchestrate restore.
- KEK and digest keys live outside the data directory, never enter backups, and are never committed;
- Background jobs are scheduled through a persistent SQLite queue, so channel drain, L2 sync, memory repair scans, and growth review survive restarts; key operations expose in-process counters and timings, and memory quality reports return counts without memory text; negative feedback feeds a reviewable repair queue where automatic archiving is off by default and physical deletion requires confirmation.

---

## Architecture

### Layered view

```mermaid
flowchart TB
    subgraph HOST["DSH Host"]
        S["Sessions / Character Cards"]
        U["Mind Center UI"]
    end

    subgraph PLUGIN["sakura-memory"]
        API["Internal Methods · HTTP Routes · Agent Tools"]
        SEM["L-Sem Semantic Memory<br/>SQLite · FTS5 · optional vectors"]
        SELF["L-Self Event Stream<br/>raw talk · audit · segments"]
        PERSONA["L-Persona<br/>cards · rules · boundaries"]
        PRESENCE["L-Presence<br/>schedule · energy · consent"]
        PORT["L-Port<br/>backup · restore · self-check"]
    end

    S --> API
    U --> API
    API --> SEM
    API --> SELF
    API --> PERSONA
    API --> PRESENCE
    API --> PORT
    SEM -. rebuildable projection .-> SELF
```

| Layer | Responsibility |
|---|---|
| **L-Sem** | Semantic memory: facts, preferences, events, recall ranking, consolidation, and relations |
| **L-Self** | Self memory: append-only event source, audit, mood/relationship/promise projections |
| **L-Persona** | Persona and boundaries: character cards, constitution, values, rules, traits, and style |
| **L-Presence** | Proactive presence: schedule, energy, quota, hot window, and consent flow |
| **L-Port** | Lifecycle: backup, restore, migration, self-check, diagnostics, and freshness verification |
| **L-Card** | Cards and rooms: isolated per-card data, session binding, and multi-card collaboration |

### What happens in one turn

```mermaid
sequenceDiagram
    participant U as User
    participant P as sakura-memory
    participant M as Model

    U->>P: message
    P->>P: capture raw talk / update relationship and state
    P->>P: recall candidates and filter boundaries
    P->>P: check evidence and assemble context
    P->>M: stable persona prefix + dynamic memory tail
    M-->>U: her reply
```

---

## Getting Started

### Requirements

| Dependency | Requirement |
|---|---|
| Node.js | >= 22 |
| DSH | Host plugin environment |
| Optional | Local embedding model (BGE) or online embedding; Playwright (UI acceptance) |

Runtime dependencies stay empty:

```json
"dependencies": {}
```

### Install as a DSH plugin

Add `sakura-memory` to `dsh.profile.bundles`, or start with a patch:

```bash
dsh --profile <name> --patch ./cordis.patch.yml
```

For a local linked install, make sure:

- the package name in `package.json` is `sakura-memory`;
- `node_modules/sakura-memory` points to the repository root;
- after changing host code, fully quit and restart DSH; refreshing the page does not load new host code.

### Local checks

```bash
npm run check      # syntax and file checks
npm run test:l1    # L1 acceptance tests
npm run ci         # full CI (docs, contract, inventory, and tests)
```

Current baseline:

```text
357 files / pass 1511 / fail 0 / skip 10
```

`e2e-live` is skipped without a CDP page and `redteam-live` without real model credentials; skipped items do not count as passes.

### CLI self-check

```bash
node lib/cli.js status
node lib/cli.js selfcheck
node lib/cli.js backup
```

### Inside DSH

```text
DSH → Mind Center
  → Character Cards (quick create with a name and one line; use the guide for full setup)
  → Rooms
  → Relationships / Mood / Memory
  → Learning / Channels / Review
  → Advanced → Plugins → Capability Center / Mental State
```

---

## Data and Privacy

Default data directory: `~/.dsh-mind/`

```text
~/.dsh-mind/
  mind.db                   L-Sem primary database
  events.jsonl              active event segment (L-Self source of truth)
  events.d/                 sealed event segments and sha256 manifest
  cards/                    character cards and isolated per-card data
  backups/                  backup and restore packages
  payloads/                 externalized message payloads
  migration-backups/        pre-migration cold backups
```

- **Text separated from metadata**: event rows do not store message text; payloads live in the payload store and are decrypted and verified on demand.
- **Delete vs. withdraw**: `delete`, `withdraw`, and `reauthorize` each have ledger records; restore replays tombstones.
- **Verifiable backups**: the manifest records event sequence, commit watermark, ledger heads, file hashes, and freshness tier.
- **Key isolation**: KEK and digest keys live outside the data directory and are never carried in backups.
- **Repository hygiene**: API keys, BDUSS, tokens, real chat content, and character cards do not enter the repository.

See [Memory Discipline](docs/记忆纪律.md), [Threat Model](docs/威胁模型.md), and the [Usage Guide](docs/使用手册.md) for details.

---

## Status and Boundaries

### Available now

- Character cards: create, guide, templates, edit, bind, import/export;
- Long-term memory: raw archive, fact/preference/event extraction, recall, consolidation, relations, delete propagation;
- Relationships and mood: relationship stages, promises, repair, open loops, mood and state projections;
- Persona and self-change: stable prefix injection, persona rules, self-proposal and approval;
- Observability and growth governance: persistent background jobs, runtime metrics, memory quality feedback and reports, growth candidate explanations and version rollback;
- Proactive presence: schedule and quotas, consent ask, emergency stop, automatic host loop;
- Multi-card rooms and channel adapters: addressing, yielding, public/private, channel review;
- Reliability and security: backup/restore, L0/L1/L2 freshness, event segment verification, self-check and diagnostics.

### Engineering acceptance

These are local engineering acceptance results, not public leaderboard scores or a substitute for human blind testing:

| Check | Result | Note |
|---|---|---|
| Single-turn SMR scenarios | 20 / 20 | Selection-level: right state selected, sources traceable, budget respected |
| Multi-turn SMR scenarios | 5 / 5 | 5 two-turn scenarios |
| Full CI | 357 files, pass 1511 / fail 0 / skip 10 | Environment-gated items skipped separately |

### Not yet

- Standalone desktop or mobile app (currently a DSH plugin);
- Public benchmark ranking and human blind tests;
- Live L2 coordination service deployment;
- Live account integration for every channel out of the box.

### External inputs needed

```text
QQ group message authorization
Official QQ Bot AppID / AppSecret
Real Douyin account
Tieba BDUSS
Live channel peers and credentials
Human blind-test ratings
```

---

## References and Acknowledgements

The following papers and projects informed this design. The code does not reproduce them and does not use their datasets or trained weights.

### Persona, relationships, and state

| Work | Influence |
|---|---|
| [MindMem / We Are What We Remember](https://arxiv.org/abs/2611.16223) · [project](https://github.com/jiazhicheng7-ctrl/MindMem) | Memory as mental states of the character, user, and relationship, not a pile of facts |
| [ToMAgent](https://arxiv.org/abs/2501.15355) | The other person has beliefs, desires, and intentions; do not answer only from surface text |
| [DualMem / RoleMemo](https://arxiv.org/abs/2605.25693) | Separate facts from persona-conditioned interpretation; inference is not fact |
| PsyProbe | User state and information gaps; used for companionship, not diagnosis |

### Long-term memory, retrieval, and compression

| Work | Influence |
|---|---|
| [MemGPT](https://arxiv.org/abs/2310.08560) | Tiered memory and working sets |
| [Mem0](https://arxiv.org/abs/2504.19413) | Extraction, consolidation, deduplication, and relations |
| [A-MEM](https://arxiv.org/abs/2502.12110) | Linked memories; new memories change how old ones are understood |
| [SimpleMem](https://arxiv.org/abs/2601.02553) | Compression and intent-aware retrieval |
| [MemGuide](https://dl.acm.org/doi/abs/10.1609/aaai.v40i36.40313) | Align with intent before filling missing information |
| [MapDia](https://arxiv.org/abs/2503.05150) | When to bring an old topic back |
| [Self-RAG](https://arxiv.org/abs/2310.11511) | Check evidence after retrieval; a hit is not proof |

### Evaluation and benchmarks

| Work | Influence |
|---|---|
| [MemUse](https://arxiv.org/abs/2608.24189) | Memory must work in natural dialogue, not just answer questions |
| [LoCoMo-Plus](https://arxiv.org/abs/2602.10715) | Implicit constraints and cue-triggered recall |
| [MADial-Bench](https://aclanthology.org/2025.naacl-long.499.pdf) | Emotional support, closeness, and memory injection |
| [StratMem-Bench](https://arxiv.org/abs/2604.26243) | Distinguish required, supportive, and irrelevant memories |
| [EverMemBench](https://arxiv.org/abs/2602.01313) | Long-term memory in multi-person chat |

---

## Docs

| Document | Contents |
|---|---|
| [Usage Guide (Chinese)](docs/使用手册.md) | Install, entry points, features, troubleshooting |
| [Design v4.0 (Chinese)](docs/心智系统-总体设计-v4.0.md) | Layered architecture, state machines, acceptance spec |
| [Handover (Chinese)](docs/交接.md) | Current state, code map, first-hour checklist |
| [Memory Discipline (Chinese)](docs/记忆纪律.md) | Memory protection, review, and forgetting |
| [Context Policy (Chinese)](docs/上下文策略.md) | Recall, compression, and natural chat |
| [Threat Model (Chinese)](docs/威胁模型.md) | Local security boundaries and trust assumptions |
| [Channels (Chinese)](docs/频道.md) | Channel adapters and integration boundaries |
| [Test Plan (Chinese)](docs/测试计划.md) | Test layers, baseline, and what cannot be automated |
| [TODO (Chinese)](docs/待办.md) | Current TODOs and external dependencies |

---

## License

MIT © 风中幻铃. See [LICENSE](LICENSE).
