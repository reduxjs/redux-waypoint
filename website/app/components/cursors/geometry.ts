export type Point = { x: number; y: number }

export type PageSize = { width: number; height: number }

/** Overscroll and dragging outside the viewport can put the pointer beyond the document edges. */
function fraction(value: number, extent: number) {
  return extent > 0 ? Math.max(0, Math.min(1, value / extent)) : 0
}

export function normalize({ x, y }: Point, { width, height }: PageSize): Point {
  return { x: fraction(x, width), y: fraction(y, height) }
}

export function project({ x, y }: Point, { width, height }: PageSize): Point {
  return { x: x * width, y: y * height }
}
