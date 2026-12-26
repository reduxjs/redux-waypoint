import { visits } from '../state.server'

export function loader() {
  visits.components++
  return {}
}

export default function Summary() {
  return <p>Summary</p>
}
