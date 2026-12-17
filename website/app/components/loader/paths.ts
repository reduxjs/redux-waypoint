import type { Point } from '../walkthrough/paths'

import { connections, marginCurve } from '../walkthrough/paths'

/** Use the actual line boxes as waypoints. Code may wrap after a font swap or at high zoom. */
export function connect(scene: HTMLElement, from: Element, prop: Element, item: Element) {
  const labels = scene.querySelectorAll<HTMLElement>('.traveling-title')
  const source = scene.querySelector('.route-source')!
  const result = scene.querySelector('.loader-result pre')!
  const rows = scene.querySelectorAll('li')

  function draw() {
    const { origin, point, draw: drawPath } = connections(scene)
    const code = source.getBoundingClientRect()
    const data = result.getBoundingClientRect()
    const stacked = data.top >= code.bottom
    const sideBySide = rows[0]!.getBoundingClientRect().left > data.right
    const entrySide = stacked ? 'right' : 'left'

    const listItem = point(item, 'right')
    const belowData = Math.max(listItem.y + 28, data.bottom - origin.top + 40)

    function link(name: string, a: Point, b: Point, inset: number) {
      let curve
      if (stacked) {
        curve = marginCurve(a, b, origin.width - inset)
      } else if (sideBySide && a === listItem) {
        // Leave space under the JSON for the title, then turn up towards its row.
        const turn = data.right - origin.left
        curve = `C${a.x + 60} ${a.y} ${a.x + 48} ${belowData} ${turn - 36} ${belowData}`
        curve += ` C${turn + 60} ${belowData} ${turn - 12} ${b.y}`
      }

      drawPath(name, a, b, curve)
    }

    link('return', point(from, 'right'), point(result.querySelector('.line:first-child')!, entrySide), 9)
    link('data', point(result.querySelector('.line:last-child')!, entrySide), point(prop, 'right'), 19)

    rows.forEach((row, index) => {
      const entry = point(row, entrySide)
      link(`book-${index}`, listItem, entry, 13)

      const label = labels[index]!
      const half = label.offsetWidth / 2
      if (sideBySide) {
        label.style.offsetPath = `path("M${listItem.x + half + 16} ${belowData + 30} H${entry.x - half - 40}")`
      } else {
        // On narrow screens carry the title into the empty row to avoid crossing the source or JSON.
        const start = stacked ? entry.x - half : entry.x + 12
        const end = entry.x + ((stacked ? -1 : 1) * row.clientWidth) / 2
        label.style.offsetPath = `path("M${start} ${entry.y} H${end}")`
      }
    })
  }

  const observer = new ResizeObserver(draw)
  for (const element of [scene, source, result, from, prop, item, ...rows, ...labels]) observer.observe(element)
  return () => observer.disconnect()
}
