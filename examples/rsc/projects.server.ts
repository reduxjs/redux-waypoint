import type { LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from './store'

import { setTimeout as delay } from 'node:timers/promises'

import { rename, serviceConfigured } from './store'

/**
 * A project service can supply live details, updates and activity. The example also runs with local sample data, and
 * `?demo=slow` delays the local update and activity by two seconds.
 */
export async function readProjectText(id: string, field: 'detail' | 'update' | 'activity', request: Request) {
  const origin = process.env.PROJECT_SERVICE_ORIGIN
  if (origin) {
    const resource = new URL(`/projects/${encodeURIComponent(id)}/${field}`, origin)
    const response = await fetch(resource, { signal: request.signal })
    if (!response.ok) throw new Error(`Project service failed to read ${field} (${response.status})`)
    return response.text()
  }

  if (field === 'detail') return `Server detail for ${id}`
  if (new URL(request.url).searchParams.get('demo') === 'slow')
    await delay(2_000, undefined, { signal: request.signal })
  return field === 'update' ? `Update for ${id}` : `Recent activity for ${id}`
}

/** Edited project details, which replace the project service's own until the server process ends. */
const projectDetails = new Map<string, string>()

export async function readProjectDetail(id: string, request: Request) {
  return projectDetails.get(id) ?? readProjectText(id, 'detail', request)
}

export function editProjectDetail(id: string, detail: string) {
  projectDetails.set(id, detail)
  return detail
}

/** The progress that members logged for each project, oldest first. It lasts as long as the server process. */
const progressLogs = new Map<string, readonly string[]>()

export function readProjectProgress(id: string) {
  return progressLogs.get(id) ?? []
}

export function logProjectProgress(id: string, entry: string) {
  progressLogs.set(id, [...readProjectProgress(id), entry])
  return entry
}

/** Project names last as long as the server process. A real application keeps them in a database. */
const projectNames = new Map<string, string>()

export function readProjectName(id: string) {
  return projectNames.get(id) ?? `Project ${id}`
}

export function renameProject(id: string, name: string) {
  projectNames.set(id, name)
  return name
}

export type ProjectStatus = 'active' | 'paused'

/** Project statuses, like names, last as long as the server process. */
const projectStatuses = new Map<string, ProjectStatus>()

export function readProjectStatus(id: string) {
  return projectStatuses.get(id) ?? 'active'
}

export function setProjectStatus(id: string, status: ProjectStatus) {
  projectStatuses.set(id, status)
  return status
}

/** Put the project service origin in Redux, so loaders and the browser query the same service. */
export function configureService(store: AppStore) {
  store.dispatch(serviceConfigured(process.env.PROJECT_SERVICE_ORIGIN ?? ''))
}

export function loadProject({ params, request, store }: LoaderArgs<unknown, AppStore>) {
  const id = params.id
  if (!id) throw new Error('Expected a project ID')

  store.dispatch(rename(`Project ${id}`))
  const baseRevision = store.getState().project.revision

  return {
    id,
    name: readProjectName(id),
    status: readProjectStatus(id),
    update: readProjectText(id, 'update', request).then((description) => ({
      baseRevision,
      title: `Updated ${id}`,
      description,
    })),
  }
}
