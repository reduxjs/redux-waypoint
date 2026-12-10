import { Link, useNavigate } from '@reduxjs/waypoint'

export function Destinations({ id, path }: { id: string; path: string }) {
  const navigate = useNavigate()
  return (
    <>
      <Link to={`/projects/${id}`}>Project</Link>
      <Link to="/projects/:id/files/*?tab=files#top" params={{ id, '*': 'notes/log' }}>
        Files
      </Link>
      <Link to={path} onClick={() => navigate(`/projects/${id}/edit`)}>
        Edit
      </Link>
      {/* @ts-expect-error A named parameter requires a value, even when the URL has a query. */}
      <Link to="/projects/:id?edit" />
      {/* @ts-expect-error The parameter is named id. */}
      <Link to="/projects/:id" params={{ name: id }} />
    </>
  )
}
