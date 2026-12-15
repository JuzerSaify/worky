import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASR_RATE, Segmenter, asrError, cleanTranscript, encodeWav, isStopPhrase, resample, rms, type SegmentEvent } from '@shared/voice'

const RATE = 48_000
const FRAME = RATE / 50 // 20 ms

/** A pretend microphone: silence, speech-like tone or room noise, in 20 ms frames. */
function audio(parts: Array<[kind: 'quiet' | 'talk' | 'hum', ms: number]>): Float32Array[] {
  const frames: Float32Array[] = []
  let t = 0
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (const [kind, ms] of parts) {
    for (let n = 0; n < ms / 20; n++) {
      const f = new Float32Array(FRAME)
      for (let i = 0; i < FRAME; i++, t++) {
        f[i] = kind === 'talk' ? 0.25 * Math.sin((2 * Math.PI * 220 * t) / RATE) : kind === 'hum' ? 0.04 * rand() : 0.001 * rand()
      }
      frames.push(f)
    }
  }
  return frames
}

function run(seg: Segmenter, frames: Float32Array[]): SegmentEvent[] {
  return frames.flatMap((f) => seg.push(f))
}

describe('voice: splitting speech at pauses', () => {
  it('hands back a phrase as soon as the speaker pauses, with the start kept', () => {
    const events = run(new Segmenter(RATE), audio([['quiet', 400], ['talk', 900], ['quiet', 900]]))
    expect(events.map((e) => e.type)).toEqual(['speech', 'phrase'])
    const phrase = events[1] as Extract<SegmentEvent, { type: 'phrase' }>
    // The 250 ms before speech, the speech, and the pause that ended it.
    expect(phrase.ms).toBeGreaterThanOrEqual(900 + 650)
    expect(phrase.ms).toBeLessThan(900 + 650 + 300)
    expect(phrase.samples.length).toBe(Math.round((phrase.ms / 1000) * RATE))
  })

  it('keeps one phrase through a short breath, and splits at a real pause', () => {
    const one = run(new Segmenter(RATE), audio([['quiet', 400], ['talk', 600], ['quiet', 300], ['talk', 600], ['quiet', 800]]))
    expect(one.filter((e) => e.type === 'phrase')).toHaveLength(1)
    const two = run(new Segmenter(RATE), audio([['quiet', 400], ['talk', 600], ['quiet', 1000], ['talk', 600], ['quiet', 800]]))
    expect(two.filter((e) => e.type === 'phrase')).toHaveLength(2)
  })

  it('drops a click or a cough', () => {
    const events = run(new Segmenter(RATE), audio([['quiet', 400], ['talk', 100], ['quiet', 800]]))
    expect(events.some((e) => e.type === 'phrase')).toBe(false)
    expect(events.some((e) => e.type === 'dropped')).toBe(true)
  })

  it('ignores a single loud frame', () => {
    const events = run(new Segmenter(RATE), audio([['quiet', 400], ['talk', 20], ['quiet', 800]]))
    expect(events).toEqual([])
  })

  it('learns a noisy room, so a steady hum isn’t speech', () => {
    const seg = new Segmenter(RATE)
    expect(run(seg, audio([['hum', 3000]]))).toEqual([])
    // Speech over the hum still counts.
    expect(run(seg, audio([['talk', 800], ['hum', 900]])).map((e) => e.type)).toEqual(['speech', 'phrase'])
  })

  it('cuts a long monologue into pieces well under DeepSeek’s 120 s', () => {
    const events = run(new Segmenter(RATE, { maxPhraseMs: 2_000 }), audio([['quiet', 400], ['talk', 5_000], ['quiet', 800]]))
    expect(events.filter((e) => e.type === 'phrase').length).toBeGreaterThanOrEqual(2)
  })

  it('sends what was said when listening stops mid-phrase', () => {
    const seg = new Segmenter(RATE)
    run(seg, audio([['quiet', 400], ['talk', 700]]))
    expect(seg.hearing).toBe(true)
    expect(seg.flush().map((e) => e.type)).toEqual(['phrase'])
    expect(seg.hearing).toBe(false)
    expect(seg.flush()).toEqual([])
  })
})

