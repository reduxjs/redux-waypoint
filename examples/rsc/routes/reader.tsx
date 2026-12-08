import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useState } from 'react'

const styles = `
  body { font-family: Georgia, serif; max-width: 38rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.6; }
  header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #ddd; }
  header, button { font-family: system-ui, sans-serif; }
  .meta { color: gray; }
  aside { border-top: 1px solid #ddd; margin-top: 2rem; }
`

const textSizes = [80, 100, 120, 140]

/**
 * The root layout is a client component. Its text size lives in React state in the browser, and it stays mounted, so
 * the size carries over from article to article. The pages inside it arrive from the server as `children`.
 */
export default function Reader({ children }: RouteProps<typeof import('./reader')>) {
  const [size, setSize] = useState(100)
  const step = textSizes.indexOf(size)

  return (
    <>
      <title>Articles · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Articles</Link>
        </h1>
        <p>
          <button onClick={() => setSize(textSizes[step - 1]!)} disabled={step === 0}>
            Smaller text
          </button>{' '}
          <output aria-label="Text size">{size}%</output>{' '}
          <button onClick={() => setSize(textSizes[step + 1]!)} disabled={step === textSizes.length - 1}>
            Larger text
          </button>
        </p>
      </header>
      <main style={{ fontSize: `${size}%` }}>{children}</main>
    </>
  )
}
