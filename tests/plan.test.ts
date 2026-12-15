import { describe, expect, it } from 'vitest'
import { parseProposedPlan, shouldPlanFirst } from '@shared/agent'

describe('reading a proposed plan', () => {
  it('keeps the summary and tidy steps', () => {
    const plan = parseProposedPlan('```json\n{"act": true, "summary": "Sort Downloads by type.", "steps": ["1. List the files in Downloads", "- Make folders for Images, Documents and Installers", "Move each file into its folder", "Check nothing was left behind"]}\n```')
    expect(plan).toEqual({
      summary: 'Sort Downloads by type.',
      steps: ['List the files in Downloads', 'Make folders for Images, Documents and Installers', 'Move each file into its folder', 'Check nothing was left behind']
    })
  })

  it('skips a plan for questions, one-step jobs and unreadable replies', () => {
    expect(parseProposedPlan('{"act": false, "summary": "", "steps": []}')).toBeNull()
    expect(parseProposedPlan('{"act": true, "steps": ["Open Notepad"]}')).toBeNull()
    expect(parseProposedPlan('not json')).toBeNull()
  })

  it('caps long plans', () => {
    const steps = Array.from({ length: 12 }, (_, i) => `Step ${i + 1}`)
    expect(parseProposedPlan(JSON.stringify({ act: true, steps }))?.steps).toHaveLength(8)
  })
})

describe('when to show the plan first', () => {
  it('asks first for work on the computer, its files and the web', () => {
    expect(shouldPlanFirst('auto', { category: 'computer', effort: 'medium' })).toBe(true)
    expect(shouldPlanFirst('auto', { category: 'files', effort: 'low' })).toBe(true)
    expect(shouldPlanFirst('auto', { category: 'browser', effort: 'medium' })).toBe(true)
  })

  it('starts right away for questions, research, writing and ordinary code work', () => {
    expect(shouldPlanFirst('auto', { category: 'quick', effort: 'low' })).toBe(false)
    expect(shouldPlanFirst('auto', { category: 'research', effort: 'high' })).toBe(false)
    expect(shouldPlanFirst('auto', { category: 'writing', effort: 'medium' })).toBe(false)
    expect(shouldPlanFirst('auto', { category: 'code', effort: 'high' })).toBe(false)
    expect(shouldPlanFirst('auto', { category: 'architecture', effort: 'xhigh' })).toBe(true)
  })

  it('follows Always and Off, and doesn’t re-plan a follow-up', () => {
    expect(shouldPlanFirst('always', { category: 'code', effort: 'low' })).toBe(true)
    expect(shouldPlanFirst('always', { category: 'quick', effort: 'low' })).toBe(false)
    expect(shouldPlanFirst('off', { category: 'computer', effort: 'max' })).toBe(false)
    expect(shouldPlanFirst('auto', { category: 'computer', effort: 'medium' }, true)).toBe(false)
  })
})
