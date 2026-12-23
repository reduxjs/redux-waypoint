import type { Emoji } from '../../../shared/cursors'
import type { AppState } from '../../store'
import type { Point } from './geometry'

import { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'

import { emojis, isEmoji } from '../../../shared/cursors'
import CursorOverlay from './CursorOverlay'

const names: Record<Emoji, string> = {
  '🧭': 'Compass',
  '🚀': 'Rocket',
  '👻': 'Ghost',
  '🦆': 'Duck',
  '🐙': 'Octopus',
  '🤖': 'Robot',
  '🐈': 'Cat',
  '🌎': 'Globe',
}

const emojiKey = 'waypoint:cursor-emoji'
const sharingKey = 'waypoint:share-cursor'
const disclosure = 'Other visitors can see your pointer position, emoji and country code when available.'

// A full storage area can still return stale values after a failed write.
let sharing: boolean | undefined
let storedSharing: string | null | undefined
let selectedEmoji: Emoji | undefined

export default function CursorTools() {
  const [initialPointer, setInitialPointer] = useState<Point>()
  // Check for an existing opt-out before mounting the socket, including during hydration.
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [emoji, setEmoji] = useState<Emoji>(emojis[0])
  const count = useSelector((state: AppState) => Object.keys(state.cursors.byId).length)
  const status = useSelector((state: AppState) => state.cursors.status)

  useEffect(() => {
    try {
      const current = localStorage.getItem(sharingKey)
      const changedWhileAway = storedSharing !== undefined && current !== storedSharing
      if (sharing === undefined || changedWhileAway) sharing = current !== 'off'
      storedSharing = current

      // Each window can keep its own emoji even when they share a browser profile.
      const saved = localStorage.getItem(emojiKey)
      if (isEmoji(saved)) selectedEmoji ??= saved
    } catch {
      // Use this document's preferences when storage is unavailable.
    }
    setEnabled(sharing ?? true)
    setEmoji(selectedEmoji ?? emojis[0])

    function syncSharing(event: StorageEvent) {
      if (event.key !== sharingKey) return
      storedSharing = event.newValue
      sharing = event.newValue !== 'off'
      setInitialPointer(undefined)
      setEnabled(sharing)
    }

    const wide = matchMedia('(min-width: 46rem) and (pointer: fine)')
    const adapt = () => setExpanded(wide.matches)
    adapt()
    wide.addEventListener('change', adapt)
    window.addEventListener('storage', syncSharing)
    return () => {
      wide.removeEventListener('change', adapt)
      window.removeEventListener('storage', syncSharing)
    }
  }, [])

  function share(value: boolean, pointer?: Point) {
    sharing = value
    setInitialPointer(pointer)
    setEnabled(value)
    try {
      const next = value ? 'on' : 'off'
      localStorage.setItem(sharingKey, next)
      storedSharing = next
    } catch {
      // The in-memory preference still applies.
    }
  }

  function choose(value: Emoji) {
    selectedEmoji = value
    setEmoji(value)
    try {
      localStorage.setItem(emojiKey, value)
    } catch {
      // Keep the in-memory choice.
    }
  }

  if (enabled === null) return null

  const connected = status === 'connected'
  const label = connected ? `${count} sharing` : status === 'reconnecting' ? 'Retrying…' : 'Connecting…'

  return (
    <>
      {enabled && <CursorOverlay emoji={emoji} initialPointer={initialPointer} />}
      <div className="cursor-tools" role="group" aria-label="Multiplayer cursors">
        {enabled && (
          <button
            type="button"
            className="cursor-toggle"
            aria-expanded={expanded}
            aria-label={`Choose cursor emoji, ${label}`}
            title={disclosure}
            onClick={() => setExpanded(!expanded)}
          >
            {!expanded && emoji}
            <span>{label}</span>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
              <path d="m2 8 4-4 4 4" stroke="currentColor" fill="none" strokeWidth="1.5" />
            </svg>
          </button>
        )}
        {enabled && expanded && (
          <div className="cursor-emojis" role="group" aria-label="Cursor emoji">
            {emojis.map((value) => (
              <button
                key={value}
                type="button"
                aria-label={names[value]}
                aria-pressed={emoji === value}
                onClick={() => choose(value)}
              >
                {value}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="cursor-sharing"
          title={disclosure}
          aria-description={disclosure}
          onClick={(event) =>
            share(!enabled, !enabled && event.detail ? { x: event.clientX, y: event.clientY } : undefined)
          }
        >
          {enabled ? 'Stop sharing' : 'Share my cursor'}
        </button>
      </div>
    </>
  )
}
