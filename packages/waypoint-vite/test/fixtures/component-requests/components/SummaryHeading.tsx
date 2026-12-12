import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

type Module = typeof import('./SummaryHeading')

export function loader(_args: LoaderArgs<Module, unknown, {}>) {
  return { heading: 'Project summaries' }
}

export default function SummaryHeading({ loaderData }: ComponentProps<Module, {}>) {
  return <h1>{loaderData.heading}</h1>
}
