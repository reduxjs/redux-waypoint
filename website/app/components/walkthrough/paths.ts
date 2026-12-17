export type Point = { x: number; y: number }

/** Use scene-local names so reordering the SVG paths never changes which one a step animates. */
export function routeElements(scene: HTMLElement, name: string) {
  const selector = `[data-route="${name}"]`
  return {
    path: scene.querySelector<SVGPathElement>(`path${selector}`)!,
    pulse: scene.querySelector<HTMLElement>(`.pulse${selector}`)!,
  }
}

/** Measure the ends of a connection in the same coordinates as its SVG and traveling value. */
export function connections(scene: HTMLElement) {
  const origin = scene.getBoundingClientRect()

  function point(element: Element, side: 'left' | 'right'): Point {
    const rect = element.getBoundingClientRect()
    return { x: rect[side] - origin.left, y: rect.top + rect.height / 2 - origin.top }
  }

  function draw(name: string, a: Point, b: Point, curve?: string) {
    const middle = (a.x + b.x) / 2
    const controls = curve ?? `C${middle} ${a.y} ${middle} ${b.y}`
    const d = `M${a.x} ${a.y} ${controls} ${b.x} ${b.y}`
    const { path, pulse } = routeElements(scene, name)
    path.setAttribute('d', d)
    pulse.style.offsetPath = `path("${d}")`
  }

  return { origin, point, draw }
}

/** On phones the path turns into the outer margin and runs alongside the stacked blocks. */
export function marginCurve(a: Point, b: Point, x: number) {
  const bend = Math.sign(b.y - a.y) * 24
  return `Q${x} ${a.y} ${x} ${a.y + bend} V${b.y - bend} Q${x} ${b.y}`
}
