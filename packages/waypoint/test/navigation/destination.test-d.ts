import type { useNavigate } from '@reduxjs/waypoint'

import { Link, redirect } from '@reduxjs/waypoint'
import { test } from 'vitest'

declare const navigate: ReturnType<typeof useNavigate>
declare const to: '/projects/:projectId?tab=one' | '/teams/:teamId#members'
declare const concreteOrSplat: '/projects' | '/files/*'

test('one params object must work for every possible destination', () => {
  const params = { projectId: '42', teamId: '7' }

  redirect(to, { params })
  Link({ to, params })
  navigate(to, { params })

  // @ts-expect-error The destination could be a team.
  redirect(to, { params: { projectId: '42' } })
  // @ts-expect-error The destination could be a project.
  Link({ to, params: { teamId: '7' } })
  // @ts-expect-error The destination could be a team.
  navigate(to, { params: { projectId: '42' } })
})

test('narrowing the destination also narrows its required parameters', () => {
  if (to === '/projects/:projectId?tab=one') {
    redirect(to, { params: { projectId: '42' } })
  } else {
    Link({ to, params: { teamId: '7' } })
    navigate(to, { params: { teamId: '7' } })
  }
})

test('concrete destinations add no requirements and cannot hide a template', () => {
  redirect(concreteOrSplat, { params: { '*': 'notes/a' } })

  // @ts-expect-error The splat is required until the path is known to be concrete.
  navigate(concreteOrSplat)
  if (concreteOrSplat === '/projects') navigate(concreteOrSplat)
})
