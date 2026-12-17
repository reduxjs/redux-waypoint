type Point = { x: number; y: number }

/** Use the actual line boxes as waypoints. Code may wrap after a font swap or at high zoom. */
export function connect(scene: HTMLElement, from: Element, prop: Element, item: Element) {
  const paths = scene.querySelectorAll<SVGPathElement>('.routes path')
  const pulses = scene.querySelectorAll<HTMLElement>('.pulse')
  const labels = scene.querySelectorAll<HTMLElement>('.traveling-title')
  const source = scene.querySelector('.route-source')!
  const result = scene.querySelector('.loader-result pre')!
  const rows = scene.querySelectorAll('li')

  function draw() {
    const origin = scene.getBoundingClientRect()
    const code = source.getBoundingClientRect()
    const data = result.getBoundingClientRect()
    const stacked = data.top >= code.bottom
    const sideBySide = rows[0]!.getBoundingClientRect().left > data.right
    const entrySide = stacked ? 'right' : 'left'

    function point(element: Element, side: 'left' | 'right'): Point {
      const rect = element.getBoundingClientRect()
      return { x: rect[side] - origin.left, y: rect.top + rect.height / 2 - origin.top }
    }

    const listItem = point(item, 'right')
    const belowData = Math.max(listItem.y + 28, data.bottom - origin.top + 40)

    function link(index: number, a: Point, b: Point, inset: number) {
      const middle = (a.x + b.x) / 2
      let curve = `C${middle} ${a.y} ${middle} ${b.y} ${b.x} ${b.y}`

      if (stacked) {
        // Run down the outer margin, clear of the text in all three blocks.
        const x = origin.width - inset
        const bend = Math.sign(b.y - a.y) * 24
        curve = `Q${x} ${a.y} ${x} ${a.y + bend} V${b.y - bend} Q${x} ${b.y} ${b.x} ${b.y}`
      } else if (sideBySide && a === listItem) {
        // Leave space under the JSON for the title, then turn up towards its row.
        const turn = data.right - origin.left
        curve = `C${a.x + 60} ${a.y} ${a.x + 48} ${belowData} ${turn - 36} ${belowData}`
        curve += ` C${turn + 60} ${belowData} ${turn - 12} ${b.y} ${b.x} ${b.y}`
      }

      const d = `M${a.x} ${a.y} ${curve}`
      paths[index]!.setAttribute('d', d)
      pulses[index]!.style.offsetPath = `path("${d}")`
    }

    link(0, point(from, 'right'), point(result.querySelector('.line:first-child')!, entrySide), 9)
    link(1, point(result.querySelector('.line:last-child')!, entrySide), point(prop, 'right'), 19)

    rows.forEach((row, index) => {
      const entry = point(row, entrySide)
      link(index + 2, listItem, entry, 13)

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
