# AGENTS.md

This repository's canonical agent instructions, architecture map, hard safety rules, and verification commands are maintained in [`GEMINI.md`](./GEMINI.md).

Modular rules and slash-command workflows live in:
- `.agent/rules/` — Always-on trading safety rules and glob-scoped backend/frontend rules.
- `.agent/workflows/` — Repeatable workflows (`/verify`, `/add-strategy`, `/testnet-check`, `/security-audit`).

Before finishing any code change, always run:
```bash
npm run verify
```
