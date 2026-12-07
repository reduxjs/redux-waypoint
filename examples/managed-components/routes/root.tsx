import type { RouteProps } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 48rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr)); gap: 1rem; }
  .card { border: 1px solid #ddd; border-radius: 0.5rem; padding: 0.75rem; }
  .card h3 { margin: 0; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 0 0.5rem; }
  dd { margin: 0; }
  [role="alert"] { color: firebrick; }
  [role="status"] { color: gray; }
`

/** The root layout wraps the page. */
export default function Root({ children }: RouteProps<typeof import('./root')>) {
  return (
    <>
      <title>Compare products · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>Compare products</h1>
      </header>
      <main>{children}</main>
    </>
  )
}
