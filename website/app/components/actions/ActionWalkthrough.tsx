import type { ReactNode } from 'react'

import type { Book } from '../../snippets/books'

import { useCallback, useEffect, useState } from 'react'

import Walkthrough from '../walkthrough/Walkthrough'
import { animateAction } from './animation'

type Props = { books: (Book & { cover: ReactNode })[]; children: ReactNode }

export default function ActionWalkthrough({ books, children }: Props) {
  const [ready, setReady] = useState(false)
  const [choice, setChoice] = useState<{ book: Book }>()
  const selected = choice?.book ?? books[1]!
  const animate = useCallback(
    (scene: HTMLElement) => animateAction(scene, selected, Boolean(choice)),
    [selected, choice],
  )

  useEffect(() => setReady(true), [])

  return (
    <Walkthrough
      className="action-demo"
      file="routes/unread.tsx"
      label="How submitting a form refreshes a route"
      caption="The list shows three unread books."
      routes={['submit', 'action', 'revalidate', 'return', 'data', 'list']}
      animate={animate}
    >
      {children}
      <div className="unread-slot">
        <div className="reading-list">
          <h3>
            Unread books
            <span className="unread-count">
              <span>{books.length}</span>
              <span>{books.length - 1}</span>
            </span>
          </h3>
          <ul>
            {books.map((book) => (
              <li key={book.id}>
                <span className="book">
                  {book.cover}
                  {book.title}
                </span>
                <button
                  type="button"
                  data-book={book.id}
                  disabled={!ready}
                  aria-label={`Mark ${book.title} as read`}
                  onClick={(event) => {
                    // The row will disappear. Keep keyboard focus on a stable playback control.
                    if (event.detail === 0) {
                      event.currentTarget
                        .closest('figure')
                        ?.querySelector<HTMLButtonElement>('[aria-label="Next step"]')
                        ?.focus({ preventScroll: true })
                    }

                    setChoice({ book })
                  }}
                >
                  <span>Mark as read</span>
                  <span>Updating…</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <span className="traveling-title" aria-hidden="true">{`{ "id": "${selected.id}" }`}</span>
      <span className="saved" aria-hidden="true">
        ✓ Saved
      </span>
      <span className="refreshing" aria-hidden="true">
        <img src="/redux-waypoint-compass.svg" width="42" height="42" alt="" />
        Revalidating
      </span>
    </Walkthrough>
  )
}
