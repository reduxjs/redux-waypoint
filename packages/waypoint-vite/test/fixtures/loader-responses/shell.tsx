import type { ReactNode } from 'react'

import { response } from '@reduxjs/waypoint'

/** The session token that the shell's loader renews. Only the Set-Cookie header may have it. */
export const sessionToken = 'session-token-sentinel'

export const loaderResponse = 'blocking'

export async function loader() {
  return response(
    { signedIn: true },
    {
      headers: [
        ['Set-Cookie', `session=${sessionToken}; HttpOnly; SameSite=Lax; Path=/`],
        ['Set-Cookie', 'theme=dark; Path=/'],
        ['Cache-Control', 'private, max-age=60'],
        ['Vary', 'Cookie, accept'],
      ],
    },
  )
}

export default function Shell({ children }: { children: ReactNode }) {
  return <main>{children}</main>
}
