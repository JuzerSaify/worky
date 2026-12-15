import type { ReactNode } from 'react'
import { Calendar, FileText, FolderTree, Monitor, Sheet, TextCursorInput } from '@/components/icons'

/** A task a new user can run in one click. Each is safe to try: file and computer tasks show their plan first (unless that is turned off), and none deletes anything. */
export interface ReadyTask {
  id: string
  title: string
  detail: string
  icon: ReactNode
  prompt: string
}

export const READY_TASKS: ReadyTask[] = [
  {
    id: 'downloads',
    title: 'Organise my Downloads',
    detail: 'Sorts files into folders by type',
    icon: <FolderTree />,
    prompt:
      'Organise my Downloads folder by file type: put images, documents, installers, archives, audio and video into their own folders. Leave anything modified in the last day where it is, and tell me what moved.'
  },
  {
    id: 'rename',
    title: 'Rename photos by date',
    detail: 'Names each one by the day it was taken',
    icon: <Calendar />,
    prompt:
      'Rename the photos in my Pictures folder to the date they were taken, like "2026-05-14 001.jpg". Show me ten example renames first and wait for my OK before renaming the rest.'
  },
  {
    id: 'pdf',
    title: 'Summarise a PDF',
    detail: 'The key points of a long document',
    icon: <FileText />,
    prompt: 'Find the most recent PDF in my Downloads folder and summarise it: what it is, the key points, any dates or amounts, and anything I need to do.'
  },
  {
    id: 'sheet',
    title: 'Turn a CSV into a report',
    detail: 'Totals, trends and a clean summary',
    icon: <Sheet />,
    prompt: 'Find the most recent CSV or Excel file in my Downloads or Documents folder, explain what is in it, and write a short report with the totals and trends that stand out.'
  },
  {
    id: 'form',
    title: 'Fill in a form for me',
    detail: 'On a website, while you watch',
    icon: <TextCursorInput />,
    prompt: 'Help me fill in a form on a website. Ask me which page and what to enter, then fill it in step by step and stop before you submit anything.'
  },
  {
    id: 'notepad',
    title: 'Write a note on my desktop',
    detail: 'Opens an app and types for you',
    icon: <Monitor />,
    prompt: 'Use my computer to open Notepad (TextEdit on a Mac) and write a short to-do list for today with three placeholder items, then save it to my Desktop as "Today.txt".'
  }
]
