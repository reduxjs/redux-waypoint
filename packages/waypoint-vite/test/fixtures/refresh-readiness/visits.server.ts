const visits = new Map<string, number>()

/** Count a loader's runs, so a page can tell one delivery's loader record from the next. */
export function nextVisit(key: string) {
  const visit = (visits.get(key) ?? 0) + 1
  visits.set(key, visit)

  return visit
}
