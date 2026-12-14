import type { ComponentLoaderArgs, ComponentProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./Schedule')

export function loader({ search }: ComponentLoaderArgs<{}>) {
  const dates = new Map([['release', new Date('2027-01-01')]])

  // Even a field the selector skips travels to the client in loaderData.
  return { dates, format: search.invalid ? (date: Date) => date.toISOString() : undefined }
}

export function select(_state: unknown, { loaderData }: SelectArgs<Module, {}>) {
  return { dates: loaderData.dates }
}

export default function Schedule({ data }: ComponentProps<Module, {}>) {
  return <p>{data.dates.get('release')?.toISOString()}</p>
}
