import { Link } from '@reduxjs/waypoint'

import { Initials } from '../components/Initials.server'

/** Each link is a client component, and its children are Server Component output. */
export default function Projects() {
  return (
    <ul id="projects">
      {['atlas', 'beacon'].map((id) => (
        <li key={id}>
          <Link to="/projects/:id" params={{ id }}>
            <Initials name={id} /> Open {id}
          </Link>
        </li>
      ))}
    </ul>
  )
}
