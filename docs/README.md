# Documentation index

This folder is the **canonical knowledge base** for the CyberOne Virtual
Receptionist project. It is written for two audiences in equal measure:

- **People who have never seen the codebase** — managers, designers, new
  engineers, customer-success staff, deployment partners.
- **AI coding agents** that pick up work in this repository in the future
  and need the full mental model (state machine, design tokens,
  voice pipeline, conventions, gotchas) without re-deriving it from source.

Every document follows the [Diátaxis](https://diataxis.fr/) framework so you
always know what you're looking at:

| Type | Purpose | Example here |
|---|---|---|
| **Tutorial** | Learn by doing. Step-by-step, beginner-friendly. | [03 — Getting started](./03-getting-started.md) |
| **How-to** | Solve a specific problem. | [07 — Deployment](./07-deployment.md), [08 — Troubleshooting](./08-troubleshooting.md) |
| **Reference** | Look up exact details. | [04 — Frontend](./04-frontend.md), [06 — Backend](./06-backend.md) |
| **Explanation** | Understand the *why*. | [01 — Overview](./01-overview.md), [02 — Architecture](./02-architecture.md), [05 — Voice & AI](./05-voice-and-ai.md), [09 — Context for agents](./09-context-for-agents.md) |

---

## Recommended reading order

If you are **new to this project**, read top-to-bottom:

1. [01 — Overview](./01-overview.md) — *What is this thing?* (5 min, plain English)
2. [02 — Architecture](./02-architecture.md) — *How is it put together?* (10 min, with diagrams)
3. [03 — Getting started](./03-getting-started.md) — *Run it on your machine* (15 min, hands-on)
4. [05 — Voice pipeline & AI](./05-voice-and-ai.md) — *How does the talking actually happen?*
5. Pick a deep-dive based on your role:
   - Frontend / UI → [04 — Frontend](./04-frontend.md)
   - Backend / API → [06 — Backend](./06-backend.md)
   - Ops / Deploy → [07 — Deployment](./07-deployment.md)

If you are an **AI coding agent** picking up a task, read:

1. [09 — Context for agents](./09-context-for-agents.md) **first** — it is
   the highest-value page for you, listing conventions, recent design
   decisions, intentional dead-code, and known gotchas that will save you
   hours of mis-investigation.
2. The deep-dive (`04`/`06`) for whichever side you're touching.
3. [08 — Troubleshooting](./08-troubleshooting.md) before you assume a bug
   is new — many "bugs" are documented behaviours.

---

## Full index

| # | Document | Type | Audience |
|---|---|---|---|
| 01 | [Overview](./01-overview.md) | Explanation | Everyone |
| 02 | [Architecture & data flow](./02-architecture.md) | Explanation | Engineers + AI agents |
| 03 | [Getting started (run locally)](./03-getting-started.md) | Tutorial | New contributors |
| 04 | [Frontend reference](./04-frontend.md) | Reference | Frontend devs + AI agents |
| 05 | [Voice pipeline & AI assistant](./05-voice-and-ai.md) | Explanation + Reference | All engineers |
| 06 | [Backend reference](./06-backend.md) | Reference | Backend devs + AI agents |
| 07 | [Deployment & configuration](./07-deployment.md) | How-to | Ops, DevOps |
| 08 | [Troubleshooting & operations](./08-troubleshooting.md) | How-to | Anyone debugging |
| 09 | [Context for AI agents & maintainers](./09-context-for-agents.md) | Explanation | AI agents, future maintainers |

---

## A note on accuracy

Code is the source of truth. These documents are kept close to the
implementation but if you find a contradiction:

- The contradiction itself is useful information — open an issue or a PR.
- Treat the running code as authoritative until the doc is updated.

When updating docs, prefer **quoting source paths and signatures verbatim**
over paraphrasing — this is what makes the docs useful to AI agents who
treat them as long-term context.

For a **one-page** agent briefing (rules + key files + commands), see
[`claude.md`](../claude.md) in the repository root.
