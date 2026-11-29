import type { ReactNode } from 'react'

export default function RootLayout({ children }: { children?: ReactNode }) {
  return (
    <>
      <title>Redux Waypoint 🧭</title>
      <nav aria-label="Main">
        <a href="/">Home</a> · <a href="/projects">Projects</a>
      </nav>
      <main>{children}</main>
    </>
  )
}
