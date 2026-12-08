import type { ComponentProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'

import ProjectCard from './project-card'
import ProjectPanel from './project-panel'

type Implementation = Parameters<typeof ProjectCard>[0]

export type Selected = Expect<Equal<Implementation['data'], { heading: string; count: number }>>
export type Raw = Expect<Equal<Implementation['loaderData'], { title: Promise<string>; count: number }>>

export const card = <ProjectCard projectId="42" />
export const withOptions = <ProjectCard projectId="42" options={{ labels: ['urgent'] }} />
export const withoutOptions = <ProjectCard projectId="42" options={undefined} />
export const panel = (
  <ProjectPanel title="Activity">
    <ProjectCard projectId="42" />
  </ProjectPanel>
)

type Module = typeof import('./project-card')

export type FunctionInput = Expect<Equal<ComponentProps<Module, { callback?: () => void }>, never>>
export type DateInput = Expect<Equal<ComponentProps<Module, { events: readonly (Date | string)[] }>, never>>
export type UndefinedElement = Expect<Equal<ComponentProps<Module, { ids: (number | undefined)[] }>, never>>
export type RequiredUndefined = Expect<Equal<ComponentProps<Module, { label: string | undefined }>, never>>
export type ChildrenInput = Expect<Equal<ComponentProps<Module, { children: string }>, never>>

// @ts-expect-error The module requires a project ID.
void (<ProjectCard />)

// @ts-expect-error Caller inputs retain their declared types.
void (<ProjectCard projectId={42} />)

// @ts-expect-error The caller cannot supply selected data, even via a spread.
void (<ProjectCard {...{ projectId: '42', data: { heading: 'forged', count: 1 } }} />)

// @ts-expect-error Only Waypoint supplies the raw loader record.
void (<ProjectCard projectId="42" loaderData={{ title: Promise.resolve(''), count: 1 }} />)

// @ts-expect-error Only a component that declares children receives them.
void (<ProjectCard projectId="42">Unused</ProjectCard>)

// @ts-expect-error The panel's children don't replace its inputs.
void (<ProjectPanel>Activity</ProjectPanel>)
