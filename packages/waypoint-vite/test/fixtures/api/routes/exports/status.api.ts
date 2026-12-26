import { visits } from '../../state.server'

export function loader() {
  return { views: visits.views }
}
