/**
 * Server Components and component loaders read a project from the service that the tests run. Only the RSC build has
 * this module.
 */
export async function readProject(id: string, field: 'activity' | 'detail' | 'status') {
  const url = new URL(`/projects/${encodeURIComponent(id)}/${field}`, process.env.PROJECT_SERVICE_ORIGIN)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`The project service failed to answer (server-helper-only).`)

  return response.text()
}
