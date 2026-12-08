import { readProject } from '../projects.server'

export async function Detail({ id }: { id: string }) {
  return <p id="detail">{await readProject(id, 'detail')}</p>
}
