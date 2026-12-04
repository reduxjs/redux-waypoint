import { basename } from 'node:path'

export function badgeTitle(id: string) {
  return 'Badge ' + basename('/component-loader-only/' + id)
}
