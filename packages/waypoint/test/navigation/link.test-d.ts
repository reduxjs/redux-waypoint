import type { Link, useNavigate, useNavigation } from '@reduxjs/waypoint'
import type { ComponentProps } from 'react'

import { expectTypeOf, test } from 'vitest'

test('Link requires a literal destination and accepts anchor props', () => {
  type Props = ComponentProps<typeof Link>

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
    navigate('?sort=name')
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
