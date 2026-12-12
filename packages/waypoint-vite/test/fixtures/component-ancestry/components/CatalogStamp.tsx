import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'

type Module = typeof import('./CatalogStamp')
type Projects = typeof import('../projects')
type Inputs = { label: string }

export function loader(_args: LoaderArgs<Module, AppStore, Inputs>) {
  return {}
}

/** The catalog renders this stamp above the project, so it reads only the routes above the project. */
export default function CatalogStamp({ label }: ComponentProps<Module, Inputs>) {
  const catalog = useRouteData<Projects>('/projects')

  return <p className="stamp">{`${label}, visit ${catalog.loaderData.visit}`}</p>
}
