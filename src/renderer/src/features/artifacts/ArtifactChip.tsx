import { ChevronRight } from '@/components/icons'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { cn } from '@/lib/utils'
import { ARTIFACT_META, ArtifactIcon } from './meta'

/** In a reply: the artifact it published. Opens it in the workspace panel. */
export function ArtifactChip({ threadId, id, version }: { threadId: string; id: string; version: number }) {
  const artifact = useThreads((s) => s.threads[threadId]?.artifacts?.[id])
  const showArtifact = useApp((s) => s.showArtifact)
  const active = useApp((s) => s.panelOpen && s.panelTab === 'artifacts' && s.artifactSel?.id === id && s.artifactSel.threadId === threadId)
  if (!artifact) return null
  const meta = ARTIFACT_META[artifact.type]
  return (
    <button
      onClick={() => showArtifact(threadId, id, version)}
      className={cn(
        'group/chip flex w-full min-w-0 items-center gap-3 rounded-2xl border bg-card p-2.5 pr-3.5 text-left shadow-xs transition-all hover:border-foreground/15 hover:shadow-sm',
        active && 'border-foreground/20 ring-1 ring-foreground/5'
      )}
    >
      <ArtifactIcon type={artifact.type} className="size-10 rounded-xl [&_svg]:size-5" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{artifact.title}</span>
        <span className="block text-[12px] text-muted-foreground">
          {meta.label}
          {version > 1 ? ` · Version ${version}` : ''}
        </span>
      </span>
      <span className="flex items-center gap-1 text-[12px] font-medium text-muted-foreground transition-colors group-hover/chip:text-foreground">
        Open <ChevronRight className="size-3.5 transition-transform group-hover/chip:translate-x-0.5" />
      </span>
    </button>
  )
}
