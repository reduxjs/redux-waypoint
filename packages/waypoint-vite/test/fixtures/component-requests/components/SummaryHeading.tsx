import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

type Module = typeof import('./SummaryHeading')

export function loader(_args: ComponentLoaderArgs<{}>) {
  return { heading: 'Project summaries' }
}

export default function SummaryHeading({ loaderData }: ComponentProps<Module, {}>) {
  return <h1>{loaderData.heading}</h1>
}
