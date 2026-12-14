import { describe, expect, it } from 'vitest'
import { EMPTY_BOT, isDue, nextRun, scheduleLabel, type Bot } from '../src/renderer/src/store/bots'

// Monday, December 14 2026, in local time.
const mon = (h: number, m = 0, day = 14) => new Date(2026, 11, day, h, m).getTime()
const bot = (patch: Partial<Bot>): Bot => ({ ...EMPTY_BOT, id: 'b', name: 'Test', task: 'Do it', createdAt: mon(8, 0, 7), ...patch })

describe('bot schedules', () => {
  it('runs a weekday bot at its time, once', () => {
    const b = bot({ schedule: 'weekdays', time: '08:30' })
    expect(isDue(b, mon(8, 0))).toBe(false)
    expect(isDue(b, mon(8, 31))).toBe(true)
    expect(isDue({ ...b, lastRun: mon(8, 31) }, mon(9, 0))).toBe(false)
  })

  it('skips weekends and does not replay old missed slots', () => {
    const b = bot({ schedule: 'weekdays', time: '08:30' })
    // Saturday the 19th: Friday's slot is more than 12 hours old.
    expect(isDue(b, mon(9, 0, 19))).toBe(false)
    expect(nextRun(b, mon(9, 0, 18))).toBe(mon(8, 30, 21))
  })

  it('catches up a slot missed a few hours ago', () => {
    const b = bot({ schedule: 'daily', time: '07:00', lastRun: mon(7, 0, 13) })
    expect(isDue(b, mon(11, 0))).toBe(true)
  })

  it('runs weekly bots on their day', () => {
    const b = bot({ schedule: 'weekly', day: 1, time: '09:00', lastRun: mon(9, 0) })
    expect(isDue(b, mon(10, 0))).toBe(false)
    expect(nextRun(b, mon(10, 0))).toBe(mon(9, 0, 21))
    expect(scheduleLabel(b)).toMatch(/^Mondays at/)
  })

  it('runs hourly bots an hour after the last run', () => {
    const b = bot({ schedule: 'hourly', createdAt: mon(8, 0) })
    expect(isDue(b, mon(8, 30))).toBe(false)
    expect(isDue(b, mon(9, 1))).toBe(true)
    expect(isDue({ ...b, lastRun: mon(9, 1) }, mon(9, 30))).toBe(false)
  })

  it('never runs paused or on-demand bots by itself', () => {
    expect(isDue(bot({ schedule: 'daily', time: '08:30', paused: true }), mon(8, 31))).toBe(false)
    const off = bot({ schedule: 'off' })
    expect(isDue(off, mon(12, 0))).toBe(false)
    expect(nextRun(off, mon(12, 0))).toBeNull()
    expect(scheduleLabel(off)).toBe('On demand')
  })
})
