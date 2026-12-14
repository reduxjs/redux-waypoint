import type { ReactNode } from 'react'

import { createCookie, response } from '@reduxjs/waypoint'

/** The session token that the shell's loader renews. Only the Set-Cookie header may have it. */
export const sessionToken = 'session-token-sentinel'

const session = createCookie('session')
const theme = createCookie('theme', { httpOnly: false })

export async function loader() {
  const headers = new Headers({ 'Cache-Control': 'private, max-age=60', Vary: 'Cookie, accept' })
  session.set(headers, sessionToken)
  theme.set(headers, 'dark')

  return response({ signedIn: true }, { headers })
}

export default function Shell({ children }: { children: ReactNode }) {
  return <main>{children}</main>
}
