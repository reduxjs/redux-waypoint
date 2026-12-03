import { setTimeout as delay } from 'node:timers/promises'

const projects = [
  {
    id: '42',
    name: 'Trail atlas',
    description: 'A field guide to the local trail network.',
    update: 'The north loop is now on the map.',
  },
  {
    id: 'café',
    name: 'Coffee map',
    description: 'A neighborhood directory of coffee shops.',
    update: 'Two new cafés joined the directory.',
  },
]

export async function listProjects() {
  return projects.map(({ id, name }) => ({ id, name }))
}

export async function findProject(id: string, demo: 'normal' | 'slow' | 'error') {
  if (demo === 'slow' || demo === 'error') await delay(400)
  if (demo === 'error') throw new Error('Simulated project lookup failure')

  const project = projects.find((project) => project.id === id)
  if (!project) return undefined

  // The project can render as soon as it is found. Its nested update has a separate Suspense boundary.
  return { ...project, update: demo === 'slow' ? delay(400, project.update) : Promise.resolve(project.update) }
}
