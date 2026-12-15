/**
 * Voice mode, the pure parts (unit-tested): splitting speech into phrases at pauses, turning a
 * phrase into the WAV DeepSeek's speech-to-text takes, and reading what came back.
 *
 * DeepSeek's speech-to-text takes a whole file and returns the whole transcript; it doesn't
 * stream. So Worky listens locally, cuts the speech where the person pauses, and sends each phrase
 * as soon as it ends. The first phrase starts the task while they keep talking; later phrases are
 * added to it.
 */

/** DeepSeek speech-to-text limits (api-docs.deepseek.com/guides/asr). */
export const ASR_MAX_SECONDS = 120
export const ASR_MAX_BYTES = 8 * 1024 * 1024
/** The rate Worky sends: speech needs no more, and 16 kHz is one DeepSeek accepts. */
export const ASR_RATE = 16_000

/** Languages DeepSeek's speech-to-text recognizes (detected from the audio; there is no setting). */
export const ASR_LANGUAGES: Record<string, string> = {
  zh: 'Chinese',
  yue: 'Cantonese',
  en: 'English',
  ja: 'Japanese',
  ko: 'Korean',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  pt: 'Portuguese',
  it: 'Italian',
  ru: 'Russian',
  ar: 'Arabic',
  hi: 'Hindi',
  id: 'Indonesian',
  vi: 'Vietnamese',
  th: 'Thai',
  tr: 'Turkish',
  ms: 'Malay',
  fil: 'Filipino',
  pl: 'Polish',
  hu: 'Hungarian'
}

// ── audio ──

/** Linear-interpolated resample of mono samples (enough for speech going to a recognizer). */
export function resample(samples: Float32Array, from: number, to = ASR_RATE): Float32Array {
  if (from === to || samples.length === 0) return samples
  const ratio = from / to
  const out = new Float32Array(Math.max(1, Math.floor(samples.length / ratio)))
  for (let i = 0; i < out.length; i++) {
    const at = i * ratio
    const j = Math.floor(at)
    const f = at - j
    const a = samples[j] ?? 0
    const b = samples[Math.min(j + 1, samples.length - 1)] ?? a
    out[i] = a + (b - a) * f
  }
  return out
}

/** Mono 16-bit PCM WAV, the format DeepSeek's speech-to-text reads. */
export function encodeWav(samples: Float32Array, rate = ASR_RATE): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const v = new DataView(bytes.buffer)
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  ascii(0, 'RIFF')
  v.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  v.setUint32(16, 16, true) // fmt chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true) // bytes per second
  v.setUint16(32, 2, true) // block align
  v.setUint16(34, 16, true) // bits per sample
  ascii(36, 'data')
  v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return bytes
}

/** Loudness of a frame (root mean square, 0..1). */
export function rms(frame: Float32Array): number {
  if (!frame.length) return 0
  let sum = 0
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
  return Math.sqrt(sum / frame.length)
}

// ── finding phrases ──

export interface SegmenterOptions {
  /** Silence that ends a phrase, in ms. Short enough to act while the person keeps talking. */
  pauseMs?: number
  /** Speech shorter than this is a cough or a click, not a phrase. */
  minSpeechMs?: number
  /** Audio kept from before speech started, so the first syllable isn't cut. */
  preRollMs?: number
  /** A phrase is cut here even without a pause (well under DeepSeek's 120 s). */
  maxPhraseMs?: number
  /** Speech must be this many times louder than the room's noise. */
  ratio?: number
  /** And at least this loud, whatever the room. */
  floor?: number
  /** The first stretch only learns how loud the room is (a fan, a hum). */
  calibrateMs?: number
  /** Loud frames in a row before it counts as speech (a click is one frame). */
  onsetFrames?: number
}

export type SegmentEvent = { type: 'speech' } | { type: 'phrase'; samples: Float32Array; ms: number } | { type: 'dropped'; ms: number }

/**
 * Energy-based voice activity detection with an adaptive noise floor: feed it frames (about 20 ms
 * each) as they arrive; it says when speech starts and hands back each phrase when the speaker
 * pauses. Runs on the audio as it comes in, so nothing waits for the person to finish.
 */
export class Segmenter {
  private o: Required<SegmenterOptions>
  private noise = 0.004
  private pre: Float32Array[] = []
  private preMs = 0
  private speech: Float32Array[] = []
  private speechMs = 0
  private voicedMs = 0
  private quietMs = 0
  private talking = false
  private learnedMs = 0
  private learned: number[] = []
  private loud = 0

  constructor(
    private rate: number,
    opts: SegmenterOptions = {}
  ) {
    this.o = { pauseMs: 650, minSpeechMs: 280, preRollMs: 250, maxPhraseMs: 25_000, ratio: 3, floor: 0.012, calibrateMs: 300, onsetFrames: 2, ...opts }
  }

  /** Whether speech is going on right now. */
  get hearing(): boolean {
    return this.talking
  }

