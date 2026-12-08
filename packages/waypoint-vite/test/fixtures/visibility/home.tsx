import { useState } from 'react'

import Reminder from '../components/Reminder'

export default function Home() {
  const [reminding, setReminding] = useState(false)

  return (
    <>
      <h1>Home</h1>
      <button onClick={() => setReminding(true)}>Remind me</button>
      {reminding && <Reminder topic="the release" />}
    </>
  )
}
