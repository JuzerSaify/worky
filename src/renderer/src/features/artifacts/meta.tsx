import type { ReactNode } from 'react'
import { AppWindow, Atom, CodeXml, FileText, Shapes, Sheet, Workflow } from '@/components/icons'
import type { ArtifactType } from '@shared/types'
import { cn } from '@/lib/utils'

export const ARTIFACT_META: Record<ArtifactType, { label: string; icon: ReactNode; tint: string; preview: boolean }> = {
  html: { label: 'Web page', icon: <AppWindow />, tint: 'text-sky-600 bg-sky-500/10 dark:text-sky-400', preview: true },
  react: { label: 'App', icon: <Atom />, tint: 'text-violet-600 bg-violet-500/10 dark:text-violet-400', preview: true },
  markdown: { label: 'Document', icon: <FileText />, tint: 'text-zinc-700 bg-zinc-500/10 dark:text-zinc-300', preview: true },
  mermaid: { label: 'Diagram', icon: <Workflow />, tint: 'text-emerald-600 bg-emerald-500/10 dark:text-emerald-400', preview: true },
  svg: { label: 'Image', icon: <Shapes />, tint: 'text-amber-600 bg-amber-500/10 dark:text-amber-400', preview: true },
  csv: { label: 'Table', icon: <Sheet />, tint: 'text-teal-600 bg-teal-500/10 dark:text-teal-400', preview: true },
  code: { label: 'Code', icon: <CodeXml />, tint: 'text-rose-600 bg-rose-500/10 dark:text-rose-400', preview: false }
}

export function ArtifactIcon({ type, className }: { type: ArtifactType; className?: string }) {
  const m = ARTIFACT_META[type]
  return <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4', m.tint, className)}>{m.icon}</span>
}
