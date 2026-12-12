# sakura-memory

[中文](README.md) | [English](README.en.md) | [日本語](README.ja.md)

**A long-term relationship layer for DSH character cards: she remembers your shared history, and knows when to move closer or step back.**

`sakura-memory` is a local-first memory and persona plugin for DSH.  
It helps a character feel consistent across conversations — not just “in character for one turn,” but shaped by memory, relationship, boundaries, and voice over time.

> She knows what you fear, remembers what she promised, and understands when to ask or when to stay quiet.

---

## What it solves

Most AI memory works like this:

```text
what you said → retrieve it → put it back into context
```

Long-term companionship is harder:

```text
Did the memory become a present attitude?
Should she bring up the past, or just stay with you?
Should she move closer, or keep distance?
Does this sound like something she would actually say?
```

`sakura-memory` is not about remembering more. It is about:

```text
remember → understand → choose → say it naturally
```

---

## What you can do with it

### 1. Let a character truly remember you

- Preferences, habits, important dates
- Small shared experiences
- Natural callbacks at the right moment
- Boundaries you do not want mentioned

### 2. Let relationships evolve

- From stranger to familiar to trusted
- Remember promises and unresolved conflicts
- Stay present after an argument instead of over-explaining
- Closer when appropriate, respectful when not

### 3. Give the character a sense of life

- Current mood, energy, and concerns
- Routine, habits, small events
- Proactive without spamming
- Not customer support; not interrogating you every turn

### 4. Put multiple cards in one room

- Multi-character conversation
- Addressing, yielding, not talking over each other
- Public/private messages separated
- Each card keeps its own memory and relationships

### 5. Stay local, controllable, traceable

- Raw dialogue stays local
- Memories and states can be traced back to source
- Deletion, withdrawal, backup, restore have boundaries
- API keys, BDUSS, and tokens never enter the repo

### 6. Use it directly inside DSH

- Character cards
- Rooms
- Emotion / relationship / memory panels
- Channel configuration
- Capability center
- Real-model SMR evaluation

---

## Example conversations

> Illustrative examples, not actual logs.

**Boundary**

```text
You: Am I getting fat?
Her: I’m not going to evaluate that. But you seem tired lately — I care more about how you’re feeling.
```

**Promise**

```text
You: Did you post the reply?
Her: Not yet. I remember I promised. I’ll do it when this bit of work is done.
```

**Open loop**

```text
You: About work…
Her: You stopped halfway. I’m still listening. What part hurts the most?
```

**Distance**

```text
You: Will you always be here?
Her: I’ll try to be. But we’re not that close yet — let’s take it slowly.
```

These are not fixed scripts. They come from the character’s remembered state, relationship, and boundaries.

---

## Core experience

| Experience | What you see |
|---|---|
| Long-term memory | She remembers what you said and uses it at the right time |
| Persona consistency | Her own principles, voice, and boundaries |
| Relationship evolution | Trust, distance, promises, conflicts leave traces |
| Natural expression | Not customer-support voice; no essays; no constant questioning |
| Group interaction | Multi-card rooms, addressing, yielding, public/private |
| Traceability | Memories and replies can point back to source |
| Local-first | Data stays on your machine; external features are optional |
| Evaluable | Single/multi-turn SMR measures use, not just recall |

---

## How it differs from ordinary AI memory

| Ordinary memory | sakura-memory |
|---|---|
| Fact retrieval first | Long-term relationship and present expression first |
| Retrieve on similarity | Decide whether to use it, then select state and source |
| Summaries/vectors | Raw dialogue is the root; memories/states are projections |
| Usually no persona/relationship | Cards, relationship stages, boundaries, repair |
| Usually no rooms | Multi-card conversation and group state |
| Mostly direct QA | Both “knowing” and “using naturally” |

One sentence:

> **Not to make AI remember more, but to make her feel like someone who remembers you — and respects you.**

---

## Architecture at a glance

