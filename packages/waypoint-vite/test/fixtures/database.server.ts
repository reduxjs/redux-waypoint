import path from 'node:path'

export interface Project {
  name: string
}

export function lookup(name: string): Project {
  return { name: path.basename(name) }
}

export function loadIndex() {
  return { name: lookup('/db/index').name }
}
