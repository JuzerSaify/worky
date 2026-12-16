# Live

Live is Worky working on your screen while you watch. Open it from **Live** in the sidebar, the tray menu, the command palette, or the shortcut in any app (Ctrl+Alt+Space on Windows and Linux, ⌥⇧Space on a Mac; change it on the Live page or in Settings → Live and voice). A small bar opens at the bottom of the screen. Type or talk, and Worky starts at once.

## A session

1. **The first request** starts a session in a chat of its own. Worky's window steps aside, and the screen is read straight away.
2. **Each request comes with the screen as it is now**, plus what changed since the last step, so Worky can act in its first reply without looking first.
3. **Worky answers in the bar**: the step it's on, then a short answer. If you ask "show me", it marks the spot on screen with a circle, a box or an arrow and a few words (`computer_point`). Marks are cleared before Worky's next action.
4. **Then it waits for the next request**, in the same conversation, with the screen still in view. "Now make it bold" works, because Worky knows what "it" is.
5. **The session ends** when you press the shortcut again or **Stop**, press Esc twice (anywhere while Worky works, in the bar while it waits), or after 10 minutes with no request.

Every session is kept. The Live page lists them under **Earlier sessions**. Open one to see each request as a turn, with every step Worky took. A follow-up typed there carries on in Live.

## Speed

| | Live | A chat task on the computer |
|---|---|---|
| Model | DeepSeek Flash | DeepSeek Flash |
| Thinking at Low and Medium | Off; a short think before a request with several parts, and after a step that didn't work | Off at Low, low at Medium |
| Thinking at High and above | As the effort level says | As the effort level says |
| Screen at the start of a request | Read fresh and sent with the request | Read on the first `computer_observe` |
| Final check that the whole request is done | When a request took 6 or more steps | After 3 or more steps, a to-do list, or claims to check |

Tool calls start as soon as each one is written, while the rest of the reply is still streaming (see [perf.md](perf.md)).

## You stay in charge

- While you type in the bar, Worky's clicks and keystrokes wait until you send it (up to 2 minutes). Reading the screen doesn't wait.
- While Live waits for your next request, the computer is yours: Esc reaches your apps again, and Worky stops reading the screen until you ask for something.
- After you send, the bar gives the keyboard back to the app you were in, so Worky's typing lands there.
- The bar and the marks are left out of screen captures, so Worky never sees or clicks them.
- Moving the mouse or typing elsewhere pauses Worky, as in any computer task. Before Send or Delete it shows what it's about to do, and paying or ordering always waits for your OK, which you give in the bar.
- Only one Live session runs at a time. Starting another ends the one that's open.

## What Live can't do

DeepSeek has no live audio or video API, so Live works one request and one reply at a time:

- It reads the screen as text through accessibility (UI Automation, System Events, AT-SPI). For what accessibility doesn't name, it can look at a picture of the screen (up to 1280 pixels wide, sent at original detail) and click or mark a spot by its position in that picture. Only Flash can see pictures. If the screen has changed since that picture, Worky won't click by position until it has looked again.
- It can't hear sound from your computer or follow a video.
- Speech is written down phrase by phrase by DeepSeek's speech-to-text (see [voice.md](voice.md)); Worky doesn't talk back.
- Marks on screen need a compositor, so they work on Windows and macOS, not on Linux X11.
- Risky clicks are caught by rules (Send, Delete, Pay, Order and similar), not by the model's judgement alone.

## Code

- `src/main/livebar.ts`: the bar's window, the shortcut, and requests from the bar.
- `src/shared/livebar.ts`: what the bar shows, folded from the session's events.
- `src/main/agent/runner.ts`: a Live run waits for its next request after each answer; each request is a turn in the chat.
- `src/main/agent/engine.ts`: carries on in the same conversation with each new request; `brisk` mode.
- `src/main/computer/controller.ts`: `startLive`, `screenNow`, `computer_point`, and the wait while you type.
- `src/main/computer/overlay.ts`: the circles, boxes and arrows.
- `src/renderer/src/features/live`: the bar, the Live page and its settings.
