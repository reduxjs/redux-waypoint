import { routeElements } from './paths'

export type Timeline = {
  tracks: Animation[]
  duration: number
  steps: { at: number; caption: string; still?: number }[]
  reducedStep: number
  startStep?: number
  disconnect: () => void
}

/** Synchronize highlights and moving values on the same repeating Web Animations clock. */
export function timeline(scene: HTMLElement, duration: number) {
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

  const active = { '--line-focus': '100%' }
  const clear = { '--line-focus': '0%' }

  function expression(name: string) {
    return scene.querySelector(`[data-expression="${name}"]`)!
  }

  function highlightLine(token: Element, begin: number, end: number) {
    const line = token.closest('.line')!
    show(line, begin, end, active, clear)
    return line
  }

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

  function trace(name: string, begin: number, end: number, idle = 0.28, linger = 450) {
    const { path, pulse } = routeElements(scene, name)
    show(path, begin, end + linger, { opacity: 1 }, { opacity: idle })
    travel(pulse, begin, end)
  }

  return { tracks, animate, show, active, clear, expression, highlightLine, travel, trace }
}

/** The animations share the document clock. Only the caption needs a callback at step boundaries. */
export function createWalkthrough(
  scene: HTMLElement,
  { tracks, duration, steps, disconnect, reducedStep, startStep }: Timeline,
  setCaption: (caption: string) => void,
  setPlaying: (playing: boolean) => void,
) {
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
    return steps[index]!.still ?? (next ? next.at - 400 : duration - 1200)
  }

  function reset() {
    playing = !motion.matches
    seek(playing ? 0 : stillFrame(reducedStep))
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting)
    sync()
  })
  observer.observe(scene)
  document.addEventListener('visibilitychange', sync)
  motion.addEventListener('change', reset)
  seek(playing ? steps[startStep ?? 0]!.at : stillFrame(startStep ?? reducedStep))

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
