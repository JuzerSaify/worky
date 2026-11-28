# Agent session fixtures

Each `.jsonl` file is one headless session as the agent CLI prints it to stdout — one JSON
event per line. `tests/adapters.test.ts` replays them through Worky's adapters and checks the
events the UI receives.

The files committed here are **synthetic**: they follow each CLI's documented output format
(Claude Code `stream-json`, Codex `exec --json`, Antigravity `stream-json`, OpenCode
`run --format json`). The Antigravity basic session is taken from its headless-mode docs.

To add a **real** recording from your own machine:

```bash
npm run record:session -- claude basic-real "List the files in this folder"
npm run record:session -- codex basic-real "List the files in this folder"
npm run record:session -- agy basic-real "List the files in this folder"
npm run record:session -- opencode basic-real "List the files in this folder"
```

Review a recording before committing it: it can contain paths and file contents from your
machine. Then add an expectation for it in `tests/adapters.test.ts`.
