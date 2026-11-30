import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, RotateCw } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS } from '@shared/types'
import { SKILL_SOURCE_LABEL, nativeAgents, skillPath, type SkillInfo } from '@shared/skills'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { cn, folderName, shortPath } from '@/lib/utils'

/** "Codex, OpenCode and Antigravity". */
function names(list: string[]): string {
  return list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}

function SkillRow({ s, share, off, onToggle }: { s: SkillInfo; share: boolean; off: boolean; onToggle: (on: boolean) => void }) {
  const native = nativeAgents(s.source)
  const others = PROVIDER_IDS.filter((p) => !native.includes(p)).map((p) => PROVIDERS[p].name)
  const reach = !share
    ? native.length
      ? `${names(native.map((p) => PROVIDERS[p].name))} only`
      : 'No agent loads this folder by itself'
    : off
      ? native.length
        ? `Not shared · ${names(native.map((p) => PROVIDERS[p].name))} still loads it`
        : 'Not shared'
      : 'All agents'
  return (
    <div className="flex items-start gap-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-[13.5px] font-medium">{s.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{SKILL_SOURCE_LABEL[s.source]}</span>
        </div>
        {s.description && <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{s.description}</p>}
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>{reach}</span>
          <span aria-hidden>·</span>
          <button className="truncate underline-offset-2 hover:text-foreground hover:underline" onClick={() => void window.worky.shell.showItem(s.path)} title={s.path}>
            {skillPath(s)}
          </button>
        </div>
      </div>
      {share && (
        <Switch
          checked={!off}
          onCheckedChange={onToggle}
          aria-label={`Share ${s.name}`}
          title={others.length ? `Tell ${names(others)} about this skill` : undefined}
          className="mt-0.5"
        />
      )}
    </div>
  )
}

/** Skills from every agent's skill folders, shared with all agents. */
export function SkillsSettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const threadProject = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.workspace : null))
  const project = threadProject ?? settings.workspace ?? null
  const [skills, setSkills] = useState<SkillInfo[] | null>(null)
  const [loading, setLoading] = useState(false)
  const cfg = settings.skills ?? { share: true, disabled: [] }

  const load = useCallback(
    async (force = false) => {
      setLoading(true)
      try {
        setSkills(await window.worky.skills.list(project, force))
      } finally {
        setLoading(false)
      }
    },
    [project]
  )
  useEffect(() => void load(), [load])

  const toggle = (s: SkillInfo, on: boolean) => {
    const disabled = on ? cfg.disabled.filter((p) => p !== s.path) : [...new Set([...cfg.disabled, s.path])]
    void update({ skills: { ...cfg, disabled } })
  }
  const mine = skills?.filter((s) => s.scope === 'user') ?? []
  const here = skills?.filter((s) => s.scope === 'project') ?? []

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-medium tracking-[-0.015em]">Skills</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Playbooks you wrote for any agent (a folder with a SKILL.md). Worky tells every agent about them, so a skill made for one works in all.
          </p>
        </div>
        <Button size="sm" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => void load(true)} disabled={loading}>
          <RotateCw className={cn(loading && 'animate-spin')} /> Rescan
        </Button>
      </div>
      <div className="mt-6 space-y-8">
        <div className="divide-y rounded-xl border bg-card px-5">
          <Field label="Share skills across agents" description="Each agent still loads its own folder. With this on, the others read a skill when a task matches it.">
            <Switch checked={cfg.share} onCheckedChange={(v) => void update({ skills: { ...cfg, share: v } })} aria-label="Share skills across agents" />
          </Field>
        </div>

        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-sm font-medium">Your skills</h3>
            <span className="text-xs text-muted-foreground">~/.claude/skills, ~/.codex/skills, ~/.agents/skills and more</span>
          </div>
          {skills === null ? (
            <div className="rounded-xl border px-4 py-4 text-[13px] text-muted-foreground">Looking for skills…</div>
          ) : mine.length === 0 ? (
            <div className="rounded-xl border border-dashed px-4 py-4 text-[13px] leading-relaxed text-muted-foreground">
              No skills yet. A skill is a folder with a SKILL.md that starts with a name and a description, for example{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-[12px]">~/.agents/skills/release-notes/SKILL.md</code>.
            </div>
          ) : (
            <div className="divide-y rounded-xl border bg-card px-4">
              {mine.map((s) => (
                <SkillRow key={s.path} s={s} share={cfg.share} off={cfg.disabled.includes(s.path)} onToggle={(on) => toggle(s, on)} />
              ))}
            </div>
          )}
        </section>

        {project && (
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="text-sm font-medium">In {folderName(project)}</h3>
              <button className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => void window.worky.shell.openPath(project)}>
                <FolderOpen className="size-3.5" /> {shortPath(project, 40)}
              </button>
            </div>
            {here.length === 0 ? (
              <div className="rounded-xl border border-dashed px-4 py-4 text-[13px] text-muted-foreground">This project has no skills of its own.</div>
            ) : (
              <div className="divide-y rounded-xl border bg-card px-4">
                {here.map((s) => (
                  <SkillRow key={s.path} s={s} share={cfg.share} off={cfg.disabled.includes(s.path)} onToggle={(on) => toggle(s, on)} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
