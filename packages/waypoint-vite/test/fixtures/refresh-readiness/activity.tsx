import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { useEffect, useLayoutEffect, useState } from 'react'
import * as v from 'valibot'

import { nextVisit } from './visits.server'

type Module = typeof import('./activity')

export const params = v.object({ id: v.string() })

/** The page waits for the project's activity, so the project service decides when each delivery can commit. */
export async function loader({ params, request }: LoaderArgs<Module>) {
  const visit = nextVisit(`activity/${params.id}`)
  const url = new URL(`/projects/${params.id}/activity`, process.env.PROJECT_SERVICE_ORIGIN)
  const response = await fetch(url, { signal: request.signal })

  return { visit, activity: await response.text() }
}

export default function Activity({ loaderData, params }: RouteProps<Module>) {
  const revalidate = useRevalidate()
  const navigation = useNavigation()
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])
  useLayoutEffect(() => {
    console.info(`Committed ${params.id} visit ${loaderData.visit}`)
  }, [params.id, loaderData.visit])

  return (
    <main>
      <link rel="icon" href="data:," />
      <h1>Activity for {params.id}</h1>
      <p id="activity">{`${loaderData.activity}, visit ${loaderData.visit}`}</p>
      <output aria-label="Navigation">{navigation.state}</output>
      <button disabled={!hydrated} onClick={revalidate}>
        Refresh activity
      </button>
    </main>
  )
}
