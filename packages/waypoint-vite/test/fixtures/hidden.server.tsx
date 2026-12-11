import type { SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./hidden.server')

export function loader() {
  return { title: new Promise<string>(() => {}) }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { title: read(loaderData.title) }
}

export function Pending() {
  // Flight can prepare this fallback without inserting it into the page.
  return <p>Hidden Server Component pending</p>
}

export function ErrorBoundary(): never {
  throw new Error('An unreachable Server Component error view ran')
}

export default function Hidden(): never {
  throw new Error('An unreachable Server Component ran')
}
