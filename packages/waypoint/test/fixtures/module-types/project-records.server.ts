import { randomUUID } from 'node:crypto'

export type Update = { id: string; description: string }

/** A server-only read. The routes below the project name it by a type-only reference, so none of them import this. */
export function readProject(id: number) {
  return {
    name: `Project ${id}`,
    update: Promise.resolve<Update>({ id: randomUUID(), description: 'Created' }),
  }
}
