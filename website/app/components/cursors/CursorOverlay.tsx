import type { Emoji } from '../../../shared/cursors'
import type { AppState } from '../../store'
import type { PageSize, Point } from './geometry'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'

import { idleMs } from '../../../shared/cursors'
import { connect } from './connection'
import { normalize, project } from './geometry'
import { selectRemoteIds } from './slice'
import './overlay.css'

function Pointer({ id, page }: { id: string; page: PageSize }) {
  const cursor = useSelector((state: AppState) => state.cursors.byId[id])
  const pointer = useRef<HTMLDivElement>(null)
  const displayed = useRef<Point | null>(null)
  const { x, y, movedAt } = cursor ?? {}

  useLayoutEffect(() => {
    const element = pointer.current
    if (!element || x === undefined || y === undefined) return

    // A new batch can arrive mid-frame. Start at the rendered point, leaving the received point intact in Redux.
    const start = performance.now()
    const from = displayed.current ?? { x, y }
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches && (x !== from.x || y !== from.y)
    let frame = 0

    const draw = (now: number) => {
      const progress = animate ? Math.min(1, Math.max(0, now - start) / 100) : 1
      displayed.current = { x: from.x + (x - from.x) * progress, y: from.y + (y - from.y) * progress }
      const point = project(displayed.current, page)
      element.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`
      if (progress < 1) frame = requestAnimationFrame(draw)
    }

    draw(start)
    return () => cancelAnimationFrame(frame)
  }, [x, y, page])

  useLayoutEffect(() => {
    const element = pointer.current
    if (!element || movedAt == null) return

    const remaining = movedAt + idleMs - Date.now()
    element.toggleAttribute('data-idle', remaining <= 0)
    if (remaining <= 0) return

    const timer = window.setTimeout(() => element.setAttribute('data-idle', ''), remaining)
    return () => window.clearTimeout(timer)
  }, [movedAt])

  if (!cursor) return null

  return (
    <div ref={pointer} data-cursor={id} className="remote-pointer">
      <svg width="21" height="25" viewBox="0 0 21 25">
        <path
          d="M1 1 20 13 12 14 16 21.5 11 24 7 16 2 21Z"
          stroke="white"
          strokeWidth="1.5"
          strokeLinejoin="round"
          fill={cursor.color}
        />
      </svg>
      <span style={{ borderColor: cursor.color }} data-left={cursor.x > 0.75} data-above={cursor.y > 0.98}>
        {cursor.emoji} {cursor.country}
      </span>
    </div>
  )
}

type Props = { emoji: Emoji; initialPointer?: Point | undefined }

export default function CursorOverlay({ emoji, initialPointer }: Props) {
  const dispatch = useDispatch()
  const ids = useSelector(selectRemoteIds)
  const connection = useRef<ReturnType<typeof connect> | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const pointer = useRef(initialPointer)
  const [page, setPage] = useState<PageSize>({ width: 0, height: 0 })

  useEffect(() => {
    const room = connect(dispatch)
    connection.current = room
    const content = layer.current!
    const root = document.documentElement
    let size = { width: 0, height: 0 }

    function report() {
      if (!pointer.current) return
      const { x, y } = pointer.current
      room.move(normalize({ x: x + window.scrollX, y: y + window.scrollY }, size))
    }

    function move(event: PointerEvent) {
      if (!event.isPrimary) return
      pointer.current = { x: event.clientX, y: event.clientY }
      report()
    }

    function scroll() {
      // Translate the whole clipped layer so individual pointers stay anchored to the document.
      content.style.transform = `translate3d(${-window.scrollX}px, ${-window.scrollY}px, 0)`
      report()
    }

    function resize() {
      if (size.width === root.scrollWidth && size.height === root.scrollHeight) return
      size = { width: root.scrollWidth, height: root.scrollHeight }
      setPage(size)
      report()
    }

    const observer = new ResizeObserver(resize)
    observer.observe(root)
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', scroll)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerdown', move)
    resize()
    scroll()

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerdown', move)
      room.dispose()
      connection.current = null
    }
  }, [dispatch])

  useEffect(() => connection.current?.changeEmoji(emoji), [emoji, dispatch])

  return (
    <div className="cursor-overlay" aria-hidden="true">
      <div ref={layer}>
        {ids.map((id) => (
          <Pointer key={id} id={id} page={page} />
        ))}
      </div>
    </div>
  )
}
