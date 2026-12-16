# Voice mode

Press the mic in the chat box, or open [Live](live.md) (Ctrl+Alt+Space on Windows and Linux, ⌥⇧Space on a Mac; since 0.9.6 this shortcut opens Live), and talk. Worky starts on your first sentence while you keep talking. What you say next goes into the running task: corrections ("no, the other folder"), additions ("and save it to my Desktop"). Say "stop" on its own, or press Esc twice, to stop. Worky shows what it heard but doesn't talk back.

## How it works

1. **Listening, in Worky's window.** The microphone is read with echo cancellation and noise suppression on. This keeps working while Worky is minimized or in the tray, which is when voice is used most, because Worky steps aside to work in your apps.
2. **Phrases, split at pauses, on your computer.** A small voice-activity detector learns how loud the room is in the first 300 ms, then marks speech. When you pause for 650 ms, the phrase is cut and sent off. It keeps 250 ms from before you started, so the first syllable isn't lost. Clicks and coughs (under 280 ms) are dropped. A long monologue is cut every 25 s.
3. **Speech-to-text by DeepSeek, with the same API key as chat.** Each phrase becomes a 16 kHz, 16-bit mono WAV and goes to `POST /v1/tools/asr`. Phrases are transcribed in parallel but acted on in the order you said them.
4. **Acting on it.**
   - The first phrase starts the task in the current chat, or in a new one.
   - Later phrases go into the running task before its next step. They show in the chat as "Added while working", and the agent is told to take them into account without starting over.
   - Words that arrive after the task's last step go out as the next message, so nothing you say is lost.
5. **On screen.** While Worky uses your computer, what it heard shows by its cursor. The chat box shows a listening bar with the level, the last phrase and what Worky did with it.

## What DeepSeek's speech-to-text supports (api-docs.deepseek.com/guides/asr, checked 15 Dec 2026)

| | |
|---|---|
| Endpoint | `POST https://api.deepseek.com/v1/tools/asr`, multipart field `file` |
| Formats | 16-bit PCM WAV (8, 16, 22.05, 24, 32, 44.1 or 48 kHz) or Ogg Opus; stereo reads the left channel only |
| Limits | 8 MiB, 120 s per file; 50 requests in progress per account |
| Streaming | None: one whole file in, the whole transcript out |
| Language | Detected from the audio; there is no language parameter |
| Languages | Chinese, Cantonese, English, Japanese, Korean, German, French, Spanish, Portuguese, Italian, Russian, Arabic, **Hindi**, Indonesian, Vietnamese, Thai, Turkish, Malay, Filipino, Polish, Hungarian |
| **Urdu** | **Not on the list.** Worky doesn't claim to support it. |
| Price | $0.116 per hour of audio ($0.058 during the current 50% offer), billed per second |

A "~1.2 s" response time is quoted in some places. It is **not in DeepSeek's docs**, and I couldn't measure it from the build sandbox, which can't reach the API. The live test (`npm run test:live`, needs `DEEPSEEK_API_KEY`) prints the real time per phrase.

## Where Worky approximates OpenAI Skydive

Skydive streams audio straight into a realtime model as audio tokens, and that model watches a live video of the desktop. DeepSeek has neither a realtime audio model nor video input, so Worky gets as close as the API allows:

| Skydive | Worky 0.9.5 |
|---|---|
| Audio tokens streamed into the model; it starts while you talk | Speech split at pauses on your computer; each phrase transcribed as soon as you pause. The first phrase starts the task while you're still talking; later phrases are added to it. Worky reacts one pause behind you, not word by word. |
| Live video of the whole desktop, also while it acts | The accessibility tree, re-read every 1.5 s between steps and after each action until the app settles. The agent is told what changed while it was deciding. A low-detail picture goes to DeepSeek Flash only for a window that shows almost nothing through accessibility (a game, a canvas). |
| One persistent realtime session | Request and response turns. The goal, plan, notes and a summary of older steps stay pinned with the newest message, so long tasks keep their thread. |
| Speaks back | Shows what it heard and what it's doing. It doesn't speak (by design, as asked). |

## An on-device fallback: assessment (not shipped)

An on-device recognizer would cover Urdu and work offline. The obvious candidate is **Whisper**, run in Worky's window with transformers.js (ONNX, WebGPU or WASM) or natively with whisper.cpp.

- **Coverage.** Whisper lists Urdu among its languages. Its own paper reports much weaker accuracy for lower-resource languages like Urdu than for English, and the smaller models are weaker still. It needs testing with real Urdu speech before Worky could promise anything.
- **Size.** The multilingual models range from about 39M parameters (tiny) through 74M (base) and 244M (small) to 769M (medium). Quantized, small is a few hundred MB to download once. Only small and up are likely to be usable for Urdu.
- **Speed.** On a laptop CPU, small transcribes a short phrase in roughly a second or more; with WebGPU it's faster. I couldn't measure this here: the sandbox blocks the model download host.
- **Cost to Worky.** A one-time download, plus memory while listening, a model-management screen, and a second path to keep tested.

**Recommendation:** keep DeepSeek as the default (same key, no download, good accuracy for its 21 languages). Offer Whisper small as an opt-in "Offline and more languages" download in a later version, and only after testing it on real Urdu and Hindi recordings. Worky would then pick the recognizer per language setting. Nothing in 0.9.5 depends on this.

## Privacy

Audio is only captured while voice is on (the mic button is filled and the listening bar shows). Each phrase goes to DeepSeek to be written down. Worky keeps the words in the chat, not the audio. On macOS, the system asks once for microphone access.
