# Documentation Index

This is a **single Next.js 16 application** — UI, API routes, WebSocket relay, all in one process. There is no separate frontend / backend split.

| File | Purpose |
|---|---|
| [01-architecture.md](01-architecture.md) | High-level architecture, request flow, file layout |
| [02-getting-started.md](02-getting-started.md) | Local dev setup, env vars, common commands |
| [03-deployment.md](03-deployment.md) | Production build + run, Docker, env-var checklist |
| [04-voice-pipeline.md](04-voice-pipeline.md) | Browser ↔ Gemini Live ↔ tool relay; audio worklet, VAD, captions |
| [05-api-reference.md](05-api-reference.md) | Every Route Handler + WS message + their schemas |
| [06-logging.md](06-logging.md) | NDJSON schema, request IDs, redaction, correlation recipes |
| [07-research-decisions.md](07-research-decisions.md) | Architectural decisions + research findings (Next.js migration, WS strategy, Gemini key, member loader, **resident resolution**, …) |
| [08-troubleshooting.md](08-troubleshooting.md) | Common issues + fixes |
| [09-ops-runbook.md](09-ops-runbook.md) | Member roster refresh, Redis cache management, common operator commands |
| [stakeholder-project-overview.md](stakeholder-project-overview.md) | **Stakeholder report** — combined technical, visitor, and admin guide for senior review |

**Start here:** [01-architecture.md](01-architecture.md) for the lay of the land, then [02-getting-started.md](02-getting-started.md) to run it locally.

**Submitting to stakeholders?** See [stakeholder-project-overview.md](stakeholder-project-overview.md) for the full project overview (technical API reference, visitor experience, and admin deployment guide in one document).
