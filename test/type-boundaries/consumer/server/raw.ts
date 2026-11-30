import { findProject } from 'waypoint-probe-db'

/** Ordinary inference retains the driver's named row and its Node Buffer. */
export function loader(id = '42') {
  const row = findProject(id)
  return {
    row,
    blob: Buffer.from(row.name),
    nested: { later: Promise.resolve(row) },
    published: row.createdAt,
    samples: new Uint16Array([1, 2]),
  }
}
