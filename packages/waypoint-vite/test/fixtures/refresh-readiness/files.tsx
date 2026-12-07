import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./files')

/** The project service decides when the files arrive. */
export async function loader({ params, request }: LoaderArgs<Module>) {
  const url = new URL(`/projects/${params.id}/detail`, process.env.PROJECT_SERVICE_ORIGIN)
  const response = await fetch(url, { signal: request.signal })

  return { detail: await response.text() }
}

export default function Files({ loaderData }: RouteProps<Module>) {
  return <p id="files">{loaderData.detail}</p>
}
