/** The reports' session token. Only the Set-Cookie header may have it, never the page or its data. */
export const reportSessionToken = 'report-session-sentinel'

const titles = new Map([
  ['q3', 'Third quarter'],
  ['slow', 'Slow report'],
  ['archived', 'Archived report'],
])

export function findReport(id: string) {
  const title = titles.get(id)
  return title ? { id, title } : null
}
