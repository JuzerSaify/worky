/** Why a run failed, in words a person can act on. */
export type FailureCode = 'no_key' | 'budget' | 'auth' | 'balance' | 'rate' | 'network' | 'server' | 'bad_request' | 'unknown'

export type FailureAction = 'retry' | 'settings' | 'topup' | 'budget'

export interface Failure {
  title: string
  hint: string
  actions: FailureAction[]
}

const FAILURES: Record<FailureCode, Failure> = {
  no_key: { title: 'Worky needs a DeepSeek key', hint: 'Add your API key in Settings → Agent. You can create one at platform.deepseek.com.', actions: ['settings'] },
  budget: { title: 'You’ve reached your monthly budget', hint: 'Worky stopped before starting so it stays within the limit you set. Raise or remove the budget to keep going.', actions: ['budget'] },
  auth: { title: 'DeepSeek didn’t accept your key', hint: 'The key may have been mistyped, revoked or expired. Paste it again in Settings → Agent.', actions: ['settings', 'retry'] },
  balance: { title: 'Your DeepSeek balance is empty', hint: 'Top up your DeepSeek account, then try again. Nothing was changed on your computer.', actions: ['topup', 'retry'] },
  rate: { title: 'DeepSeek is busy right now', hint: 'Worky retried a few times. Wait a minute, then try again.', actions: ['retry'] },
  network: { title: 'Worky couldn’t reach DeepSeek', hint: 'Check your internet connection, VPN or proxy, then try again.', actions: ['retry'] },
  server: { title: 'DeepSeek had a problem', hint: 'This is on DeepSeek’s side and usually passes quickly. Worky retried a few times already.', actions: ['retry'] },
  bad_request: { title: 'DeepSeek couldn’t take this request', hint: 'Try again. If it keeps happening, start a new chat or pick another model in the composer.', actions: ['retry', 'settings'] },
  unknown: { title: 'Something went wrong', hint: 'Try again. If it keeps happening, the details below help when reporting it.', actions: ['retry', 'settings'] }
}

/** Guesses the code for errors stored before codes existed. */
export function guessFailure(message: string): FailureCode {
  if (/needs a DeepSeek API key|No DeepSeek API key/i.test(message)) return 'no_key'
  if (/reached your budget/i.test(message)) return 'budget'
  if (/didn’t accept the API key|didn't accept the API key|\b401\b/i.test(message)) return 'auth'
  if (/balance is empty|\b402\b/i.test(message)) return 'balance'
  if (/rate limit|\b429\b/i.test(message)) return 'rate'
  if (/Couldn’t reach DeepSeek|Couldn't reach DeepSeek|connection to DeepSeek dropped|ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed/i.test(message)) return 'network'
  if (/answered 5\d\d/i.test(message)) return 'server'
  if (/rejected the request|\b400\b|\b422\b/i.test(message)) return 'bad_request'
  return 'unknown'
}

export function describeFailure(code: FailureCode | undefined, message: string): Failure {
  return FAILURES[code ?? guessFailure(message)] ?? FAILURES.unknown
}
