/** @type {typeof import('./index.js').findProject} */
export const findProject = (id) => ({
  id,
  name: `Project ${id}`,
  createdAt: new Date(0),
  bytes: Buffer.from(id),
})
