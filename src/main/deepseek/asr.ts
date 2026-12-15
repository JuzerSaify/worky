import { ASR_MAX_BYTES, asrError } from '@shared/voice'
import { baseUrl } from './api'
import { getDeepSeekKey } from './key'

/**
 * DeepSeek speech-to-text (POST /v1/tools/asr): one WAV in, the transcript out. Same API key as
 * chat. The language is detected from the audio. No streaming: Worky sends each phrase as soon as
 * the speaker pauses, so the first words are acted on while they keep talking.
 */
export interface Transcript {
  text: string
  durationMs: number
  /** How long DeepSeek took, in ms. */
  tookMs: number
}

export class AsrError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
  }
}

export async function transcribe(wav: Uint8Array, signal?: AbortSignal): Promise<Transcript> {
  const key = getDeepSeekKey()
  if (!key) throw new AsrError('Add your DeepSeek API key first (Settings → General). Voice uses the same key.', 401)
  if (wav.byteLength > ASR_MAX_BYTES) throw new AsrError(asrError(413), 413)
  const url = `${baseUrl().replace(/\/v1$/, '')}/v1/tools/asr`
  const t0 = Date.now()
  for (let attempt = 0; ; attempt++) {
    const form = new FormData()
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
    let res: Response
    try {
      res = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal: signal ?? AbortSignal.timeout(30_000) })
    } catch (err) {
      if (signal?.aborted) throw err
      if (attempt < 1) continue
      throw new AsrError('Couldn’t reach DeepSeek to transcribe. Check your connection.', 0)
    }
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { text?: string; duration_ms?: number }
      return { text: String(body.text ?? ''), durationMs: Number(body.duration_ms) || 0, tookMs: Date.now() - t0 }
    }
    // Busy or rate-limited: one quick retry, then say so.
    if ((res.status === 503 || res.status === 429) && attempt < 1) {
      await new Promise((r) => setTimeout(r, 800))
      continue
    }
    const detail = await res
      .json()
      .then((b: any) => String(b?.error?.message ?? b?.message ?? ''))
      .catch(() => '')
    throw new AsrError(asrError(res.status, detail.slice(0, 160)), res.status)
  }
}
