import { Initials } from './Initials.server'

/** A reusable Server Component, rendered by a server route like any other component. */
export function ProjectHeading({ id }: { id: string }) {
  return (
    <h1 id="project-heading" data-rendered="server-component-only">
      <Initials name={id} /> Project {id}
    </h1>
  )
}
