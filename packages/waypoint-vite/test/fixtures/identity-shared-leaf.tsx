import { useRouteData } from '@reduxjs/waypoint'

type Shared = typeof import('./identity-shared')
type Middle = typeof import('./identity-middle')

/** Two occurrences of the shared file have the outer pattern. They have the same data, so the outermost one answers. */
export default function IdentitySharedLeaf() {
  const outer = useRouteData<Shared>('/shared/:id')
  const middle = useRouteData<Middle>('/shared/:id/mid/:mid')
  const inner = useRouteData<Shared>('/shared/:id/mid/:mid/inner')

  return (
    <p id="shared-leaf">
      Outer {outer.data.id} {outer.data.findsMiddle ? 'finds' : 'misses'} the middle, {middle.data.label}, inner{' '}
      {inner.data.id} {inner.data.findsMiddle ? 'finds' : 'misses'} the middle
    </p>
  )
}
