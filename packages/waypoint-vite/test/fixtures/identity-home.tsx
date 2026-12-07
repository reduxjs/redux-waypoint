import { useRouteData } from '@reduxjs/waypoint'

type Layout = typeof import('./identity-layout')

/** An index shares its layout’s pattern, so the pattern names the layout. */
export default function IdentityHome() {
  const layout = useRouteData<Layout>('/')

  return <p id="home">Home of {layout.data.app}</p>
}
