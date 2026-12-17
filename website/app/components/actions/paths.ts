import type { Point } from '../walkthrough/paths'

import { connections, marginCurve } from '../walkthrough/paths'

/** The two loops start and finish in the source. The other paths cross between the source and the application. */
export function connect(scene: HTMLElement, row: HTMLElement, object: HTMLElement) {
  const source = scene.querySelector('.route-source')!
  const result = scene.querySelector<HTMLElement>('.loader-result pre')!
  const list = scene.querySelector<HTMLElement>('.unread-slot')!
  const heading = list.querySelector('h3')!
  const value = scene.querySelector<HTMLElement>('.traveling-title')!
  const saved = scene.querySelector<HTMLElement>('.saved')!
  const refreshing = scene.querySelector<HTMLElement>('.refreshing')!

  function draw() {
    const { point, draw: path, origin } = connections(scene)
    const code = source.getBoundingClientRect()
    const data = result.getBoundingClientRect()
    const stacked = data.top >= code.bottom
    const side = stacked ? 'right' : 'left'
    const gap = stacked ? origin.width - code.width : data.left - code.right

    function line(name: string) {
      return point(source.querySelector(`[data-expression="${name}"]`)!.closest('.line')!, 'right')
    }

    function link(name: string, a: Point, b: Point) {
      path(name, a, b, stacked ? marginCurve(a, b, origin.width - 14) : undefined)
    }

    function loop(name: string, a: Point, b: Point) {
      const x = a.x + gap * (name === 'revalidate' ? 1.04 : 0.86)
      path(name, a, b, `C${x} ${a.y} ${x} ${b.y}`)
    }

    const field = line('field')
    const save = line('save')
    const entry = point(row, side)
    link('submit', entry, field)
    loop('action', line('form'), line('action'))
    loop('revalidate', save, line('loader'))
    link('return', line('wait'), point(result.querySelector('.line')!, side))

    // This path is only visible after the JSON row has collapsed. The pre keeps its original height.
    const last = result.querySelector('.line:last-child')!
    const y = data.bottom - origin.top - object.getBoundingClientRect().height - last.getBoundingClientRect().height / 2
    link('data', { x: point(last, side).x, y }, line('prop'))
    link('list', line('map'), point(heading, side))

    // Carry the submitted ID up to the handler. On small screens use the space beside the result heading.
    const half = value.offsetWidth / 2
    const header = point(scene.querySelector('.loader-result h3')!, 'right')
    const x = data.right - origin.left - half - 16
    const headerY = Math.max(header.y, data.top - origin.top - value.offsetHeight / 2 - 3)
    const wide = gap > value.offsetWidth + 60
    if (wide) {
      const start = entry.x - half - 12
      const end = field.x + half + 12
      const top = Math.min(origin.height - 25, Math.max(field.y, entry.y) + 30)
      value.style.offsetPath = `path("M${start} ${top} H${end + 24} Q${end} ${top} ${end} ${top - 24} V${save.y}")`
    } else {
      const end = Math.min(x, header.x + half + 12)
      value.style.offsetPath = `path("M${x + 12} ${headerY} H${end}")`
    }

    const middle = (save.y + line('loader').y) / 2
    saved.style.left = `${wide ? save.x + gap / 2 : x}px`
    saved.style.top = `${wide ? save.y : headerY}px`
    refreshing.style.left = `${wide ? save.x + gap * 0.33 : x}px`
    refreshing.style.top = `${wide ? middle : headerY}px`

    result.style.setProperty('--row-height', `${object.getBoundingClientRect().height}px`)
    list.style.setProperty('--row-height', `${row.getBoundingClientRect().height}px`)
  }

  const observer = new ResizeObserver(draw)
  for (const element of [scene, source, row, object, heading, value, result]) observer.observe(element)
  return () => observer.disconnect()
}
