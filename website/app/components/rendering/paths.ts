import { connections, marginCurve } from '../walkthrough/paths'

export function connect(scene: HTMLElement) {
  const source = scene.querySelector('.route-source')!
  const file = source.querySelector('.route-file')!
  const details = scene.querySelector('.book-details')!
  const button = scene.querySelector('.save-book')!
  const reviews = scene.querySelector('.reviews-slot')!
  const input = scene.querySelector<HTMLElement>('.book-id')!
  const result = scene.querySelector<HTMLElement>('.ratings')!

  function draw() {
    const { origin, point, draw: path } = connections(scene)
    const code = source.getBoundingClientRect()
    const page = details.getBoundingClientRect()
    const stacked = page.top >= code.bottom
    const gap = stacked ? origin.width - code.width : page.left - code.right
    const side = stacked ? 'right' : 'left'

    function line(name: string) {
      return point(source.querySelector(`[data-expression="${name}"]`)!.closest('.line')!, 'right')
    }

    function link(name: string, target: Element) {
      const a = line(name)
      const b = point(target, side)
      path(name, a, b, stacked ? marginCurve(a, b, origin.width - 14) : undefined)
    }

    function loop(name: string, from: string, to: string, value: HTMLElement) {
      const a = line(from)
      const b = line(to)
      const turn = a.x + gap * 0.93
      path(name, a, b, `C${turn} ${a.y} ${turn} ${b.y}`)

      const wide = gap > value.offsetWidth + 50
      const x = wide ? a.x + gap * 0.35 : a.x - value.offsetWidth / 2 - 12
      const fileBox = file.getBoundingClientRect()
      const y = wide ? a.y + 30 : fileBox.bottom - origin.top - value.offsetHeight / 2 - 7
      value.style.offsetPath = `path("M${x} ${y} V${wide ? b.y - 26 : y + 1}")`
    }

    link('details', details)
    link('save', button)
    loop('input', 'usage', 'id', input)
    link('pending', reviews)
    loop('result', 'lookup', 'prop', result)
    link('reviews', reviews)
  }

  const observer = new ResizeObserver(draw)
  for (const part of [scene, source, details, button, reviews, input, result]) observer.observe(part)
  return () => observer.disconnect()
}
