import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { Suspense, use } from 'react'

import Stamp from './components/Stamp'
import { readUpstream } from './upstream'

type Module = typeof import('./page')

export function loader({ request }: LoaderArgs<Module>) {
  if (new URL(request.url).searchParams.has('native')) {
    return new Response('Native loader response', {
      headers: { 'Cache-Control': 'public', 'Content-Type': 'text/html' },
    })
  }

  return { title: readUpstream(request, '/title'), note: readUpstream(request, '/note') }
}

/** The route's view waits for the title. The note streams in after it, and the stamp has its own loader. */
export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { title: read(loaderData.title) }
}

export function Pending() {
  return <p id="page-pending">Loading page</p>
}

export function ErrorBoundary() {
  return <p id="page-error">Page unavailable</p>
}

function Note({ note }: { note: Promise<string> }) {
  return <p id="note">{use(note)}</p>
}

export default function Page({ data, loaderData }: RouteProps<Module>) {
  return (
    <main>
      <h1>{data.title}</h1>
      <Suspense fallback={<p id="note-pending">Loading note</p>}>
        <Note note={loaderData.note} />
      </Suspense>
      <Stamp />
    </main>
  )
}
