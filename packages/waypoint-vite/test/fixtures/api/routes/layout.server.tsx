import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { createContextKey } from '@reduxjs/waypoint'

import '../register.server'
import '../layout.css'
import { getConfig, updateHeading, version } from '../heading.server'
import { guards, initialization, requestNumber, visits } from '../state.server'

type Module = typeof import('./layout.server')

// Both declarations share a statement, but only the page needs the heading.
const localKey = createContextKey<number>('layout'),
  { title } = await getConfig()

let requests = 0

initialization.push('layout')

const middleware: RequestMiddleware<Module>[] = [
  ...guards,
  ({ context }) => {
    context.set(requestNumber, ++requests)
    context.set(localKey, requests)
  },
]

function makeLoader() {
  return ({ context }: LoaderArgs) => {
    ;[requests] = [requests + 1]
    visits.pages++
    return { number: context.get(localKey), requests }
  }
}

export const loader = makeLoader()

function Layout({ data, children }: RouteProps<Module>) {
  // Even a write from the view must not pull the heading into the middleware module.
  ;({ requests } = { requests: requests + 1 })
  updateHeading()
  return (
    <main data-version={version}>
      <h1>{`${title} ${data.number} of ${data.requests}`}</h1>
      {children}
    </main>
  )
}

export { Layout as default, middleware }
