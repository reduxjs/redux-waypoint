import { useRouteData } from '@reduxjs/waypoint'

type Shared = typeof import('./identity-shared')
type Middle = typeof import('./identity-middle')

/** The ID matches all three mounts. The inner mount also has a distinct pattern. */
export default function IdentitySharedLeaf() {
  const outer = useRouteData('shared')
  const middle = useRouteData<Middle>('/shared/:id/mid/:mid')
  const inner = useRouteData<Shared>('/shared/:id/mid/:mid/inner')

  return (
    <p id="shared-leaf">
      Outer {outer.data.id} {outer.data.findsMiddle ? 'finds' : 'misses'} the middle, {middle.data.label}, inner{' '}
      {inner.data.id} {inner.data.findsMiddle ? 'finds' : 'misses'} the middle
    </p>
  )
}
