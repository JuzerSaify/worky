import { useEffect } from 'react'
import { useApp } from '@/store/app'
import { botList, isDue, useBots } from '@/store/bots'
import { activeRunFor, useThreads } from '@/store/threads'
import { runBot } from '@/lib/run'

const TICK = 30_000

/**
 * Runs bots on their schedules while Worky is open. A bot already working is left alone; its
 * missed slot runs once it's free. Each run is said once, quietly, so the person knows.
 */
export function useBotScheduler() {
  useEffect(() => {
    const tick = () => {
      if (!useApp.getState().settings?.onboarded) return
      const now = Date.now()
      for (const bot of botList(useBots.getState().bots)) {
        if (!isDue(bot, now)) continue
        const thread = bot.threadId ? useThreads.getState().threads[bot.threadId] : undefined
        if (thread && activeRunFor(thread)) continue
        runBot(bot)
        useApp.getState().toast({ title: `${bot.emoji} ${bot.name} is running`, description: 'Its scheduled task: you’ll find the result in its chat.' })
      }
    }
    const first = setTimeout(tick, 4_000)
    const timer = setInterval(tick, TICK)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [])
}
