import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./files')

/** The project service decides when the files arrive. The page doesn't wait for them. */
export function loader({ params, request }: LoaderArgs<Module>) {
  async function readFiles() {
    const url = new URL(`/projects/${params.id}/detail`, process.env.PROJECT_SERVICE_ORIGIN)
    const response = await fetch(url, { signal: request.signal })

    return response.text()
  }

  return { detail: readFiles() }
}

export default function Files({ data }: RouteProps<Module>) {
  return <p id="files">{data.detail}</p>
}
