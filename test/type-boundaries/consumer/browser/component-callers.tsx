import type { ComponentProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'

import ProjectCard from './project-card'

type Implementation = Parameters<typeof ProjectCard>[0]

export type Selected = Expect<Equal<Implementation['data'], { heading: string; count: number }>>
export type Raw = Expect<Equal<Implementation['loaderData'], { title: Promise<string>; count: number }>>

export const card = <ProjectCard projectId="42" />
export const withOptions = <ProjectCard projectId="42" options={{ labels: ['urgent'] }} />
export const withoutOptions = <ProjectCard projectId="42" options={undefined} />

type Module = typeof import('./project-card')

export type FunctionInput = Expect<Equal<ComponentProps<Module, { callback?: () => void }>, never>>
export type DateInput = Expect<Equal<ComponentProps<Module, { events: readonly (Date | string)[] }>, never>>
export type UndefinedElement = Expect<Equal<ComponentProps<Module, { ids: (number | undefined)[] }>, never>>
export type RequiredUndefined = Expect<Equal<ComponentProps<Module, { label: string | undefined }>, never>>

// @ts-expect-error The module requires a project ID.
void (<ProjectCard />)

// @ts-expect-error Caller inputs retain their declared types.
void (<ProjectCard projectId={42} />)

// @ts-expect-error The caller cannot supply selected data, even via a spread.
void (<ProjectCard {...{ projectId: '42', data: { heading: 'forged', count: 1 } }} />)

// @ts-expect-error Only Waypoint supplies the raw loader record.
void (<ProjectCard projectId="42" loaderData={{ title: Promise.resolve(''), count: 1 }} />)
