import { connections, marginCurve } from '../walkthrough/paths'

/** Keep the server calls beside their source and the two view paths anchored to the review area. */
export function connect(scene: HTMLElement) {
  const source = scene.querySelector('.route-source')!
  const page = scene.querySelector('.book-preview')!
  const reviews = scene.querySelector('.reviews-slot')!
  const inputs = scene.querySelector<HTMLElement>('.traveling-title')!
  const delay = scene.querySelector<HTMLElement>('.delay-value')!

  function draw() {
    const { origin, point, draw: path } = connections(scene)
    const code = source.getBoundingClientRect()
    const book = page.getBoundingClientRect()
    const stacked = book.left < code.right
    const gap = stacked ? origin.width - code.width : book.left - code.right
    const destination = point(reviews, stacked ? 'right' : 'left')

    function line(name: string) {
      return point(source.querySelector(`[data-expression="${name}"]`)!.closest('.line')!, 'right')
    }

    function loop(name: string, from: string, to: string) {
      const a = line(from)
      const b = line(to)
      const turn = a.x + gap * 0.93
      path(name, a, b, `C${turn} ${a.y} ${turn} ${b.y}`)
    }

    loop('input', 'usage', 'lookup')
    loop('work', 'lookup', 'sleep')
    for (const name of ['pending', 'reviews']) {
      const a = line(name)
      path(name, a, destination, stacked ? marginCurve(a, destination, origin.width - 14) : undefined)
    }

    const x = code.right - origin.left + gap / 2
    inputs.style.offsetPath = `path("M${x} ${line('usage').y} V${line('lookup').y}")`

    delay.style.top = `${line('sleep').y}px`
    delay.style.left = `${code.right - origin.left - 18}px`
  }

  const observer = new ResizeObserver(draw)
  for (const element of [scene, source, page, reviews]) observer.observe(element)
  return () => observer.disconnect()
}
