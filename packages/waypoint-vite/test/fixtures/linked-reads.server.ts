/** Read a project's detail from the test's project service. Reads that the test doesn't hold fail. */
export async function readDetail(id: string, signal: AbortSignal) {
  const response = await fetch(new URL(`/projects/${id}/detail`, process.env.PROJECT_SERVICE_ORIGIN), { signal })
  if (!response.ok) throw new Error('Private upstream failure')

  return response.text()
}
