import { describe, expect, it } from 'vitest'
import { folderName, groupSidebar } from '@shared/sidebar'

const item = (id: string, at: number, workspace: string | null = null, pinned = false) => ({ id, at, workspace, pinned })

describe('sidebar groups', () => {
  it('puts pinned chats on top, projects by their newest chat, and the rest below', () => {
    const g = groupSidebar([
      item('a', 1, '/w/shop'),
      item('b', 5, '/w/blog'),
      item('c', 3, '/w/shop'),
      item('d', 9),
      item('e', 7, '/w/shop', true),
      item('f', 2)
    ])
    expect(g.pinned.map((i) => i.id)).toEqual(['e'])
    expect(g.projects.map((p) => [p.name, p.items.map((i) => i.id)])).toEqual([
      ['blog', ['b']],
      ['shop', ['c', 'a']]
    ])
    expect(g.loose.map((i) => i.id)).toEqual(['d', 'f'])
  })

  it('lists folders with no chats yet after the busy ones, once each', () => {
    const g = groupSidebar([item('a', 4, '/w/shop')], ['/w/new', '/w/shop', '/w/new', ''])
    expect(g.projects.map((p) => [p.path, p.items.length])).toEqual([
      ['/w/shop', 1],
      ['/w/new', 0]
    ])
  })

  it('names folders on any platform', () => {
    expect(folderName('/Users/me/code/shop/')).toBe('shop')
    expect(folderName('C:\\Users\\me\\blog')).toBe('blog')
  })
})
