import type { RouteProps } from '@reduxjs/waypoint'

export default function RootLayout({ children }: RouteProps<typeof import('./root')>) {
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
