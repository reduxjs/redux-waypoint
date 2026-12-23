import type { AppState } from '../../store'

import { useSelector } from 'react-redux'

import { selectDemoIds } from './slice'

function Visitor({ id, self }: { id: string; self: boolean }) {
  const cursor = useSelector((state: AppState) => state.cursors.byId[id])
  if (!cursor) return null

  return (
    <tr data-visitor={id} data-self={self || undefined}>
      <td>{cursor.emoji}</td>
      <td title={id}>
        {id.slice(0, 6)}
        {self && <strong>you</strong>}
      </td>
      <td>{cursor.country ?? '–'}</td>
      <td>{cursor.x.toFixed(3)}</td>
      <td>{cursor.y.toFixed(3)}</td>
    </tr>
  )
}

const messages = {
  off: 'Choose “Share my cursor” to join the demo.',
  connecting: 'Connecting…',
  reconnecting: 'Connection lost. Trying again…',
  connected: 'Move your cursor to update your position.',
}

export default function CursorDemo() {
  const ids = useSelector(selectDemoIds)
  const status = useSelector((state: AppState) => state.cursors.status)
  const self = useSelector((state: AppState) => state.cursors.id)

  return (
    <div className="cursor-state">
      <h3>state.cursors.byId</h3>
      <table aria-label="Live cursor state">
        <thead>
          <tr>
            <th aria-label="Emoji"></th>
            <th>Visitor</th>
            <th>Country</th>
            <th>x</th>
            <th>y</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => (
            <Visitor key={id} id={id} self={id === self} />
          ))}
        </tbody>
      </table>
      {ids.length === 0 && (
        <div className="cursor-message">
          {import.meta.env.WAYPOINT_PREVIEW ? 'Live cursors are off in previews.' : messages[status]}
        </div>
      )}
    </div>
  )
}
