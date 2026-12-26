import { readAuthors } from '../feed.server'

export function loader({ search }: Route.LoaderArgs) {
  const ids = typeof search.ids === 'string' ? search.ids : search.ids?.[0]

  return readAuthors(ids?.split(',') ?? [])
}
