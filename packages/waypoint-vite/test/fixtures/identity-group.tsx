import type { ErrorBoundaryProps, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./identity-group')

export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return <p id="group-error">Group error: {error.message}</p>
}

export default function IdentityGroup({ params, children }: RouteProps<Module>) {
  return (
    <section id="group">
      <h1>Group {params.group}</h1>
      {children}
    </section>
  )
}
