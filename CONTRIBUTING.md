# Contributing to Worky

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Set up

You need Node.js 22 and npm.

```bash
git clone https://github.com/JuzerSaify/worky.git
cd worky
npm install
npm run dev
```

Paste a DeepSeek API key when Worky asks. You can create one at [platform.deepseek.com](https://platform.deepseek.com/api_keys).

## Before you open a pull request

```bash
npm run typecheck
npm test
npm run build
```

CI runs the same three steps on every push and pull request. Before a release it also runs `npm run test:live`, a few real calls to the DeepSeek API; you can run it yourself with your own key ([docs/live-testing.md](docs/live-testing.md)).

- Keep a pull request to one change, and say what it changes and why.
- Add or update tests in `tests/` for changes to the agent loop, the planner, step names or screen reading.
- For interface changes, add a before and after screenshot.
- Write interface text in plain words, in sentence case. `docs/design-system.md` describes the components and spacing.
- Never commit an API key, a token or a `.env` file.

## Where things live

| Folder | What's there |
| --- | --- |
| `src/main/agent` | The agent loop, planner, tools and approvals |
| `src/main/computer` | Computer use: accessibility readers and actions |
| `src/main/connectors` | Connected apps (MCP and sign-in) |
| `src/renderer/src` | The interface (React) |
| `src/shared` | Code used by both sides: steps, screen, usage |
| `tests` | Vitest tests |

## Reporting a security problem

Please report it privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.
