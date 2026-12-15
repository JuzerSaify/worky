# Security policy

## Supported versions

Security fixes go into the latest release. Installed copies update themselves from [Releases](https://github.com/JuzerSaify/worky/releases/latest).

| Version | Supported |
| ------- | --------- |
| 0.9.x   | Yes       |
| < 0.9   | No        |

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately through **[Security → Report a vulnerability](https://github.com/JuzerSaify/worky/security/advisories/new)** on this repository.

Include what you found, the steps to reproduce it, the Worky version and your operating system. You'll get a reply within a few days, and a fix or a plan once the problem is confirmed. We'll credit you in the release notes unless you'd rather not be named.

## How Worky handles your data

- **Your DeepSeek API key** is sealed with your system keychain (Electron `safeStorage`) in Worky's data folder. It never goes into `settings.json`, the interface, or a command's environment.
- **Connected-app tokens** are sealed the same way and sent only to the app they belong to.
- **What leaves your computer:** your messages and the results of Worky's tools go to the DeepSeek API to get an answer. Web searches go to DuckDuckGo (Bing as a fallback), and update checks go to GitHub. Worky has no telemetry or analytics. Crashes and recent errors are noted in `diagnostics.json` in Worky's data folder, with your user name, home folder, keys, tokens and email addresses taken out. They're only used in a problem report, which you read before it opens as a GitHub issue in your browser; Worky never sends one itself.
- **Your chats, memory and settings** stay on your computer. Private chats aren't saved.
- **Permissions** (Read-only, Ask me first, Full access) are enforced on every tool call. Computer use asks once per chat, can be stopped at any time with Ctrl+Alt+Esc (⌘⇧Esc on macOS), and waits for your OK before Buy, Pay, Send or Delete.
- **Pages Worky makes** run in a sandbox with a strict Content Security Policy.
