import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

type Module = typeof import('./SummaryHeading')

// Without a props schema, only a page render can start this loader.
export function loader(_args: LoaderArgs<Module>) {
  return { heading: 'Project summaries' }
}

export default function SummaryHeading({ loaderData }: ComponentProps<Module, {}>) {
  return <h1>{loaderData.heading}</h1>
}
