# Worky Design System

Worky is a desktop agent, running on DeepSeek, that does real work on your machine. The interface should feel like a precise, calm tool: you hand over a task, watch it happen, and stay in control. The design system exists so every screen says that the same way.

Tokens live in `src/renderer/src/styles.css`. Components are shadcn/ui primitives that read those tokens, so a change there reaches every screen.

## Brand

**Black and white.** Ink on paper carries the identity. The one primary action on a surface (send, allow, confirm, get started) is solid ink, white in dark mode. Colour appears only where it means something: success, warning, errors, the artifact type tiles and the DeepSeek mark.

**Mark.** A W whose last stroke rises past the first, like a tick: work, done. A paper stroke on an ink tile with an 8/32 corner radius; it inverts with the theme. Source: `Logo` in `src/renderer/src/components/brand.tsx`; app icon: `build/icon.svg` (render with `npm run icons`).

- Minimum size 16 px. Keep clear space of a quarter of the tile on every side.
- Never colour the mark, outline the tile, or put it on a busy image.
- The wordmark is "Worky" in Instrument Sans Semibold, tracking −0.02em, set at about three quarters of the mark's height.

**Mascot.** Worky's mascot is a small ink character drawn in SVG (`features/mascot/Mascot.tsx`): a soft body in the foreground colour, two eyes and a mouth in the background colour, so it inverts cleanly between light and dark. It appears on the home screen only while Worky is busy, on bots and in the About panel, and its mood mirrors the agent: idle, hello, thinking, working, waiting, happy, sad, sleepy. The only colour is a status dot (green ready, blue working, amber waiting, red stuck, grey asleep). Motion runs in one animation frame loop on springs: eyes follow the pointer, blinks, breathing, squash and stretch on hops, small hands for waving and typing. It pauses off screen, and under reduced motion it draws one still frame. Below 40 px it becomes an avatar: cropped to the body, no shadow, no hands, and a dot only when there's news (thinking, working, waiting, stuck). Never put it on top of content, and never swap it for an emoji or a stock illustration.

**Bots.** A bot's face is the mascot in its own shape (pebble, block, capsule, dome) and hue, on a soft tile of that hue (`.bot-tile`, 30% corner radius). In lists it is still; in its own chat and in the editor it moves and reacts. These are the only coloured tiles in the chrome. Pinned bots sit in a short Pinned list near the top of the sidebar, as one-line rows with a 22 px face.

**Voice.** Plain and specific. Say what happened and what the person can do next. Buttons name the action ("Undo changes", "Allow", "Review"); errors say what went wrong and how to fix it. No exclamation marks, no filler, no emoji.

**Layout.** Follow the patterns people already know from the leading AI apps: a plain sidebar, one centred question on an empty chat, one composer, replies without chrome. Spend borders and cards only on things that need a decision (approvals, changes, artifacts). Show real state (the open folder, whether DeepSeek is connected) rather than decoration.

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
| `--bubble` | `#f3f3f3` | `#1e1e1e` | Your messages; Worky's replies are plain text |
| `--ping` | `oklch(0.53 0.19 256)` | `#569fff` | Unread dots and "Live": the one accent in the chrome |
| `--success` | `oklch(0.51 0.14 150)` | `#61cb7c` | Added lines, Applied, allowed, passed |
| `--warning` | `oklch(0.535 0.14 62)` | `#f2af48` | Waiting on the user, approvals |
| `--destructive` | `oklch(0.55 0.2 27)` | `#fa6863` | Errors, deletions, Skipped, deny |

Contrast is measured, not assumed: `tests/contrast.test.ts` reads `styles.css`, converts each colour from OKLCH and checks every text colour (foreground, muted text, success, warning, destructive, ping) on every surface (background, card, popover, sidebar, muted, accent, sidebar accent, bubble) in both themes. Each pair must reach WCAG AA, 4.5:1. In 0.9.4 that check found the light theme's status colours and blue just short on grey fills (3.5 to 4.4:1), so they were darkened. Text never uses a faded muted colour (`text-muted-foreground/80` drops below 4.5:1 on paper); fading is only for icons, which need 3:1.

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

- Ease: `--motion-ease`, `cubic-bezier(0.22, 1, 0.36, 1)`. Durations: 120 ms (hover, press), 200 ms (state changes), 320 ms (panels). Use the tokens (`--motion-ease`, `--dur-base`) rather than writing new curves.
- New content rises 5 px and fades in over 240 ms. Live work uses a shimmer on its label, never a bouncing spinner in the text.
- With reduced motion turned on, nothing moves.

## Iconography

Hugeicons "stroke rounded" (MIT): soft corners and a 1.5 stroke, the style current AI products share. Sizes: 16 px in rows, 17 px in navigation, 18 px for the composer's controls. Screens import icons from `src/renderer/src/components/icons.tsx`, never from an icon package, so the set stays consistent and only the icons in use are bundled. DeepSeek appears with its real mark, never a generic icon. No sparkles, no emoji.

## Components

