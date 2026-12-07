import { setTimeout as delay } from 'node:timers/promises'

/**
 * Sample projects in this server's memory. The summary and activity reads below wait on purpose, standing in for slow
 * services, so you can watch the page stream in. The `.server` suffix keeps this module out of the browser.
 */
export type Project = { id: string; name: string; owner: string; archived: boolean }

export type Summary = { openTasks: number; completedTasks: number; health: 'on track' | 'at risk' }

export type ActivityEntry = { id: number; when: string; text: string }

const projects: Project[] = [
  { id: 'atlas', name: 'Atlas', owner: 'Priya', archived: false },
  { id: 'beacon', name: 'Beacon', owner: 'Marcus', archived: false },
  { id: 'comet', name: 'Comet', owner: 'Lena', archived: true },
]

const summaries: Record<string, Summary> = {
  atlas: { openTasks: 12, completedTasks: 30, health: 'on track' },
  beacon: { openTasks: 7, completedTasks: 4, health: 'at risk' },
}

const activity: Record<string, ActivityEntry[]> = {
  atlas: [
    { id: 1, when: 'Today', text: 'Priya merged the search redesign.' },
    { id: 2, when: 'Yesterday', text: 'Sam closed 4 tasks.' },
  ],
  beacon: [
    { id: 1, when: 'Today', text: 'Marcus moved the launch to next week.' },
    { id: 2, when: 'Monday', text: 'Ana reported a crash on sign-in.' },
  ],
  comet: [{ id: 1, when: 'Last year', text: 'Lena archived the project.' }],
}

export function listProjects(): Project[] {
  return structuredClone(projects)
}

/** Throws for an unknown ID, so the project page shows its `Error` view. */
export function getProject(id: string): Project {
  const project = projects.find((project) => project.id === id)
  if (!project) throw new Error('There is no project with that ID.')
  return structuredClone(project)
}

/** About 0.8 seconds. An archived project has no metrics, so its summary always fails. */
export async function readSummary(id: string, signal: AbortSignal): Promise<Summary> {
  await delay(800, undefined, { signal })

  const summary = summaries[id]
  if (!summary) throw new Error('This project is archived and has no metrics.')
  return structuredClone(summary)
}

/** About 2 seconds. */
export async function readActivity(id: string, signal: AbortSignal): Promise<ActivityEntry[]> {
  await delay(2_000, undefined, { signal })

  return structuredClone(activity[id] ?? [])
}
