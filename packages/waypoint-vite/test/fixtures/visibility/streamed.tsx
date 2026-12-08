import type { RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./streamed')

export default function Streamed({ children }: RouteProps<Module>) {
  return (
    <section>
      <h1>Streamed layout</h1>
      {children}
    </section>
  )
}
