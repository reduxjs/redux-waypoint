import type { RouteProps } from '@reduxjs/waypoint'

/** A pathless layout shares its parent’s pattern. */
export default function IdentityPathless({ children }: RouteProps<typeof import('./identity-pathless')>) {
  return <div id="pathless">{children}</div>
}
