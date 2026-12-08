import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { Suspense, use } from 'react'

type Module = typeof import('./deferred')

export function loader({ request }: LoaderArgs<Module>) {
  async function detail() {
    const response = await fetch(new URL('/projects/deferred/detail', process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })

    return response.text()
  }

  return { detail: detail() }
}

/** The page selects nothing from its detail, so it renders before the detail arrives. */
export function select(_state: unknown, _args: SelectArgs<Module>) {
  return {}
}

function Detail({ detail }: { detail: Promise<string> }) {
  return <p>{use(detail)}</p>
}

export default function Deferred({ loaderData }: RouteProps<Module>) {
  return (
    <section>
      <h1>Deferred page</h1>
      <Suspense fallback={<p>Detail pending</p>}>
        <Detail detail={loaderData.detail} />
      </Suspense>
    </section>
  )
}
