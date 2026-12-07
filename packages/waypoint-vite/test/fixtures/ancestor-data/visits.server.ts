const visits = new Map<string, number>()

/** Count the project's loads, so a page can tell one delivery's loader record from the next. */
export function nextVisit(id: string) {
  const visit = (visits.get(id) ?? 0) + 1
  visits.set(id, visit)

  return visit
}