| Component | Rules |
|---|---|
| Home | No decoration. One centred 30 px question ("What can I help with?"), a muted status line only when something needs you or Worky is busy (with a small mascot), the composer, a DeepSeek key card when no key is set, then one row of pill shortcuts (icon and label: Use my computer, Ask about my screen, Research, Browse, Build). Up to three "For you" rows below. Private mode changes the question and dashes the composer outline. |
| Composer | A card: 28 px radius, hairline border, composer shadow and a soft ring on focus. Two rows: the text on top, then a toolbar with a grey + circle (files, ask about my screen, connectors, skills, bots) and the screen button on the left, and a solid ink send circle on the right. The model and mode live in the header, not here. The project and approval mode sit in a quiet line underneath. In a chat it floats over a gradient fade, never a border. |
| Sidebar | 268 px by default; drag its edge between 220 and 400 px (double-click resets, arrow keys work when the edge has focus). The mark and name at the top. Then nav rows, 36 px high with 17 px icons: New chat (shortcut on hover), Search chats, Bots, Screen ("Live" while Worky uses the computer), Connected apps. Then three sections under quiet labels: **Pinned** (pinned bots and chats), **Projects** (each folder as a row with an open/closed folder icon that folds; its chats nested under it, indented, five at a time with "Show N more"; on hover a new-chat button and "…" with instructions and open folder; a folded project with work going on shows a dot) and **Chats** (everything in no project). Each chat is one line, title only, with a blue unread dot, an amber waiting dot or a spinner on the right and "…" on hover. The profile row at the bottom shows the name, whether DeepSeek is connected and a settings gear. |
| Chat header | On the left, hide sidebar and the **Worky** menu ("Worky" in 17 px, the current mode muted, a chevron): it picks how hard Worky thinks and which DeepSeek model it uses. In the middle, the chat title as plain muted text that opens the About panel. On the right, Private (an icon) on an empty chat, Run now for bots, and the workspace panel. |
| Messages | Yours: a soft grey `--bubble` on the right, 22 px radius, max 80% wide, copy and edit beside it on hover. Worky's: plain markdown on the page, full column width, no bubble; under the last one, the model, time, tokens and cost, Copy and Regenerate. The column is 780 px (1000 px when wide). A centred muted time stamp starts the chat and any reply that comes an hour or more after the last. While Worky thinks: three typing dots and "DeepSeek is thinking". |
| Bots | A roster of cards: tile, name, one line, schedule pill, status (next run, working, needs your OK) and Run. Templates below in the same card shape. |
| Work log | No card: a muted line ("Edited 3 files and ran 2 commands", or the live step with a shimmer while working) with a chevron. It opens to the steps on a hairline rule at the left. Each step shows its icon, words and time; on hover, small buttons open the file in Files, open the page in the browser, or copy the result. Paths are relative to the workspace. |
| Approval card | In the chat, on the left: a card with a 20 px radius, "Needs your OK", what the agent wants to do, the exact command after a `$`, and pill buttons: a solid Allow, then outline Always allow and Deny. Resolved cards collapse to one line. |
| Review card | With "Review file changes first" on: a 640 px card with the file's name, path, "New file" when it is one and +/− counts, then the diff (`DiffLines`: old and new line numbers, a +/− gutter, green and red washes, hunk labels) up to 340 px tall, then Apply (solid), "Apply all changes in this chat", Skip, and a quiet "Skip and say why…" that opens a note for the agent. Answered, it folds to one line ("Applied" or "Skipped", the file, the counts) that opens the diff again, with your note under it. |
| Empty state | `EmptyState`: a 48 px icon tile on `--muted` (or a small piece of art), a 14.5 px title, one or two muted lines saying what will appear here and how, and at most one row of actions. Every empty panel uses it. |
| Keyboard shortcuts | Ctrl/⌘+/ (also in the profile menu and the command palette) opens one sheet listing every shortcut: anywhere, writing a message (which follows the Send key setting), lists and menus, and the quick-ask hotkey as set. |
| Changes bar | "N files changed +A −D" with Review and Undo. Undo always confirms. |
| Artifact card | Type tile in the type's tint, title, type and version, Open. |
| Workspace panel | Tabs: About (always first), Browser, Files, Artifacts, Screen. Never squeezes the chat below 520 px, whatever width the sidebar has been given. The Files tab has **Follow** (an eye, on by default): while it shows, each file the agent writes or edits opens there as it happens. Word, Excel and PDF files preview as their text (headings, lists, sheets as tables, a heading per page) under a line saying layout and images aren't shown. |
| About panel | A contact profile: the face (a bot's live mascot at 96 px, a chat's model mark at 72 px), name, one line, a status pill, then up to four round actions with labels. Below, titled cards: What it does, Details (model with its mark and "via" the agent, project, approvals, schedule, started), Plan, Recent runs, Files changed, Apps it used, Usage. |
| Chat faces | Only Worky and bots are the mascot. Chats have no face in the sidebar; where one is needed it is the DeepSeek mark. |
| Menus | Card surface, 14 px radius, `shadow-md`, 8 px rounded rows at 13.5 px. Dialogs use an 18 px radius and never put focus on a control when they open. |
| Screen tab | A status header (Idle, Working, or a warning when computer use is off or unavailable) with Stop while active; the live view (your screen through `getDisplayMedia`), or the last thumbnail of your screen; "Ask about my screen"; then the steps as a timeline, newest first. |
| Computer overlay | A transparent, click-through window over the screen while an agent uses the computer: a pulsing 2 px blue glow on the edges, the agent's cursor with a ripple on each click, and a dark pill at the top centre ("Worky is using your computer", the current step, and Stop with the hotkey) that becomes clickable on hover. Hidden from screenshots. |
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
