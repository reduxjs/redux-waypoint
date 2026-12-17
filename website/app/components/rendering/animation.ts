import { timeline } from '../walkthrough/timeline'
import { connect } from './paths'

export const stage = { pending: 4, save: 5, resolved: 6, reveal: 7, complete: 8 }

const button = 1600
const usage = 2800
const lookup = 4050
const pending = 4700
const save = 6100
const resolved = 8100
const reveal = 9900
const complete = 11800
const duration = 15300

/** The first pass waits at the end of the save step for the real managed view. */
export function animateRendering(scene: HTMLElement) {
  const steps = [
    { at: 0, caption: 'The server renders the book details.' },
    { at: button, caption: 'Save to list is a client component.' },
    { at: usage, caption: 'Rendering Reviews passes it the book ID.' },
    { at: lookup, caption: 'Reviews has its own server loader.' },
    { at: pending, caption: 'Waypoint shows Pending while reviews load.' },
    { at: save, caption: 'The rest of the page is already interactive.' },
    { at: resolved, caption: 'Waypoint passes the resolved reviews as data.' },
    { at: reveal, caption: 'Only the reviews need to change.' },
    { at: complete, caption: 'The book and your selection stay in place.' },
  ]

  const { tracks, show, animate, active, clear, expression, highlightLine, travel, trace } = timeline(scene, duration)

  function highlight(name: string, start: number, end: number) {
    const token = expression(name)
    highlightLine(token, start, end)
    show(token, start, end, active, clear)
  }

  highlight('book', 0, 750)
  highlight('details', 600, button + 150)
  trace('details', 600, button)
  show(scene.querySelector('.book-details')!, 600, duration, { opacity: 1 }, { opacity: 0 }, 450)
  show(
    scene.querySelector('.save-book')!,
    button,
    duration,
    { opacity: 1, visibility: 'visible' },
    { opacity: 0, visibility: 'hidden' },
    350,
  )

  // The same line runs twice, first during composition and again while Pending is visible.
  const saveToken = expression('save')
  for (const target of [saveToken, saveToken.closest('.line')!]) {
    animate(target, [
      [0, clear],
      [button, clear],
      [button + 200, active],
      [usage - 200, active],
      [usage, clear],
      [save, clear],
      [save + 200, active],
      [resolved - 250, active],
      [resolved, clear],
      [duration, clear],
    ])
  }
  trace('save', save, save + 800, 0)
  highlight('usage', usage, lookup + 100)
  trace('input', usage + 150, lookup + 250, 0)
  travel(scene.querySelector('.book-id')!, usage + 250, lookup + 350)
  highlight('loader', lookup - 200, pending + 150)
  show(expression('id'), lookup - 150, pending + 250, active, clear)

  const call = expression('lookup')
  animate(call, [
    [0, clear],
    [lookup, clear],
    [pending, active],
    [resolved + 450, active],
    [resolved + 850, clear],
    [duration, clear],
  ])
  highlight('pending', pending, resolved)
  highlight('skeleton', pending + 250, save + 200)
  trace('pending', pending + 250, save, 0)

  highlightLine(call, resolved, resolved + 950)
  trace('result', resolved + 100, reveal, 0)
  travel(scene.querySelector('.ratings')!, resolved + 250, reveal)
  highlight('prop', reveal - 500, reveal + 450)
  highlight('list', reveal, complete)
  show(expression('reviews'), reveal, complete, active, clear)
  trace('reviews', reveal + 100, reveal + 1050)
  show(scene.querySelector('.reviews-slot')!, pending - 200, duration, { opacity: 1 }, { opacity: 0 })

  return { tracks, duration, steps, reducedStep: stage.pending, disconnect: connect(scene) }
}
