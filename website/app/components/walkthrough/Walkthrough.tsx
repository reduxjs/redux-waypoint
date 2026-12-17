import type { ReactNode, Ref } from 'react'

import type { Timeline } from './timeline'

import { useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

import { createWalkthrough } from './timeline'

export type Playback = ReturnType<typeof createWalkthrough>

type Props = {
  playback?: Ref<Playback>
  failure?: string | undefined
  className: string
  file: string
  label: string
  caption: string
  routes: string[]
  animate: (scene: HTMLElement) => Timeline
  children: ReactNode
}

export default function Walkthrough({
  className,
  file,
  label,
  caption: initial,
  routes,
  animate,
  children,
  playback,
  failure,
}: Props) {
  const marker = useId()
  const scene = useRef<HTMLDivElement>(null)
  const player = useRef<ReturnType<typeof createWalkthrough> | null>(null)
  const [playing, setPlaying] = useState<boolean | null>(null)
  const [caption, setCaption] = useState(initial)

  useLayoutEffect(() => {
    if (!scene.current) return

    const walkthrough = createWalkthrough(scene.current, animate(scene.current), setCaption, setPlaying)
    player.current = walkthrough

    return () => {
      player.current = null
      walkthrough.dispose()
    }
  }, [animate])

  useImperativeHandle(playback, () => player.current!, [animate])

  return (
    <figure className={`walkthrough ${className}`} aria-label={label}>
      <figcaption>
        <span className="route-file">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="m5 6-4 4 4 4m10-8 4 4-4 4M12 2 8 18" />
          </svg>
          {file}
        </span>
        <span className="step-caption" aria-live={playing ? 'off' : 'polite'}>
          {failure ?? caption}
        </span>
        <div className="playback" inert={playing === null || Boolean(failure)}>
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

      <div className="walkthrough-scene listing" ref={scene}>
        {children}
        <svg className="routes" aria-hidden="true">
          <defs>
            <marker id={marker} viewBox="0 0 10 10" markerWidth="6" markerHeight="6" refX="5" refY="5">
              <circle cx="5" cy="5" r="4" />
            </marker>
          </defs>
          {routes.map((route) => (
            <path key={route} data-route={route} markerStart={`url(#${marker})`} markerEnd={`url(#${marker})`} />
          ))}
        </svg>
        {routes.map((route) => (
          <span className="pulse" aria-hidden="true" key={route} data-route={route} />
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