describe('voice: the audio DeepSeek reads', () => {
  it('writes mono 16-bit PCM WAV at 16 kHz', () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -0.5, 1, -1, 2]))
    const v = new DataView(wav.buffer)
    const str = (at: number, n: number) => String.fromCharCode(...wav.slice(at, at + n))
    expect(str(0, 4)).toBe('RIFF')
    expect(str(8, 4)).toBe('WAVE')
    expect(v.getUint16(20, true)).toBe(1) // PCM
    expect(v.getUint16(22, true)).toBe(1) // mono
    expect(v.getUint32(24, true)).toBe(ASR_RATE)
    expect(v.getUint16(34, true)).toBe(16)
    expect(v.getUint32(40, true)).toBe(12)
    expect(wav.length).toBe(44 + 12)
    expect([0, 1, 2, 3, 4, 5].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 16383, -16384, 32767, -32768, 32767])
  })

  it('resamples 48 kHz speech to 16 kHz', () => {
    const one = new Float32Array(48_000).map((_, i) => Math.sin(i / 10))
    const out = resample(one, 48_000)
    expect(out.length).toBe(16_000)
    expect(out[100]).toBeCloseTo(one[300], 5)
    expect(resample(one, 16_000)).toBe(one)
  })

  it('a phrase of 20 s fits DeepSeek’s 8 MiB limit many times over', () => {
    expect(encodeWav(new Float32Array(ASR_RATE * 20)).length).toBeLessThan(1_000_000)
  })

  it('measures loudness', () => {
    expect(rms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5)
    expect(rms(new Float32Array(0))).toBe(0)
  })
})

describe('voice: what came back', () => {
  it('drops noise, fillers and what recognizers hear in silence', () => {
    expect(cleanTranscript('')).toBe('')
    expect(cleanTranscript('[noise]')).toBe('')
    expect(cleanTranscript('Um.')).toBe('')
    expect(cleanTranscript('Thank you.')).toBe('')
    expect(cleanTranscript('...')).toBe('')
    expect(cleanTranscript('um, open Notepad')).toBe('open Notepad')
    expect(cleanTranscript('  open   the  sales sheet ')).toBe('open the sales sheet')
    expect(cleanTranscript('नोटपैड खोलो')).toBe('नोटपैड खोलो')
  })

  it('stops only on a bare stop command', () => {
    for (const s of ['stop', 'Stop.', 'stop it', 'OK, stop', 'cancel that', 'never mind', 'Worky, stop!', 'ruko', 'बस']) expect(isStopPhrase(s)).toBe(true)
    for (const s of ['stop the music in Spotify', 'cancel my 3pm meeting', 'bus timetable']) expect(isStopPhrase(s)).toBe(false)
  })

  it('explains speech-to-text failures plainly', () => {
    expect(asrError(413)).toMatch(/too long/)
    expect(asrError(401)).toMatch(/API key/)
    expect(asrError(402)).toMatch(/balance/)
    expect(asrError(503)).toMatch(/busy/)
    expect(asrError(500, 'boom')).toBe('Speech-to-text failed (500): boom')
  })
})

describe('voice: DeepSeek speech-to-text client', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  async function client(key: string | null = 'sk-test') {
    vi.doMock('../src/main/deepseek/key', () => ({ getDeepSeekKey: () => key }))
    vi.doMock('../src/main/settings', () => ({ getSettings: () => ({ deepseek: { baseUrl: 'https://api.deepseek.com' } }) }))
    return import('../src/main/deepseek/asr')
  }

  it('sends the WAV as multipart "file" with the chat key, and reads the transcript', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init })
        return new Response(JSON.stringify({ request_id: 'r', text: 'Open Notepad', duration_ms: 1200 }), { status: 200 })
      })
    )
    const { transcribe } = await client()
    const out = await transcribe(encodeWav(new Float32Array(1600)))
    expect(out).toMatchObject({ text: 'Open Notepad', durationMs: 1200 })
    expect(calls[0].url).toBe('https://api.deepseek.com/v1/tools/asr')
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer sk-test')
    const file = (calls[0].init.body as FormData).get('file') as Blob
    expect(file.type).toBe('audio/wav')
    expect(file.size).toBe(44 + 3200)
  })

  it('retries once when DeepSeek is busy, then explains', async () => {
    let n = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => (++n, new Response('{}', { status: 503 })))
    )
    const { transcribe } = await client()
    await expect(transcribe(encodeWav(new Float32Array(10)))).rejects.toThrow(/busy/)
    expect(n).toBe(2)
  })

  it('asks for the key when there is none', async () => {
    const { transcribe } = await client(null)
    await expect(transcribe(new Uint8Array(10))).rejects.toThrow(/API key/)
  })
})
