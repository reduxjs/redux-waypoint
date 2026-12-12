import type { AppStore } from './store'

import { serviceConfigured } from './store'

/** A browser-supplied ID must name a single project in the service URL. */
export function checkProjectId(id: unknown) {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error('Invalid project ID')
}

/** Read a text field from the project service that the tests run. A test can hold each read and answer it later. */
export async function readProjectText(id: string, field: 'detail' | 'update', request: Request) {
  const resource = new URL(`/projects/${encodeURIComponent(id)}/${field}`, process.env.PROJECT_SERVICE_ORIGIN)
  const response = await fetch(resource, { signal: request.signal })
  if (!response.ok) throw new Error(`The project service failed to read the ${field} (${response.status})`)

  return response.text()
}

/** Put the project service origin in Redux, so the browser's queries read the same service as the server's. */
export function configureService(store: AppStore) {
  store.dispatch(serviceConfigured(process.env.PROJECT_SERVICE_ORIGIN ?? ''))
}

export type ProjectStatus = 'active' | 'paused'

/**
 * What the project's actions change. It lasts as long as the server process, so only a page that the server renders
 * after an action shows its change.
 */
type ProjectRecord = { name: string; status: ProjectStatus; latestProgress: string | null }

const projects = new Map<string, ProjectRecord>()

export function readProject(id: string): ProjectRecord {
  return projects.get(id) ?? { name: `Project ${id}`, status: 'active', latestProgress: null }
}

export function updateProject(id: string, change: Partial<ProjectRecord>) {
  projects.set(id, { ...readProject(id), ...change })
}
