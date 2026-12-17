import { connect } from './paths'

/** All times are milliseconds on one repeating clock, including the still frame for each manual step. */
const start = { loader: 0, wait: 1050, result: 2400, prop: 3900, map: 5400, firstBook: 6350 }
const perBook = 1700

function animateLoader(scene: HTMLElement, titles: string[]) {
  const books = titles.map((title, index) => ({ title, at: start.firstBook + index * perBook }))
  const complete = start.firstBook + books.length * perBook
  const duration = complete + 2400
  const steps = [
    { at: start.loader, caption: 'Waypoint runs the loader on the server.' },
    { at: start.wait, caption: 'The loader waits for getBooks().' },
    { at: start.result, caption: 'The loader returns the books.' },
    { at: start.prop, caption: 'Waypoint passes the result to Books as data.' },
    { at: start.map, caption: 'Each book becomes a list item.' },
    ...books.map(({ at, title }) => ({ at, caption: `book.title → “${title}”` })),
    { at: complete, caption: 'The component renders the book list.' },
  ]

  const tracks: Animation[] = []

  function animate(target: Element, frames: [number, Keyframe][]) {
    const keyframes = frames.map(([time, style]) => ({ ...style, offset: time / duration, easing: 'ease-in-out' }))
    const track = target.animate(keyframes, { duration, iterations: Infinity })
    track.pause()
    tracks.push(track)
  }

  function show(target: Element, begin: number, end: number, active: Keyframe, idle: Keyframe, fade = 200) {
    animate(target, [
      [0, idle],
      [begin, idle],
      [begin + fade, active],
      [end - (end === duration ? 500 : fade), active],
      [end, idle],
      [duration, idle],
    ])
  }

  const active = { '--loader-focus': '100%' }
  const clear = { '--loader-focus': '0%' }

  function expression(name: string) {
    return scene.querySelector(`[data-expression="${name}"]`)!
  }

  function highlightLine(token: Element, begin: number, end: number) {
    const line = token.closest('.line')!
    show(line, begin, end, active, clear)
    return line
  }

  const loader = expression('loader')
  highlightLine(loader, start.loader, start.wait)
  show(loader, start.loader, start.wait, active, clear)

  // Awaiting and returning share a line, but emphasize different tokens.
  const from = highlightLine(expression('result'), start.wait, start.prop)
  show(expression('wait'), start.wait, start.result, active, clear)
  show(expression('result'), start.result, start.prop, active, clear)

  const prop = highlightLine(expression('prop'), start.prop, start.map)
  show(expression('prop'), start.prop + 300, start.map, active, clear)

  const map = expression('map')
  highlightLine(map, start.map, start.firstBook)
  show(map, start.map, start.firstBook, active, clear)

  const item = expression('title')
  const itemLine = highlightLine(item, start.firstBook, complete)

  const result = scene.querySelector('.loader-result pre')!
  show(
    result.querySelector('code')!,
    start.result + 300,
    duration,
    { opacity: 1, clipPath: 'inset(0)' },
    { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
    450,
  )

  const waiting = scene.querySelector('.waiting')!
  animate(waiting, [
    [0, { opacity: 0 }],
    [start.wait, { opacity: 0 }],
    [start.wait + 300, { opacity: 1 }],
    [start.wait + 650, { opacity: 0.25 }],
    [start.wait + 1000, { opacity: 1 }],
    [start.result, { opacity: 0 }],
    [duration, { opacity: 0 }],
  ])

  const disconnect = connect(scene, from, prop, itemLine)
  const paths = scene.querySelectorAll('.routes path')
  const pulses = scene.querySelectorAll('.pulse')

  function travel(target: Element, begin: number, end: number) {
    animate(target, [
      [0, { opacity: 0 }],
      [begin, { offsetDistance: '0%', opacity: 0 }],
      [begin + 100, { opacity: 1 }],
      [end - 100, { opacity: 1 }],
      [end, { offsetDistance: '100%', opacity: 0 }],
      [duration, { opacity: 0 }],
    ])
  }

  function trace(index: number, begin: number, end: number) {
    show(paths[index]!, begin, end + 450, { opacity: 1 }, { opacity: 0.28 })
    travel(pulses[index]!, begin, end)
  }

  trace(0, start.result, start.result + 550)
  trace(1, start.prop, start.prop + 750)

  const objects = result.querySelectorAll('.line')
  const rows = scene.querySelectorAll('li')
  const labels = scene.querySelectorAll('.traveling-title')
  const titleFrames: [number, Keyframe][] = [[0, clear]]

  // Trace each value through the same JSX. The real list was rendered together on the server.
  books.forEach(({ at }, index) => {
    const row = rows[index]!
    const arrival = at + 1050

    show(objects[index + 2]!, at, at + perBook, active, clear)
    titleFrames.push([at, clear], [at + 250, active], [arrival, active], [at + perBook, clear])
    trace(index + 2, at + 250, arrival)
    travel(labels[index]!, at + 300, arrival)

    show(row.querySelector('.skeleton')!, at + 250, duration, { opacity: 0 }, { opacity: 1 })
    show(row, arrival - 100, at + perBook, active, clear)
    show(
      row.querySelector('.book')!,
      arrival - 50,
      duration,
      { opacity: 1, translate: '0' },
      { opacity: 0, translate: '0 6px' },
    )
  })
  animate(item, [...titleFrames, [duration, clear]])

  return { tracks, duration, steps, disconnect }
}

/** The animations share the document clock. Only the caption needs a callback at step boundaries. */
export function createWalkthrough(
  scene: HTMLElement,
  titles: string[],
  setCaption: (caption: string) => void,
  setPlaying: (playing: boolean) => void,
) {
  const { tracks, duration, steps, disconnect } = animateLoader(scene, titles)
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = false
  let playing = !motion.matches
  let timer: number

  function time() {
    return Number(tracks[0]!.currentTime) % duration
  }

  function currentStep() {
    const now = time()
    const next = steps.findIndex(({ at }) => at > now)
    return (next === -1 ? steps.length : next) - 1
  }

  function updateCaption() {
    const index = currentStep()
    setCaption(steps[index]!.caption)
    if (playing && visible && !document.hidden) {
      const next = steps[index + 1]?.at ?? duration
      timer = window.setTimeout(updateCaption, Math.max(16, next - time()))
    }
  }

  function sync() {
    window.clearTimeout(timer)
    for (const track of tracks) {
      if (playing && visible && !document.hidden) track.play()
      else track.pause()
    }
    setPlaying(playing)
    updateCaption()
  }

  function seek(to: number) {
    for (const track of tracks) track.currentTime = to
    sync()
  }

  // Stop after the value has reached its destination, before its highlights fade.
  function stillFrame(index: number) {
    const next = steps[index + 1]
    return next ? next.at - 400 : duration - 1200
  }

  function reset() {
    playing = !motion.matches
    seek(playing ? 0 : stillFrame(steps.length - 1))
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting)
    sync()
  })
  observer.observe(scene)
  document.addEventListener('visibilitychange', sync)
  motion.addEventListener('change', reset)
  reset()

  return {
    toggle() {
      playing = !playing
      sync()
    },
    replay() {
      playing = !motion.matches
      seek(playing ? 0 : stillFrame(0))
    },
    step(direction: number) {
      playing = false
      const index = (currentStep() + direction + steps.length) % steps.length
      seek(stillFrame(index))
    },
    dispose() {
      observer.disconnect()
      disconnect()
      document.removeEventListener('visibilitychange', sync)
      motion.removeEventListener('change', reset)
      window.clearTimeout(timer)
      for (const track of tracks) track.cancel()
    },
  }
}
