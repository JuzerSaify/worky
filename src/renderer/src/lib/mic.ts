import { ASR_RATE, Segmenter, encodeWav, resample, rms, type SegmentEvent } from '@shared/voice'

/**
 * The microphone, split into phrases as the person speaks. Each phrase comes out as a ready
 * 16 kHz WAV the moment they pause, while the mic keeps listening for the next one.
 */
export interface MicEvents {
  /** Speech started (for the "hearing you" state). */
  speech(): void
  /** A phrase ended: a WAV to transcribe, and how long it was. */
  phrase(wav: Uint8Array, ms: number): void
  /** Input loudness, about 20 times a second (0..1), for the level meter. */
  level(value: number): void
}

const FRAME_MS = 20

export class Mic {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: ScriptProcessorNode | null = null
  private seg: Segmenter | null = null
  private carry: Float32Array = new Float32Array(0)
  private lastLevel = 0

  constructor(private on: MicEvents) {}

  get running(): boolean {
    return Boolean(this.ctx)
  }

  async start(): Promise<void> {
    if (this.ctx) return
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    })
    const ctx = new AudioContext()
    this.ctx = ctx
    const rate = ctx.sampleRate
    this.seg = new Segmenter(rate)
    const frame = Math.round((rate * FRAME_MS) / 1000)
    const source = ctx.createMediaStreamSource(this.stream)
    // ScriptProcessor keeps running while the window is minimized or hidden in the tray, which is
    // when voice is used most (Worky steps aside to work in other apps).
    const node = ctx.createScriptProcessor(2048, 1, 1)
    const mute = ctx.createGain()
    mute.gain.value = 0
    node.onaudioprocess = (ev) => {
      const input = ev.inputBuffer.getChannelData(0)
      const all = new Float32Array(this.carry.length + input.length)
      all.set(this.carry)
      all.set(input, this.carry.length)
      let at = 0
      for (; at + frame <= all.length; at += frame) this.feed(all.slice(at, at + frame), rate)
      this.carry = all.slice(at)
    }
    source.connect(node)
    node.connect(mute)
    mute.connect(ctx.destination)
    this.node = node
  }

  /** Stop listening; a phrase in progress is still sent. */
  stop() {
    if (this.seg) for (const e of this.seg.flush()) this.emit(e, this.ctx?.sampleRate ?? ASR_RATE)
    this.node?.disconnect()
    this.node = null
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    void this.ctx?.close().catch(() => {})
    this.ctx = null
    this.seg = null
    this.carry = new Float32Array(0)
    this.on.level(0)
  }

  private feed(frame: Float32Array, rate: number) {
    const now = performance.now()
    if (now - this.lastLevel > 50) {
      this.lastLevel = now
      this.on.level(Math.min(1, rms(frame) * 8))
    }
    for (const e of this.seg?.push(frame) ?? []) this.emit(e, rate)
  }

  private emit(e: SegmentEvent, rate: number) {
    if (e.type === 'speech') this.on.speech()
    else if (e.type === 'phrase') this.on.phrase(encodeWav(resample(e.samples, rate, ASR_RATE), ASR_RATE), e.ms)
  }
}
