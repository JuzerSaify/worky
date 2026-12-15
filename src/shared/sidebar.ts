/**
 * How the sidebar groups conversations: pinned ones on top, then each project (folder) with its
 * chats, then the chats that belong to no project. Pure, so it can be tested without the app.
 */
export interface SidebarItem {
  id: string
  /** Last activity, for ordering. */
  at: number
  /** The project folder, or null for none. Bots never sit in a project. */
  workspace: string | null
  pinned: boolean
}

export interface SidebarProject<T extends SidebarItem> {
  path: string
  name: string
  items: T[]
  /** The newest activity in the project. */
  at: number
}

export interface SidebarGroups<T extends SidebarItem> {
  pinned: T[]
  projects: SidebarProject<T>[]
  loose: T[]
}

export const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/**
 * Pinned items keep their own order (newest first) and leave their project; projects are ordered
 * by their newest chat, and so are the chats inside them. `extraProjects` are folders to list
 * even with no chats yet (a project just opened), after the busy ones.
 */
export function groupSidebar<T extends SidebarItem>(items: T[], extraProjects: string[] = []): SidebarGroups<T> {
  const newest = (a: { at: number }, b: { at: number }) => b.at - a.at
  const pinned = items.filter((i) => i.pinned).sort(newest)
  const byPath = new Map<string, T[]>()
  const loose: T[] = []
  for (const i of items) {
    if (i.pinned) continue
    if (i.workspace) {
      const list = byPath.get(i.workspace) ?? []
      list.push(i)
      byPath.set(i.workspace, list)
    } else loose.push(i)
  }
  const projects: SidebarProject<T>[] = [...byPath].map(([path, list]) => {
    const sorted = list.sort(newest)
    return { path, name: folderName(path), items: sorted, at: sorted[0]?.at ?? 0 }
  })
  projects.sort(newest)
  for (const path of extraProjects) {
    if (!path || byPath.has(path) || projects.some((p) => p.path === path)) continue
    projects.push({ path, name: folderName(path), items: [], at: 0 })
  }
  return { pinned, projects, loose: loose.sort(newest) }
}

/** How many chats a project shows before "Show more". */
export const PROJECT_PREVIEW = 5