  /** The level speech has to reach now. */
  get threshold(): number {
    return Math.max(this.o.floor, this.noise * this.o.ratio)
  }

  push(frame: Float32Array): SegmentEvent[] {
    const ms = (frame.length / this.rate) * 1000
    const level = rms(frame)
    const out: SegmentEvent[] = []
    // First, a moment to hear the room: its noise level, whatever it is, becomes the baseline.
    if (this.learnedMs < this.o.calibrateMs) {
      this.learnedMs += ms
      this.learned.push(level)
      const sorted = [...this.learned].sort((a, b) => a - b)
      this.noise = sorted[Math.floor(sorted.length / 2)]
      this.keep(frame, ms)
      return out
    }
    const voiced = level >= this.threshold
    if (!this.talking) {
      // Keep learning the room: the noise floor follows quiet frames, slowly.
      if (!voiced) this.noise = this.noise * 0.95 + level * 0.05
      this.keep(frame, ms)
      this.loud = voiced ? this.loud + 1 : 0
      if (this.loud >= this.o.onsetFrames) {
        this.talking = true
        this.speech = [...this.pre]
        this.speechMs = this.preMs
        this.voicedMs = ms * this.loud
        this.quietMs = 0
        this.loud = 0
        this.pre = []
        this.preMs = 0
        out.push({ type: 'speech' })
      }
      return out
    }
    this.speech.push(frame)
    this.speechMs += ms
    if (voiced) {
      this.voicedMs += ms
      this.quietMs = 0
    } else this.quietMs += ms
    if (this.quietMs >= this.o.pauseMs || this.speechMs >= this.o.maxPhraseMs) out.push(this.cut())
    return out
  }

  /** The audio just before speech, so the first syllable isn't cut. */
  private keep(frame: Float32Array, ms: number) {
    this.pre.push(frame)
    this.preMs += ms
    while (this.pre.length > 1 && this.preMs - (this.pre[0].length / this.rate) * 1000 >= this.o.preRollMs) {
      this.preMs -= (this.pre.shift()!.length / this.rate) * 1000
    }
  }

  /** Hand over what was said so far (the person stopped listening mid-phrase). */
  flush(): SegmentEvent[] {
    return this.talking ? [this.cut()] : []
  }

  private cut(): SegmentEvent {
    const parts = this.speech
    const voiced = this.voicedMs
    const ms = Math.round(this.speechMs)
    this.talking = false
    this.speech = []
    this.speechMs = 0
    this.voicedMs = 0
    this.quietMs = 0
    if (voiced < this.o.minSpeechMs) return { type: 'dropped', ms }
    const total = parts.reduce((n, p) => n + p.length, 0)
    const samples = new Float32Array(total)
    let at = 0
    for (const p of parts) {
      samples.set(p, at)
      at += p.length
    }
    return { type: 'phrase', samples, ms }
  }
}

// ── what came back ──

/** The transcript as words to act on, or '' for noise, fillers and "thank you for watching". */
export function cleanTranscript(text: string | undefined | null): string {
  let t = String(text ?? '')
    .replace(/\[(?:[^\]]{0,40})\]|\((?:noise|music|silence|inaudible|laughs?)\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // Fillers at the start ("um, open notes" → "open notes").
  t = t.replace(/^(?:(?:um+|uh+|er+|erm|hmm+|ah+)[,.\s]+)+/i, '').trim()
  if (!/[\p{L}\p{N}]/u.test(t)) return ''
  if (/^(?:um+|uh+|er+|erm|hmm+|ah+|mm+)[.!?]?$/i.test(t)) return ''
  // What recognizers tend to "hear" in silence.
  if (/^(?:thank you\.?|thanks for watching[.!]?|thank you for watching[.!]?|you)$/i.test(t)) return ''
  return t
}

/** A spoken "stop" stops the task, as Esc twice does. Only the bare command, not a sentence that has it. */
export function isStopPhrase(text: string): boolean {
  return /^(?:(?:ok(?:ay)?|hey|worky)[,\s]+)?(?:stop|stop it|stop now|stop that|cancel|cancel that|never ?mind|abort|ruko|bas|band karo|रुको|बस)[.!]*$/i.test(text.trim())
}

/** What a failed speech-to-text call means, for the person. */
export function asrError(status: number, detail = ''): string {
  switch (status) {
    case 400:
      return 'DeepSeek couldn’t read that recording.'
    case 401:
    case 403:
      return 'DeepSeek didn’t accept the API key. Check it in Settings → General.'
    case 402:
      return 'Your DeepSeek balance is empty. Top it up to use voice.'
    case 408:
    case 504:
      return 'DeepSeek took too long to transcribe that. Try again.'
    case 413:
      return 'That was too long to transcribe in one go. Pause between sentences.'
    case 429:
      return 'Too many voice requests at once. Try again in a moment.'
    case 503:
      return 'DeepSeek’s speech service is busy. Try again in a moment.'
    default:
      return `Speech-to-text failed${status ? ` (${status})` : ''}${detail ? `: ${detail}` : '.'}`
  }
}
