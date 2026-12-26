import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { createContextKey } from '@reduxjs/waypoint'

import { heading } from '../heading.server'
import { requestNumber, visits } from '../state.server'

type Module = typeof import('./layout.server')

const localKey = createContextKey<number>('layout')
let requests = 0

export const middleware: RequestMiddleware<Module>[] = [
  ({ context }) => {
    context.set(requestNumber, ++requests)
    context.set(localKey, requests)
  },
]

function makeLoader() {
  return ({ context }: LoaderArgs) => {
    requests++
    visits.pages++
    return { number: context.get(localKey), requests }
  }
}

export const loader = makeLoader()

export default function Layout({ data, children }: RouteProps<Module>) {
  // Even a write from the view must not pull the heading into the middleware module.
  requests += 1
  return (
    <main>
      <h1>{`${heading} ${data.number} of ${data.requests}`}</h1>
      {children}
    </main>
  )
}
