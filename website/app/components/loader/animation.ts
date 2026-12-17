import { timeline } from '../walkthrough/timeline'
import { connect } from './paths'

/** All times are milliseconds on one repeating clock, including the still frame for each manual step. */
const start = { loader: 0, wait: 1050, result: 2400, prop: 3900, map: 5400, firstBook: 6350 }
const perBook = 1700

export function animateLoader(scene: HTMLElement, titles: string[]) {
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

  const { tracks, animate, show, active, clear, expression, highlightLine, trace, travel } = timeline(scene, duration)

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

  trace('return', start.result, start.result + 550)
  trace('data', start.prop, start.prop + 750)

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
    trace(`book-${index}`, at + 250, arrival)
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

  return { tracks, duration, steps, disconnect, reducedStep: steps.length - 1 }
}
