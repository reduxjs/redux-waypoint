import { readProject } from './projects.server'

/** A plain module that reaches a server helper. Client code can't import it. */
export const readName = (id: string) => readProject(id, 'detail')
