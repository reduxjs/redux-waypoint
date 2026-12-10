import type { LinkProps, useNavigate, useNavigation } from '@reduxjs/waypoint'
import type { ComponentProps } from 'react'

import { Link } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

test('Link requires a literal destination and accepts anchor props', () => {
  type Props = ComponentProps<typeof Link>

  expectTypeOf<LinkProps<string>>().toEqualTypeOf<Props>()
  expectTypeOf<Props['scroll']>().toEqualTypeOf<boolean | undefined>()
  expectTypeOf<Props['to']>().toEqualTypeOf<string>()
  expectTypeOf<{ to: string; target: '_blank'; download: string; children: string }>().toExtend<Props>()
  expectTypeOf<'href'>().not.toExtend<keyof Props>()
})

test('Link and useNavigate infer required parameters from the destination pathname', () => {
  type Props = ComponentProps<typeof Link<'/projects/:id?sort=name#title'>>

  expectTypeOf<Props['params']>().toEqualTypeOf<{ id: string }>()
  expectTypeOf<ComponentProps<typeof Link<'/files/*'>>['params']>().toEqualTypeOf<{ '*': string }>()
  expectTypeOf<ComponentProps<typeof Link<'../'>>['params']>().toEqualTypeOf<undefined>()

  function check(navigate: ReturnType<typeof useNavigate>, destination: string) {
    navigate('/projects/:id', { params: { id: '42' }, search: { page: 2 }, replace: true })
    navigate('/projects')
    navigate(destination)
    navigate(destination, { params: {} })
    navigate(destination, { params: { id: '42' } })
    navigate('?sort=name', { scroll: true })
    navigate('#settings')
    navigate('https://example.com/')
    // @ts-expect-error A template requires all its named parameters.
    navigate('/projects/:id')
    // @ts-expect-error The destination has no parameter named "other".
    navigate('/projects/:id', { params: { other: '42' } })
    // @ts-expect-error A plain destination takes no parameters.
    navigate('/projects', { params: { id: '42' } })
  }

  expectTypeOf(check).toBeFunction()
  expectTypeOf<ReturnType<typeof useNavigation>['state']>().toEqualTypeOf<'idle' | 'loading'>()
})

test('only segment-start markers in an absolute app pathname introduce a route template', () => {
  function check(navigate: ReturnType<typeof useNavigate>, id: string, tab: string) {
    navigate(`/projects/${id}`)
    Link({ to: `/projects/${id}/edit?tab=${tab}#top` })
    navigate('/time/12:30/files/a*b')
    navigate('/topics/%3Aid?return=/:id#/*')
    navigate('../users/:user-id')
    navigate('//example.org/users/:user-id')
    navigate('https://example.org/files/*/more')
    navigate('/users/:user_id2/*?next=/:other#title', { params: { user_id2: id, '*': tab } })
    Link({ to: `/projects/:id/${tab}`, params: { id } })

    // @ts-expect-error A concrete interpolated segment doesn't supply the explicit :id.
    navigate(`/projects/:id/${tab}`)
    // @ts-expect-error A concrete URL's query doesn't introduce a path parameter.
    Link({ to: '/projects?return=/:id', params: { id } })
    // @ts-expect-error A name is a whole segment and cannot contain a hyphen.
    Link({ to: '/users/:user-id' })
    // @ts-expect-error Supplying params cannot repair an invalid template.
    navigate('/projects/:9id', { params: { '9id': id } })
    // @ts-expect-error A splat must be the whole last segment.
    navigate('/files/*/edit')
    // @ts-expect-error A valid member of a union cannot hide a malformed template.
    navigate(id ? '/projects' : '/projects/:id/:bad-name')
    // @ts-expect-error An empty interior segment makes this template invalid.
    Link({ to: '/projects//:id', params: { id } })
  }
  expectTypeOf(check).toBeFunction()
})
