# Worky Design System

Worky is a desktop workspace where AI coding agents do real work on your machine. The interface should feel like a precise, calm tool: you hand over a task, watch it happen, and stay in control. The design system exists so every screen says that the same way.

Tokens live in `src/renderer/src/styles.css`. Components are shadcn/ui primitives that read those tokens, so a change there reaches every screen.

## Brand

**Black and white.** Ink on paper carries the identity. The one primary action on a surface (send, allow, confirm, get started) is solid ink, white in dark mode. Colour appears only where it means something: success, warning, errors, the artifact type tiles and the agents' own logos.

**Mark.** A W whose last stroke rises past the first, like a tick: work, done. A paper stroke on an ink tile with an 8/32 corner radius; it inverts with the theme. Source: `Logo` in `src/renderer/src/components/brand.tsx`; app icon: `build/icon.svg` (render with `npm run icons`).

- Minimum size 16 px. Keep clear space of a quarter of the tile on every side.
- Never colour the mark, outline the tile, or put it on a busy image.
- The wordmark is "Worky" in Instrument Sans Semibold, tracking −0.02em, set at about three quarters of the mark's height.

**Mascot.** Worky's mascot is a small ink character drawn in SVG (`features/mascot/Mascot.tsx`): a soft body in the foreground colour, two eyes and a mouth in the background colour, so it inverts cleanly between light and dark. It is the face of the app on the home screen, in the sidebar and beside the composer, and its mood mirrors the agents: idle, hello, thinking, working, waiting, happy, sad, sleepy. The only colour is a status dot (green ready, blue working, amber waiting, red stuck, grey asleep). Motion runs in one animation frame loop on springs: eyes follow the pointer, blinks, breathing, squash and stretch on hops, small hands for waving and typing. It pauses off screen, and under reduced motion it draws one still frame. Below 40 px it becomes an avatar: cropped to the body, no shadow, no hands, and a dot only when there's news (thinking, working, waiting, stuck). Never put it on top of content, and never swap it for an emoji or a stock illustration.

**Bots.** A bot's face is the mascot in its own shape (pebble, block, capsule, dome) and hue, on a soft tile of that hue (`.bot-tile`, 30% corner radius). In lists it is still; in its own chat and in the editor it moves and reacts. These are the only coloured tiles in the chrome. Up to two bots are pinned: they sit beside Worky as 58 px tiles at the top of the sidebar.

**Voice.** Plain and specific. Say what happened and what the person can do next. Buttons name the action ("Undo changes", "Allow", "Review"); errors say what went wrong and how to fix it. No exclamation marks, no filler, no emoji.

**Layout.** Follow the patterns people already know from the leading AI apps: a plain sidebar, one centred question on an empty chat, one composer, replies without chrome. Spend borders and cards only on things that need a decision (approvals, changes, artifacts). Show real state (the open folder, which agents are ready) rather than decoration.

## Colour

Neutrals are pure greys (no tint), with a near-black dark mode.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | Paper `#fdfdfd` | Night `#0e0e0e` | Main canvas |
| `--sidebar` | `#fdfdfd` | `#0e0e0e` | Sidebar and icon rail: the same sheet as the canvas, divided by a hairline |
| `--card` / `--popover` | `#ffffff` | `#191919` | Cards, menus, dialogs |
| `--foreground` / `--primary` / `--brand` | Ink `#101214` | Snow `#f1f2f3` | Text, primary actions, the mark |
| `--muted-foreground` | `#606368` | `#9c9fa2` | Secondary text |
| `--accent` | `#eeeff1` | `#222325` | Hover and selected fills |
| `--border` | Line `#e1e3e4` | white 9% | Hairlines |
| `--bubble` | `#f1f1f1` | `#1e1e1e` | The agents' messages (yours are solid ink) |
| `--ping` | `#1c7dee` | `#569fff` | Unread dots: the one accent in the chrome |
| `--success` | `#0a7e3a` | `#61cb7c` | Added lines, allowed, passed |
| `--warning` | `#ad5d00` | `#f2af48` | Waiting on the user, approvals |
| `--destructive` | `#d02c2a` | `#fa6863` | Errors, deletions, deny |

