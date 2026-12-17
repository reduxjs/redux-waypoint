import type { ReactNode } from 'react'

import type { Frame } from '../walkthrough/timeline'
import type { Playback } from '../walkthrough/Walkthrough'
import type { getReviews } from './reviews.server'

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

import Walkthrough from '../walkthrough/Walkthrough'
import { animateRendering, stage } from './animation'
import Reviews from './Reviews'
import { ReviewContext } from './ReviewViews'

type RequestTiming = { run: number; start: number; elapsed?: number; ratings?: string; failed?: boolean }

/** Mount once on demand. Keep the result in place for local replays, including backwards steps. */
export function ReviewsSlot({ bookId }: { bookId: number }) {
  const { run } = useContext(ReviewContext)!
  return (
    <div className="book-reviews">
      <h4>Reader reviews</h4>
      <div className="reviews-slot">{run !== undefined && <Reviews key={run} bookId={bookId} run={run} />}</div>
    </div>
  )
}

function RequestStatus({ timing, replay }: { timing: RequestTiming | undefined; replay: boolean }) {
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (!timing || timing.failed || timing.elapsed !== undefined) return
    const timer = window.setInterval(() => setNow(performance.now()), 100)
    return () => window.clearInterval(timer)
  }, [timing])

  if (!timing) return 'Includes a 3s demo delay'
  if (timing.failed) return 'Reviews unavailable'
  if (timing.elapsed !== undefined) {
    return `${replay ? 'Live load' : 'Reviews loaded in'} ${(timing.elapsed / 1000).toFixed(1)}s`
  }

  return `Loading reviews… ${(Math.max(now - timing.start, 0) / 1000).toFixed(1)}s`
}

type Props = { source: ReactNode; children: ReactNode; bookId: number }

export default function RenderingWalkthrough({ source, children, bookId }: Props) {
  const playback = useRef<Playback>(null)
  const [frame, setFrame] = useState<Frame>({ step: 0, playing: false, visible: false, reduced: false, manual: false })
  const [timing, setTiming] = useState<RequestTiming>()
  const [replay, setReplay] = useState(false)
  const [saved, setSaved] = useState(false)

  // A received response unlocks the timeline. It may still be waiting for the visitor to resume.
  const ready = useRef(false)
  const presented = useRef(false)
  const { step, visible, playing, reduced, manual } = frame

  const animate = useCallback(
    (scene: HTMLElement) => ({
      ...animateRendering(scene),
      onFrame: (next: Frame) => {
        setFrame(next)
        if (next.step >= stage.resolved) presented.current = true
        else if (presented.current) setReplay(true)

        if (next.step < stage.save) setSaved(false)
        else if (next.step === stage.save) setSaved(true)
      },
      limit: () => (ready.current ? undefined : stage.save),
    }),
    [],
  )

  const loaded = useCallback((reviews: Awaited<ReturnType<typeof getReviews>>) => {
    const end = performance.now()
    const ratings = reviews.map((review) => review.rating).join(', ')
    ready.current = true
    setTiming((request) => request && { ...request, elapsed: end - request.start, ratings })
  }, [])

  const failed = useCallback(() => {
    setTiming((request) => request && { ...request, failed: true })
    playback.current?.goTo(stage.pending, false)
  }, [])

  function runLive(retry?: () => void) {
    // Equivalent inputs share a request for this page. Only an explicit live run needs a new key.
    if (!timing) return
    const run = retry ? timing.run : timing.run + 1
    ready.current = false
    presented.current = false
    setReplay(false)
    setTiming({ run, start: performance.now() })
    retry?.()
    playback.current?.goTo(stage.pending, !reduced)
  }

  useLayoutEffect(() => {
    if (!visible) return
    if (!timing && step >= stage.pending) {
      setTiming({ run: 0, start: performance.now() })
    }

    // A real response can arrive while paused, offscreen, or before the scripted save.
    // Keep it mounted and advance only when the presentation is ready for it.
    if (timing?.elapsed === undefined || replay) return
    if (step < stage.pending) {
      setReplay(true)
      return
    }
    if (manual || step >= stage.resolved) return

    if (playing) playback.current?.goTo(stage.resolved, true)
    else if (reduced) playback.current?.goTo(stage.complete, false)
  }, [step, visible, playing, reduced, manual, timing, replay])

  function phase() {
    if (timing?.failed) return 'failed'
    if (step < stage.pending) return 'intro'
    if (step < stage.resolved) return 'pending'
    if (step < stage.reveal) return 'received'
    return 'resolved'
  }

  return (
    <Walkthrough
      className="rendering-demo"
      file="Book.server.tsx"
      label="Progressive rendering with a managed component"
      caption="The server renders the book details."
      routes={['details', 'save', 'input', 'pending', 'result', 'reviews']}
      animate={animate}
      failure={timing?.failed ? 'Reviews couldn’t load. Try again below.' : undefined}
      playback={playback}
    >
      {source}
      <div
        className="book-preview"
        data-phase={phase()}
        data-running={visible && playing}
        data-manual={manual}
        data-replay={replay}
      >
        <div className="book-page">
          <ReviewContext.Provider value={{ run: timing?.run, saved, loaded, failed, retry: runLive }}>
            {children}
          </ReviewContext.Provider>
        </div>
        <div className="live-status">
          <div>
            <strong>{replay ? 'Recorded replay' : 'Live on Waypoint'}</strong>
            <div aria-live={timing?.elapsed === undefined ? 'off' : 'polite'}>
              <RequestStatus timing={timing} replay={replay} />
            </div>
          </div>
          <button type="button" disabled={timing?.elapsed === undefined} onClick={() => runLive()}>
            Run live again
          </button>
        </div>
      </div>
      <span className="traveling-title book-id" aria-hidden="true">{`bookId: ${bookId}`}</span>
      <span className="traveling-title ratings" aria-hidden="true">{`★ [${timing?.ratings ?? ''}]`}</span>
    </Walkthrough>
  )
}
