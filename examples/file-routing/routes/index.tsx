import { Link } from '@reduxjs/waypoint'

/** `routes/index.tsx` renders at `/`, inside the root layout. */
export default function Home() {
  return (
    <>
      <h1>A small book catalog</h1>
      <p>
        Every page in this application is a file in the <code>routes/</code> directory. There is no route configuration.
      </p>
      <p>
        <Link to="/books">Browse the catalog</Link>
      </p>
    </>
  )
}