Contrast: ink on paper 18.5:1, secondary text 5.9:1 (light) and 7.0:1 (dark); every text pairing meets WCAG AA.

## Typography

- **Instrument Sans** (variable) for everything in the interface. Word spacing +0.07em, because the face sets tight spaces and a narrow middle dot.
- **Geist Mono** (variable) for code, paths, commands and diffs.

| Role | Size / line height | Weight | Tracking |
|---|---|---|---|
| Display (greeting, onboarding) | 30–36 / 1.1 | 600 | −0.025 to −0.035em |
| Title (dialog, section) | 18 / 1.3 | 600 | −0.01em |
| Body (chat) | 15 / 1.6 | 400 | 0 |
| UI (menus, buttons, rows) | 13–14 / 1.45 | 500 | 0 |
| Caption (meta, hints) | 12 / 1.4 | 400 | 0 |
| Label (group headings) | 11 / 1.2, uppercase | 600 | +0.06em |
| Code | 12.5 / 1.65 | 400 | 0 |

## Shape and space

- Spacing on a 4 px grid: 4, 8, 12, 16, 20, 24, 32, 40.
- Radius scale: 6 (small controls), 8 (buttons, inputs), 10 (cards, menus), 14 (panels), 18–22 (composer, dialogs), full (pills, avatars).
- Use radius by role. Dense rows get small radii; the composer is the one large rounded surface on a screen.

## Elevation

Hairline first, shadow second. Surfaces separate with a 1 px line; shadows are soft and short.

| Token | Use |
|---|---|
| `shadow-xs` | Lifted rows (the active chat), small tiles |
| `shadow-sm` | Cards that sit on the canvas |
| `shadow-md` | Menus and popovers |
| `shadow-lg` | Dialogs and the floating workspace panel |
| `shadow-composer` | The composer only |

## Motion

- Ease: `cubic-bezier(0.22, 1, 0.36, 1)`. Durations: 120 ms (hover, press), 200 ms (state changes), 320 ms (panels).
- New content rises 5 px and fades in over 240 ms. Live work uses a shimmer on its label, never a bouncing spinner in the text.
- With reduced motion turned on, nothing moves.

## Iconography

Hugeicons "stroke rounded" (MIT): soft corners and a 1.5 stroke, the style current AI products share. Sizes: 16 px in rows, 17 px in navigation, 18 px for the composer's controls. Screens import icons from `src/renderer/src/components/icons.tsx`, never from an icon package, so the set stays consistent and only the icons in use are bundled. Agents always appear with their real logos (Claude Code, Codex, Antigravity, OpenCode), never a generic icon. No sparkles, no emoji.

## Components

