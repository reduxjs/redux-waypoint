import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { documentRendering } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'

import { readProjectText } from '../projects.server'

type Module = typeof import('./edit')

/** This page's documents arrive with all of their content in place, so its forms work without JavaScript. */
const completeDocument: RequestMiddleware<Module> = ({ context }) => {
  context.set(documentRendering, 'complete')
}

export const middleware: RequestMiddleware<Module>[] = [completeDocument]

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')

  return { detail: readProjectText(params.id, 'detail', request) }
}

function Detail({ detail }: { detail: Promise<string> }) {
  return <p id="detail">{use(detail)}</p>
}

export default function Edit({ loaderData }: RouteProps<Module>) {
  return (
    <section aria-label="Edit">
      <h2>Edit</h2>
      <Suspense fallback={<p id="detail-pending">Loading detail</p>}>
        <Detail detail={loaderData.detail} />
      </Suspense>
    </section>
  )
}
