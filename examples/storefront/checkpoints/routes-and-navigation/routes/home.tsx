import { Link } from '@reduxjs/waypoint'

export default function Home() {
  return (
    <main className="welcome">
      <title>Waypoint Outfitters</title>
      <h1>Take the long way.</h1>
      <p>Outdoor gear for day hikes, weekends at camp, and the miles in between.</p>
      <Link className="shop-link" to="/products">
        Browse gear
      </Link>
    </main>
  )
}
