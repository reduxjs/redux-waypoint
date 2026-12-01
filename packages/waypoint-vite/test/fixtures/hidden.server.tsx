import type { SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./hidden.server')

export function loader() {
  return { title: new Promise<string>(() => {}) }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { title: read(loaderData.title) }
}

export function Pending(): never {
  throw new globalThis.Error('An unreachable Server Component pending view ran')
}

export function Error(): never {
  throw new globalThis.Error('An unreachable Server Component error view ran')
}

export default function Hidden(): never {
  throw new globalThis.Error('An unreachable Server Component ran')
}
