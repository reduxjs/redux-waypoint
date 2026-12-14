import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./identity-middle')

export function loader({ params }: LoaderArgs) {
  return { label: `Middle ${params.mid}` }
}

export default function IdentityMiddle({ data, children }: RouteProps<Module>) {
  return (
    <section id="middle">
      <p>{data.label}</p>
      {children}
    </section>
  )
}
