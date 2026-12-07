import { Link } from '@reduxjs/waypoint'

/** The home page is public. The notebook's middleware sends visitors to sign in first. */
export default function Home() {
  return (
    <>
      <p>A private notebook. Each demo user sees only their own notes.</p>
      <p>
        <Link to="/notes">Open your notebook</Link>
      </p>
    </>
  )
}