| Component | Rules |
|---|---|
| Home | A soft aurora behind the top (`.home-aurora`: masked radial glows and a faint dot grid), the mascot, an "N agents ready" pill with the agents' logos, a 40 px heading (`.home-title`), one muted line (what needs you, or the daily brief), the composer, then a three-column grid of quick-start cards (icon tile, title, one line; "New" badge top right; lifts and shows an arrow on hover), then up to three "For you" rows. Private mode swaps the greeting and dashes the composer outline. |
| Composer | A card: 26 px radius, hairline border, composer shadow and a soft ring on focus. Two rows: the text on top, then a toolbar with a grey + circle (files, screen share, connectors, skills, bots) and the screen-share button on the left, the mode menu (Auto, Fast, Expert, Heavy and the agent) and a solid ink send circle on the right. The project and approval mode sit in a quiet line underneath. In a chat it floats over a gradient fade, never a border. A plan or a queued follow-up shows as a row above it, on a soft tray. |
| Sidebar | 300 px. Round Search and New buttons at the top right (New opens: chat, private chat, chat in a project, bot). A three-column grid of 58 px tiles: Worky and the pinned bots, name under each, the active one on a soft fill. Then one list of bots and chats, newest first: 38 px face, bold name, a one-line muted preview of the last message ("You: " for yours), and on the right a blue unread dot, an amber waiting dot or a spinner. "…" on hover. Profile row at the bottom. Folded, it becomes a 64 px icon rail with the same faces. Under the tiles, nav rows for Bots, Screen ("Live" beside it while an agent uses the computer) and Connected apps, then a "Recent" label; with no chats, a dashed empty card. The profile row shows the name, "N agents connected" and a settings gear. |
| Chat header | Three columns. The chat's face and name in a centred, rounded chip that opens the About panel; on the left, hide sidebar and the Private badge; on the right, Run now for bots and the workspace panel. |
| Messages | Yours: solid ink bubbles on the right, 20 px radius, max 80% wide, copy and edit beside them on hover. The agent's: grey `--bubble` bubbles on the left with the same shape, markdown inside; under the last one, the agent's logo and name, time, tokens and cost, Copy and Regenerate. A centred muted time stamp starts the chat and any reply that comes an hour or more after the last. While the agent thinks: three typing dots and "Worky is thinking". |
| Bots | A roster of cards: tile, name, one line, schedule and agent pills, status (next run, working, needs your OK) and Run. Templates below in the same card shape. |
| Work log | A small card on the left, the width of its line: a wrench (tools), lightbulb (thinking only) or spinner, "Worked for 8s · 5 steps", app logos and a chevron. It opens to the steps. Paths are relative to the workspace. |
| Approval card | In the chat, on the left: a card with a 20 px radius, "Needs your OK", what the agent wants to do, the exact command after a `$`, and pill buttons: a solid Allow, then outline Always allow and Deny. Resolved cards collapse to one line. |
| Changes bar | "N files changed +A −D" with Review and Undo. Undo always confirms. |
| Artifact card | Type tile in the type's tint, title, type and version, Open. |
| Workspace panel | Tabs: About (always first), Browser, Files, Artifacts, Screen. Never squeezes the chat below 520 px. |
| About panel | A contact profile: the face (a bot's live mascot at 96 px, a chat's model mark at 72 px), name, one line, a status pill, then up to four round actions with labels. Below, titled cards: What it does, Details (model with its mark and "via" the agent, project, approvals, schedule, started), Plan, Recent runs, Files changed, Apps it used, Usage. |
| Chat faces | Only Worky and bots are the mascot. A chat is the mark of the model that last answered, on a bordered circle. Models are always shown by name and maker (`components/model-icon.tsx`); the agent that runs them is a quiet "via" note. |
| Menus | Card surface, 14 px radius, `shadow-md`, 8 px rounded rows at 13.5 px. Dialogs use an 18 px radius and never put focus on a control when they open. |
| Screen tab | A status header (Idle, Working with the agent's name, or a warning when computer use is off or unavailable) with Stop while active; the live view (your screen through `getDisplayMedia`), or the last frame the agent saw; "Ask about my screen"; then the steps as a timeline, newest first. |
| Computer overlay | A transparent, click-through window over the screen while an agent uses the computer: a pulsing 2 px blue glow on the edges, the agent's cursor with a ripple on each click, and a dark pill at the top centre ("Claude Code is using your computer", the current step, and Stop with the hotkey) that becomes clickable on hover. Hidden from screenshots. |
| Toasts | Bottom centre, one line plus a description, an action when there is one. |

## Artifact type colours

| Type | Tint |
|---|---|
| Web page | Sky |
| App | Violet |
| Document | Ink |
| Diagram | Emerald |
| Image | Amber |
| Table | Teal |
| Code | Rose |

These tints identify artifact types only. They never appear as accents elsewhere.
