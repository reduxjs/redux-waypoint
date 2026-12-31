export const emojis = ['🧭', '🚀', '👻', '🦆', '🐙', '🤖', '🐈', '🌎'] as const

export type Emoji = (typeof emojis)[number]

export function isEmoji(value: unknown): value is Emoji {
  return emojis.some((emoji) => emoji === value)
}

export const idleMs = 5000

/** Coordinates are fractions of the entire document, including the parts outside the viewport. */
export type Position = { id: string; x: number; y: number }

export type Cursor = Position & {
  emoji: Emoji
  color: string
  country: string | null
  /** Snapshots include idle visitors so they still appear in the Redux demo. */
  active: boolean
}

export type ClientMessage = { type: 'move'; x: number; y: number } | { type: 'emoji'; emoji: Emoji }

export type ServerMessage =
  | { type: 'snapshot'; id: string; cursors: Cursor[] }
  | { type: 'join'; cursor: Cursor }
  | { type: 'leave'; id: string }
  | { type: 'emoji'; id: string; emoji: Emoji }
  | { type: 'positions'; positions: Position[] }
