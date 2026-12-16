# Step and task timings

`npm run test:perf` measures Worky's own time on a pretend desktop and with a model that answers instantly. Set `PERF_LABEL=before` or `after` to save the results to `tests/perf/results-<label>.json`.

- **Computer actions** are timed from the call to the report the agent reads. The pretend desktop (`tests/perf/fake-desktop.ts`) has apps that react after a set delay. Each accessibility read costs 60 ms, about what UI Automation takes on a simple window.
- **The agent loop** runs against a stubbed DeepSeek that answers instantly. That isolates what Worky itself adds per step, and what stays in view on a long task.
- **Not included:** DeepSeek's own response time, and real Windows or macOS apps. Those need the live API and a real desktop. `npm run test:live` covers the API side, including speech-to-text.

## 0.9.5 → 0.9.6

| Agent step | 0.9.5 | 0.9.6 | Note |
|---|---|---|---|
| A reply that takes 1.15 s to stream and holds three commands: first command starts | 1153 ms | 703 ms | Each tool call starts as soon as it's written |
| The same reply: all three commands done | 1802 ms | 1432 ms | |
| Worky's own time per step | 1.3 ms | 1.3 ms | |

The computer-action and long-task numbers didn't change (within 2 ms; `tests/perf/results-096-before.json` and `results-096-after.json`). The test streams a reply from a pretend DeepSeek that waits 400 ms before the first token, then writes three `Bash` calls over the rest of the reply.

## 0.9.4 → 0.9.5

| Computer action | 0.9.4 | 0.9.5 | Note |
|---|---|---|---|
| Click that opens a dialog (app reacts in 150 ms) | 893 ms | 423 ms | Reports once the app has settled, instead of a fixed wait |
| Fill a field (50 ms) | 892 ms | 272 ms | Also checks that the field holds the text |
| Type into the editor (50 ms) | 411 ms | 211 ms | |
| Click a control that does nothing | 2816 ms | 1989 ms | Also tries pressing it through accessibility before saying it did nothing |
| Click → dialog in a slow app (900 ms) | 1552 ms | 1175 ms | |
| Click a control that ignores mouse clicks | 2816 ms, **not recovered** | 1535 ms, **recovered** | Pressed through accessibility |
| Fill a field that ignores the value | 2815 ms, **not noticed** | 1205 ms, **noticed and fixed** | Typed it in instead |

| Agent loop | 0.9.4 | 0.9.5 |
|---|---|---|
| Worky's own time per step | 1.0 ms | 1.2 ms |
| 150-step task: last request | 312K chars | 295K chars |
| 150-step task: largest request | 322K chars | 363K chars (older steps are folded into a summary at about 110K tokens; DeepSeek's context is 1M) |
| 150-step task: goal and plan in view at the end | yes | yes, with each item's status, in a pinned task state |
| 150-step task: a fact saved with TaskNote in view at the end | yes | yes |
| A task whose model stops halfway through its plan | **ended unfinished** (2 model calls) | **finished the plan** (9 model calls: carried on, then checked) |

What these numbers don't show: a raw fact from early in a long task that was never noted survives only if the summary keeps it. The bench's stub summariser can't, so that check reads "no" in both versions. With the real model, Worky's notes and the Flash summary carry it.
