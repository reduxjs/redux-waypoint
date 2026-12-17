import type { ReactNode } from 'react'

import type { Book } from '../../snippets/books'

import { useCallback, useEffect, useId, useRef, useState } from 'react'

import FlowPaths from '../walkthrough/FlowPaths'
import { delays } from './delays'
import { connect } from './paths'
import Reviews from './Reviews'
import { ReviewContext } from './ReviewViews'
import SaveButton from './SaveButton'

const defaultDelay = 3000

type Load = {
  run: number
  delay: number
  start: number
} & ({ status: 'pending' } | { status: 'loaded'; count: number; elapsed: number } | { status: 'failed' })

function startLoad(run: number, delay: number): Load {
  return { run, delay, start: performance.now(), status: 'pending' }
}

function RequestStatus({ load }: { load: Load | undefined }) {
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (load?.status !== 'pending') return
    const timer = window.setInterval(() => setNow(performance.now()), 100)
    return () => window.clearInterval(timer)
  }, [load])

  if (!load) return 'Ready to load reviews'
  if (load.status === 'failed') return 'Reviews unavailable'
  if (load.status === 'pending') {
    const seconds = Math.max(0, now - load.start) / 1000
    return (
      <>
        Loading reviews… <span aria-hidden="true">{seconds.toFixed(1)}s</span>
      </>
    )
  }

  const { count, elapsed } = load
  const time = elapsed < 1000 ? `${Math.round(elapsed)} ms` : `${(elapsed / 1000).toFixed(1)}s`
  return `${count} reviews received in ${time}`
}

function ReviewRequest({ book, load }: { book: Book; load: Load }) {
  const { delay, run } = load

  // Excerpt
  return <Reviews bookId={book.id} delay={delay} run={run} key={run} />
  // End
}

type Props = { book: Book; source: ReactNode; children: ReactNode }

export default function ReviewExperiment({ book, source, children }: Props) {
  const figure = useRef<HTMLElement>(null)
  const scene = useRef<HTMLDivElement>(null)
  const group = useId()
  const [delay, setDelay] = useState(defaultDelay)
  const [load, setLoad] = useState<Load>()
  const pending = load?.status === 'pending'

  useEffect(() => {
    const disconnect = connect(scene.current!)

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      const first = startLoad(0, defaultDelay)
      setLoad((current) => current ?? first)
    })
    observer.observe(figure.current!)

    return () => {
      observer.disconnect()
      disconnect()
    }
  }, [])

  const loaded = useCallback((count: number) => {
    const end = performance.now()
    setLoad((current) => current && { ...current, status: 'loaded', count, elapsed: end - current.start })
  }, [])

  const failed = useCallback(() => {
    setLoad((current) => current && { ...current, status: 'failed' })
  }, [])

  function reload(retry?: () => void) {
    if (!load || pending) return

    // Reload becomes disabled and Retry unmounts. Keep keyboard focus on a stable control.
    if (figure.current?.querySelector('button:focus-visible')) {
      scene.current?.querySelector<HTMLButtonElement>('.save-book')?.focus({ preventScroll: true })
    }

    // Equivalent inputs share a request. Only a new load needs a fresh run number.
    if (retry) {
      setLoad(startLoad(load.run, load.delay))
      retry()
    } else {
      setLoad(startLoad(load.run + 1, delay))
    }
  }

  return (
    <figure
      ref={figure}
      className="walkthrough rendering-demo"
      aria-label="Load book reviews independently"
      data-state={load?.status ?? 'idle'}
    >
      <figcaption>
        <div className="live-status">
          <strong>Live demo on a Waypoint server</strong>
          <span role="status">
            <RequestStatus load={load} />
          </span>
        </div>
        <fieldset>
          <legend>Server delay</legend>
          {delays.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name={group}
                value={value}
                checked={delay === value}
                onChange={() => setDelay(value)}
              />
              <span>{value / 1000}s</span>
            </label>
          ))}
        </fieldset>
        <button className="reload-reviews" type="button" disabled={!load || pending} onClick={() => reload()}>
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" />
          </svg>
          Reload reviews
        </button>
      </figcaption>
      <div className="walkthrough-scene listing" ref={scene}>
        {source}
        <span className="delay-value" aria-hidden="true">{`// ${pending ? load.delay : delay} ms`}</span>
        <span className="traveling-title" aria-hidden="true">
          {pending && `(${book.id}, ${load.delay})`}
        </span>
        <div className="book-preview">
          {children}
          <SaveButton />
          <div className="book-reviews">
            <h4>Reader reviews</h4>
            <div className="reviews-slot" aria-busy={pending}>
              <ReviewContext.Provider value={{ loaded, failed, retry: reload }}>
                {load && <ReviewRequest book={book} load={load} />}
              </ReviewContext.Provider>
            </div>
          </div>
        </div>
        <FlowPaths routes={['input', 'work', 'pending', 'reviews']} />
      </div>
    </figure>
  )
}
