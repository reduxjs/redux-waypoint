import path from 'node:path'
import * as v from 'valibot'

export const projectParams = v.object({ id: v.string() })

export interface Project {
  name: string
}

export function lookup(name: string): Project {
  return { name: path.basename(name) }
}

export function loadIndex() {
  return { name: lookup('/db/index').name }
}
