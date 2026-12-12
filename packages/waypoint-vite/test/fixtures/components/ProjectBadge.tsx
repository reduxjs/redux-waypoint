import type { ComponentProps, LoaderArgs, SelectArgs } from '@reduxjs/waypoint'

import { badgeTitle } from './badge.server'
import Label from './Label'

type Module = typeof import('./ProjectBadge')
type Inputs = { projectId: string }
type AppStore = LoaderArgs<Module>['store']

export function loader({ props, request, store }: LoaderArgs<Module, AppStore, Inputs>) {
  if (typeof props.projectId !== 'string' || !/^[\w-]+$/.test(props.projectId)) throw new Error('Invalid project ID')

  const origin = process.env.PROJECT_SERVICE_ORIGIN
  const background =
    origin &&
    fetch(new URL(`/projects/${encodeURIComponent(props.projectId)}/update`, origin), { signal: request.signal }).then(
      () => {
        store.dispatch({ type: 'revised' })

        return true
      },
    )

  return { title: badgeTitle(props.projectId), background }
}

export function select(
  state: { revision?: number; field?: string },
  { loaderData, search }: SelectArgs<Module, Inputs>,
) {
  if (state.field === 'throw' || search.fail === 'initial') throw new Error('Private badge error')

  return { title: loaderData.title, revision: state.revision ?? 0 }
}

export default function ProjectBadge({ data }: ComponentProps<Module, Inputs>) {
  return (
    <>
      <Label title={data.title} />
      <output>Badge revision {data.revision}</output>
    </>
  )
}
