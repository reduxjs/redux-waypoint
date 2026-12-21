export const routeId = 'report'

export function loader({ search }: Route.LoaderArgs) {
  return { report: Promise.resolve({ title: String(search.title), count: Promise.resolve(1) }) }
}

export type LocalSelection = Route.SelectArgs<typeof loader>

export default function Report({ data }: Route.Props<typeof loader>) {
  return <p>{data.report.title}</p>
}
