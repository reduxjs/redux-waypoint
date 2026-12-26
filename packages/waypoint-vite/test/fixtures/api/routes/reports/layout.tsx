import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { action, createContextKey } from '@reduxjs/waypoint'

type Module = typeof import('./layout')

const localKey = createContextKey<number>('reports')
const state = { requests: 0 }
let count = 0

export const middleware: RequestMiddleware<Module>[] = [
  async ({ context }, next) => {
    context.set(localKey, ++state.requests)
    const result = await next()
    result.headers.set('X-Reports', String(state.requests))
    result.headers.set('X-Count', String(count))
  },
]

export function loader({ context }: LoaderArgs) {
  for (count of [count + 1]) {
    const display = (count: number) => String(count)
    return { number: display(context.get(localKey)) }
  }

  throw new Error('Expected a count.')
}

export const actions = {
  save: action({ handler: () => ({ saved: true }) }),
}

export default function Reports({ data, children }: RouteProps<Module>) {
  return <section data-request={data.number}>{children}</section>
}
