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

// Keep an opt-out through client-side navigation even if the browser blocks storage.
let sharing = true

function PointerIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M2 2 19 14 11 15 8 22Z" />
      <path d="M13 1 23 8 18 9 17 12Z" opacity=".55" />
    </svg>
  )
}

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
      sharing = localStorage.getItem(sharingKey) !== 'off'
      const saved = localStorage.getItem(emojiKey)
      if (isEmoji(saved)) setEmoji(saved)
    } catch {
      // Use this document's preferences when storage is unavailable.
    }
    setEnabled(sharing)

    function syncSharing(event: StorageEvent) {
      if (event.key !== sharingKey) return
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
      localStorage.setItem(sharingKey, value ? 'on' : 'off')
    } catch {
      // The in-memory preference still applies.
    }
  }

  function choose(value: Emoji) {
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
            {expanded ? <PointerIcon /> : emoji}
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
          {!enabled && <PointerIcon />}
          {enabled ? 'Stop sharing' : 'Share my cursor'}
        </button>
      </div>
    </>
  )
}
