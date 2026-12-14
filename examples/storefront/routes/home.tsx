import '../storefront.css'

export default function Home() {
  return (
    <>
      <title>Waypoint Outfitters</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="icon" href="/summit.svg" />

      <main className="welcome" lang="en">
        <a className="wordmark" href="/">
          <img src="/summit.svg" width="52" height="40" alt="" />
          Waypoint Outfitters
        </a>
        <h1>Take the long way.</h1>
        <p>Outdoor gear for day hikes, weekends at camp, and the miles in between.</p>
      </main>
    </>
  )
}
