import { loader as loadRecord } from './raw'

/** Flight preserves explicit typed arrays. A Buffer nested in an object can call its toJSON method. */
export function loader() {
  const raw = loadRecord()
  const projectRow = (row: typeof raw.row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    bytes: Uint8Array.from(row.bytes),
  })

  const project = projectRow(raw.row)
  return {
    project: Promise.resolve(project),
    byId: new Map([[project.id, project]]),
    tags: new Set([project.name]),
    nested: { later: raw.nested.later.then(projectRow) },
    samples: raw.samples,
  }
}
