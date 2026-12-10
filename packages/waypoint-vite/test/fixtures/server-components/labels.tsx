import { Initials } from './components/Initials.server'

/** This client leaf incorrectly imports its server-rendered content. */
export function Label({ id }: { id: string }) {
  return <Initials name={id} />
}
