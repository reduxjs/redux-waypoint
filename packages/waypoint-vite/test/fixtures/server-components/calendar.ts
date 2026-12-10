/** Shared by the server route and the interactive agenda. */
export function dayOf(start: Date) {
  return start.toISOString().slice(0, 10)
}
