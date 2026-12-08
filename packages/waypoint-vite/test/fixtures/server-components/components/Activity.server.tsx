import { readProject } from '../projects.server'

/** An async Server Component. It suspends until the project service answers. */
export async function Activity({ id }: { id: string }) {
  return <p id="activity">{await readProject(id, 'activity')}</p>
}