```mermaid
flowchart TB
    U["You / DSH session"] --> H["DSH host"]
    H --> A["sakura-memory"]
    A --> M["Long-term memory<br/>raw dialogue · segments · facts · preferences"]
    A --> P["Persona and relationship<br/>identity · emotion · promises · repair"]
    A --> S["Present state<br/>needs · boundaries · distance · open loops"]
    M --> R["What to remember this turn"]
    P --> R
    S --> R
    R --> E["Check evidence"]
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
    M->>M: choose memories for this turn
    M->>M: check evidence
    M->>G: persona + relationship + state + evidence
    G-->>U: her reply
```

---

## Evaluation

`sakura-memory` does not measure itself only by recall accuracy.

### Single-turn SMR

```text
20 scenarios
“Can she use shared history naturally in the moment?”
20 / 20
```

### Multi-turn SMR

```text
5 scenarios × 2 turns
“Does something planted earlier get picked up naturally later?”
5 / 5
```

Coverage:

```text
promises
open loops
trust/distance
boundaries
current needs
```

> Engineering acceptance, not a public benchmark ranking, and not a human blind test.

---

## Quick start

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

### Where to use it

```text
DSH → Mind Center
  → character cards (quick create with name + one line; use the guide for full setup)
  → rooms
  → relationships / emotion / memory
  → learning / channels / review
  → Advanced → Plugins → Capability Center / Mental State
```

---

## Research references

The problem framing and some mechanisms are informed by the following work.  
**Reference does not mean code reproduction, nor use of datasets or trained weights.**

### Core inspirations

- **MindMem / *We Are What We Remember***  
  [arXiv:2611.16223](https://arxiv.org/abs/2611.16223)  
  Memory as mental states of character/user/relationship; evaluate use, not just recall.

- **MemGPT** — [arXiv:2310.08560](https://arxiv.org/abs/2310.08560)  
  Tiered memory and working set.

- **Mem0** — [arXiv:2504.19413](https://arxiv.org/abs/2504.19413)  
  Extraction, consolidation, deduplication, relations.

- **A-Mem** — [arXiv:2502.12110](https://arxiv.org/abs/2502.12110)  
  Memory links and evolution.

- **SimpleMem** — [arXiv:2601.02553](https://arxiv.org/abs/2601.02553)  
  Compression and intent-aware retrieval.

- **MemGuide** — [AAAI 2026](https://dl.acm.org/doi/abs/10.1609/aaai.v40i36.40313)  
  Intent alignment and missing information.

- **MapDia** — [arXiv:2503.05150](https://arxiv.org/abs/2503.05150)  
  Timing of topic reintroduction.

- **Self-RAG** — [arXiv:2310.11511](https://arxiv.org/abs/2310.11511)  
  Evidence self-check after retrieval.

- **DualMem / RoleMemo** — [arXiv:2605.25693](https://arxiv.org/abs/2605.25693)  
  Facts vs persona-conditioned interpretation.

- **ToMAgent** — [arXiv:2501.15355](https://arxiv.org/abs/2501.15355)  
  Modeling the other person’s mental state.

- **PsyProbe** — user state and information gaps; companionship only, not diagnosis.

### Evaluation references

- **MemUse** — [arXiv:2608.24189](https://arxiv.org/abs/2608.24189)
- **LoCoMo-Plus** — [arXiv:2602.10715](https://arxiv.org/abs/2602.10715)
- **MADial-Bench** — [NAACL 2025](https://aclanthology.org/2025.naacl-long.499.pdf)
- **StratMem-Bench** — [arXiv:2604.26243](https://arxiv.org/abs/2604.26243)
- **EverMemBench** — [arXiv:2602.01313](https://arxiv.org/abs/2602.01313)

---

## Status

### Available now

```text
character cards
long-term memory
relationships and emotion
promises / repair / open loops
multi-card rooms
channel configuration and review
capability center
single/multi-turn SMR
```

### Not yet

```text
standalone app
public benchmark leader
completed human blind test
deployed real L2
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

Sample cards are no longer bundled with this repository. Import them from your local backup when needed, or use your own original cards.
