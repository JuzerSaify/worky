# Live DeepSeek checks

Most of Worky's tests replace DeepSeek with recorded answers, so they're fast and free. They
can't notice when DeepSeek itself changes: a model is retired, a field is renamed, or thinking
mode starts to need something new. That's what the live checks are for. They make a few small,
real calls to the DeepSeek API:

- The key is accepted, and every model Worky offers is still listed.
- The balance comes back in the shape Worky reads.
- Each model streams a short answer.
- With thinking on, the model calls a tool and carries on after the result, with its reasoning
  passed back as DeepSeek requires.
- A JSON answer parses.
- A whole run, with Worky's own instructions and tools, writes a file in a temporary folder and
  reads it back. The fact check runs too.
- Plan first: a plan is proposed, and nothing runs when it isn't approved.

A full run uses a few thousand tokens on DeepSeek Flash, well under one US cent.

## When they run

- **Before every release.** On `main` and `v*` tags, the build runs them after the normal tests.
  If they fail, the Windows installer is not built or published.
- **Every night**, at 20:37 UTC, outside DeepSeek's peak-price hours.
- **By hand**: Actions → *Live DeepSeek checks* → *Run workflow*.

Branches and pull requests don't run them, so the key is never offered to code that hasn't
reached `main`.

Until the secret below exists, the checks are skipped (with a note in the run's summary) and
releases go out as before.

## Add the key (once)

Use a DeepSeek key made just for this, so you can revoke it without touching the one Worky
uses on your computer.

1. At [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys), create a key
   and name it `worky-ci`. Copy it.
2. On GitHub, open the repository's **Settings → Secrets and variables → Actions**.
3. Choose **New repository secret**. Name: `DEEPSEEK_API_KEY`. Secret: paste the key.
   Choose **Add secret**.
4. To check it, open **Actions → Live DeepSeek checks → Run workflow**. It takes about two
   minutes and should end green.

GitHub keeps the secret encrypted and hides it in logs. Workflows from forks and pull requests
can't read it.

To replace the key, edit the secret. To stop the checks, delete it.

## Run them on your computer

```sh
DEEPSEEK_API_KEY=sk-... npm run test:live
```

On Windows PowerShell:

```powershell
$env:DEEPSEEK_API_KEY = "sk-..."; npm run test:live
```

`DEEPSEEK_BASE_URL` points them at a different OpenAI-compatible endpoint, if you use one.

## When they fail

The step's log names the check that failed and why. Each check is retried once, so a passing
network hiccup doesn't fail the run.

- **"DeepSeek no longer lists …"**: a model was renamed or retired. Update `DEEPSEEK_MODELS`
  and the retired-name map in `src/shared/models.ts`.
- **401**: the key was revoked or mistyped. Replace the secret.
- **402**: the account is out of credit. Top up at platform.deepseek.com.
- **429 or 5xx**: DeepSeek is busy or down. Re-run the job later.
