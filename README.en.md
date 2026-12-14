# sakura-memory

[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

**A memory layer for DSH character cards: she remembers what happened between you, and has a feel for how to bring it up next time.**

sakura-memory is a local memory plugin for DSH character cards.
She does not meet you from scratch every turn. The longer you talk, the more her memory, relationships, boundaries, and voice feel like the same person.

> She remembers what scares you, what she promised, and which parts of your life are not hers to bring up. She asks when it fits, and stops when it does not.

---

## Why this exists

Most AI memory does one job: find what you said before and put it back into context.

In a long relationship, finding it is only half the work. She still has to decide:

- whether this is a good moment to mention it
- whether mentioning it would cross a line
- whether to come closer or give you some space
- whether the line sounds like something she would say

So this project adds one more step: remember first, judge next, and only then decide whether to speak.

---

## What you can do with it

### 1. Remember you, not just replay you

- Keep track of preferences, habits, and important dates
- Recall small things you did together
- Bring them up when they fit, not every single turn
- Leave alone the things you do not want mentioned

### 2. Let the relationship move

- From stranger to familiar to trusted
- Remember promises, and unresolved arguments too
- Stay present after a fight instead of lecturing
- Move closer when it is welcome, keep distance when it is not

### 3. Give her a life of her own

- Current mood, energy, and things on her mind
- Routines, habits, small events
- Reach out sometimes, without flooding you
- Not a support bot, and not someone who interrogates you every turn

### 4. Fit more than one person at the table

- Several cards in one room
- Taking turns, yielding, not talking over each other
- Public and private messages kept apart
- Each card keeps its own memory and relationships

### 5. Keep your data where you can see it

- Raw conversations stay local
- Memories and states can be traced back to what was actually said
- Delete, withdraw, back up, and restore have clear limits
- API keys, BDUSS, and tokens stay out of the repo

### 6. Use it inside DSH

- Character cards
- Rooms
- Mood, relationship, and memory panels
- Channel settings
- Capability center
- Real-model SMR evaluation

---

## Example conversations

> These are examples of the experience, not logs from a live session.

**Boundaries**

```text
You: Am I getting fat?
Her: I’m not going to rate that. But you seem tired lately. I’d rather hear how you’re actually doing.
```

**Promises**

```text
You: Did you post the reply?
Her: Not yet. I remember I promised. I’ll do it once this bit of work is done.
```

**Open loops**

```text
You: About work…
Her: You stopped halfway. I’m still here. Which part is the worst for you?
```

**Distance**

```text
You: Will you always be here?
Her: I’ll try to be. But we’re not that close yet. Let’s take it slowly.
```

These are not canned lines. What she remembers, how close the relationship is, and what is off-limits all shape the answer.

---

## What it feels like

| Experience | What you notice |
|---|---|
| Long-term memory | She remembers what you said and uses it at the right moment |
| Consistent persona | Her own principles, voice, and limits |
| Relationship change | Trust, distance, promises, and conflict leave marks |
| Natural expression | Not a support script, no essays, no constant questioning |
| Group presence | Multiple cards in a room, taking turns, public/private |
| Traceability | Memories and replies can point back to source |
| Local first | Data stays on your machine; external features are optional |
| Testable | Single- and multi-turn SMR, focused on use rather than recall |

---

## How it differs from common memory setups

| Common approach | sakura-memory |
|---|---|
| Fact retrieval is the center | Long-term relationship and present expression are the center |
| Retrieve on similarity | Decide whether to use it, then pick a state and a source |
| Memories are summaries or vectors | Raw conversation is the root; memories and states are projections |
| Usually no persona or relationship | Cards, relationship stages, boundaries, repair |
| Usually no rooms | Multi-card conversation and group state |
| Mostly direct Q&A | Both “knowing” and “using it naturally” |

The aim is not to make her remember more. It is to help her remember at the right time, and step back when that is the better move.

---

## The shape of it

```mermaid
flowchart TB
    U["You / DSH session"] --> H["DSH host"]
    H --> A["sakura-memory"]
    A --> M["Long-term memory<br/>raw talk · segments · facts · preferences"]
    A --> P["Persona and relationships<br/>identity · mood · promises · repair"]
    A --> S["Present state<br/>needs · boundaries · distance · open loops"]
    M --> R["What to bring up this turn"]
    P --> R
    S --> R
    R --> E["Check the evidence"]
    E --> G["Say it naturally"]
```

### What happens in one turn

```mermaid
sequenceDiagram
    participant U as You
    participant H as DSH
    participant M as sakura-memory
    participant G as Model

    U->>H: message
    H->>M: this turn
    M->>M: remember / update relationship and state
    M->>M: choose what to use
    M->>M: check the evidence
    M->>G: persona + relationship + state + evidence
    G-->>U: her reply
```

---

## Where it stands today

These are engineering acceptance checks, not public leaderboard results. There has not been a human blind test yet.

### Single-turn SMR

```text
20 scenarios
Can she use a shared memory naturally, in the moment?
20 / 20
```

### Multi-turn SMR

```text
5 scenarios × 2 turns
Does something planted earlier get picked up later?
5 / 5
```

Coverage:

```text
promises
open loops
trust and distance
boundaries
current needs
```

---

## Getting started

### Requirements

```text
Node >= 22
DSH host
optional: local embedding model / Playwright
```

Runtime dependencies:

```json
"dependencies": {}
```

### As a DSH plugin

Add `sakura-memory` to `dsh.profile.bundles`, or:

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

### Where to find it in DSH

```text
DSH → Mind Center
  → character cards (quick create with a name and one line; use the guide for full setup)
  → rooms
  → relationships / mood / memory
  → learning / channels / review
  → Advanced → Plugins → Capability Center / Mental State
```

---

## Papers and projects that informed this work

The ideas here did not come out of nowhere. The following papers and projects shaped the design.
The code does not reproduce them, and does not use their datasets or trained weights.

### Persona, relationships, and state

- **MindMem / _We Are What We Remember: Mental-State-Driven Memory for Long-Term Character Dialogue_**
  Livo Team, arXiv:2611.16223
  [paper](https://arxiv.org/abs/2611.16223) · [project](https://github.com/jiazhicheng7-ctrl/MindMem)
  Influence: memory as mental states of the character, user, and relationship, not just a pile of facts; evaluation should look at use.

- **ToMAgent**
  arXiv:2501.15355
  [paper](https://arxiv.org/abs/2501.15355)
  Influence: the other person has beliefs, desires, and intentions; do not answer only from the surface text.

- **DualMem / RoleMemo**
  arXiv:2605.25693
  [paper](https://arxiv.org/abs/2605.25693)
  Influence: keep facts separate from persona-conditioned interpretation; an inference is not a fact.

- **PsyProbe**
  Influence: user state and information gaps. Used for companionship here, not diagnosis.

### Long-term memory, retrieval, and compression

- **MemGPT: Towards LLMs as Operating Systems**
  arXiv:2310.08560
  [paper](https://arxiv.org/abs/2310.08560)
  Influence: tiered memory and working sets.

- **Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory**
  arXiv:2504.19413
  [paper](https://arxiv.org/abs/2504.19413)
  Influence: extraction, consolidation, deduplication, and relations.

- **A-MEM: Agentic Memory for LLM Agents**
  arXiv:2502.12110
  [paper](https://arxiv.org/abs/2502.12110)
  Influence: memories can be linked, and new memories can change how older ones are understood.

- **SimpleMem**
  arXiv:2601.02553
  [paper](https://arxiv.org/abs/2601.02553)
  Influence: compression and intent-aware retrieval.

- **MemGuide**
  AAAI 2026
  [paper](https://dl.acm.org/doi/abs/10.1609/aaai.v40i36.40313)
  Influence: align with intent before filling in missing information.

- **MapDia**
  arXiv:2503.05150
  [paper](https://arxiv.org/abs/2503.05150)
  Influence: when to bring an old topic back.

- **Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection**
  arXiv:2310.11511
  [paper](https://arxiv.org/abs/2310.11511)
  Influence: check the evidence after retrieval; do not trust a hit just because it was retrieved.

### Evaluation and benchmarks

- **MemUse**
  arXiv:2608.24189
  [paper](https://arxiv.org/abs/2608.24189)
  Influence: memory is not only about answering questions; it has to work in natural dialogue.

- **LoCoMo-Plus**
  arXiv:2602.10715
  [paper](https://arxiv.org/abs/2602.10715)
  Influence: implicit constraints and cue-triggered recall.

- **MADial-Bench**
  NAACL 2025
  [paper](https://aclanthology.org/2025.naacl-long.499.pdf)
  Influence: emotional support, closeness, and memory injection.

- **StratMem-Bench**
  arXiv:2604.26243
  [paper](https://arxiv.org/abs/2604.26243)
  Influence: required, supportive, and irrelevant memories should not be treated the same.

- **EverMemBench**
  arXiv:2602.01313
  [paper](https://arxiv.org/abs/2602.01313)
  Influence: long-term memory in multi-person chat.

---

## What works, and what does not

### Available now

```text
character cards
long-term memory
relationships and mood
promises / repair / open loops
multi-card rooms
channel settings and review
capability center
single- and multi-turn SMR
```

### Not yet

```text
standalone app
public benchmark leader
completed human blind test
real L2 deployment
fully automatic integration for every channel
```

### External requirements

```text
QQ group authorization
official QQ Bot credentials
real Douyin account
Tieba BDUSS
real channel peers
```

---

## Docs

- [Usage guide (Chinese)](docs/使用手册.md)
- [Design v4.0 (Chinese)](docs/心智系统-总体设计-v4.0.md)
- [Mental-state plan (Chinese)](docs/心智状态与记忆选择-实施计划.md)
- [Channels (Chinese)](docs/频道.md)
- [Context policy (Chinese)](docs/上下文策略.md)
- [Memory discipline (Chinese)](docs/记忆纪律.md)
- [Threat model (Chinese)](docs/威胁模型.md)
- [Test plan (Chinese)](docs/测试计划.md)
- [TODO (Chinese)](docs/待办.md)

---

## License

MIT. See [LICENSE](LICENSE).
