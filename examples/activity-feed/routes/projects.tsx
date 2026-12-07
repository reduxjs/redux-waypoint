import { Link } from '@reduxjs/waypoint'

export default function Projects() {
  return (
    <ul>
      <li>
        <Link to="/projects/:projectId" params={{ projectId: 'atlas' }}>
          Atlas
        </Link>
      </li>
      <li>
        <Link to="/projects/:projectId" params={{ projectId: 'beacon' }}>
          Beacon
        </Link>
      </li>
    </ul>
  )
}
