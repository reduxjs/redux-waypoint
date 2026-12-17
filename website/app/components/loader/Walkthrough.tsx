import type { ReactNode } from 'react'

import { useEffect, useRef, useState } from 'react'

import { createWalkthrough } from './animation'

export default function Walkthrough({ titles, children }: { titles: string[]; children: ReactNode }) {
  const scene = useRef<HTMLDivElement>(null)
  const player = useRef<ReturnType<typeof createWalkthrough> | null>(null)
  const [playing, setPlaying] = useState<boolean | null>(null)
  const [caption, setCaption] = useState('The component renders the book list.')

  useEffect(() => {
    if (!scene.current) return

    const walkthrough = createWalkthrough(scene.current, titles, setCaption, setPlaying)
    player.current = walkthrough

    return () => {
      player.current = null
      walkthrough.dispose()
    }
  }, [titles])

  const routes = ['return', 'data', ...titles]

  return (
    <figure className="loader-demo" aria-label="How a loader supplies data to a route">
      <figcaption>
        <span className="route-file">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="m5 6-4 4 4 4m10-8 4 4-4 4M12 2 8 18" />
          </svg>
          routes/books.tsx
        </span>
        <span className="step-caption" aria-live={playing ? 'off' : 'polite'}>
          {caption}
        </span>
        <div className="playback" inert={playing === null}>
          <Control label="Replay" onClick={() => player.current?.replay()}>
            <path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" />
          </Control>
          <Control label="Previous step" onClick={() => player.current?.step(-1)}>
            <path d="M15 6l-6 6 6 6" />
          </Control>
          <Control label={playing ? 'Pause' : 'Play'} onClick={() => player.current?.toggle()}>
            {playing ? <path d="M8 5v14M16 5v14" strokeWidth="3.5" /> : <path d="M7 4v16l12-8Z" fill="currentColor" />}
          </Control>
          <Control label="Next step" onClick={() => player.current?.step(1)}>
            <path d="M9 6l6 6-6 6" />
          </Control>
        </div>
      </figcaption>

      <div className="loader-scene listing" ref={scene}>
        {children}
        <svg className="routes" aria-hidden="true">
          <defs>
            <marker id="loader-stop" viewBox="0 0 10 10" markerWidth="6" markerHeight="6" refX="5" refY="5">
              <circle cx="5" cy="5" r="4" />
            </marker>
          </defs>
          {routes.map((route) => (
            <path key={route} />
          ))}
        </svg>
        {routes.map((route) => (
          <span className="pulse" aria-hidden="true" key={route} />
        ))}
        {titles.map((title) => (
          <span className="traveling-title" aria-hidden="true" key={title}>
            {title}
          </span>
        ))}
      </div>
    </figure>
  )
}

function Control({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {children}
      </svg>
    </button>
  )
}
