import { redirect } from '@reduxjs/waypoint'

// This server program has no DOM library or route registration.
export function loader(id: string) {
  return redirect('/unregistered/:id', {
    params: { id },
    headers: [
      ['Set-Cookie', 'one=1'],
      ['Set-Cookie', 'two=2'],
    ],
  })
}

// @ts-expect-error Even without registration, the template requires its parameter.
redirect('/unregistered/:id')
