/** Count a summary’s open tasks from the test’s project service. A read the test doesn’t hold succeeds. */
export async function readOpenTasks(id: string, signal: AbortSignal) {
  const response = await fetch(new URL(`/projects/${id}/summary`, process.env.PROJECT_SERVICE_ORIGIN), { signal })
  if (!response.ok) throw new Error(`The summary of ${id} is unavailable`)

  const summary = (await response.json()) as { openTasks: number }
  return summary.openTasks
}
