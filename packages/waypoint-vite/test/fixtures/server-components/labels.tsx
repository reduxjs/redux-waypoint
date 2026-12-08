import { Initials } from './components/Initials.server'

/** A plain module that reaches a Server Component. Client code can't import it. */
export function label(id: string) {
  return <Initials name={id} />
}
