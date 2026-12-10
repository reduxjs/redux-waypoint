import type { ComponentProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'

import { Component, lazy, memo } from 'react'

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

type Reason<Problem> = Problem[keyof Problem]
type JsonInputReason = 'Declare caller inputs as a JSON object. Use JSON values for its fields and array items.'

export type FunctionInput = Expect<Equal<Reason<ComponentProps<Module, { callback?: () => void }>>, JsonInputReason>>
export type DateInput = Expect<
  Equal<Reason<ComponentProps<Module, { events: readonly (Date | string)[] }>>, JsonInputReason>
>
export type UndefinedElement = Expect<
  Equal<Reason<ComponentProps<Module, { ids: (number | undefined)[] }>>, JsonInputReason>
>
export type RequiredUndefined = Expect<
  Equal<Reason<ComponentProps<Module, { label: string | undefined }>>, JsonInputReason>
>
export type ChildrenInput = Expect<
  Equal<
    Reason<ComponentProps<Module, { children: string }>>,
    'Declare children beside ComponentProps, outside the caller inputs.'
  >
>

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

declare function InvalidCard(props: ComponentProps<{}, { since: Date }>): null
// @ts-expect-error Supplying the declared field cannot make a non-JSON input valid.
void (<InvalidCard since={new Date()} />)

declare const DefaultedCard: typeof InvalidCard & { defaultProps: Record<symbol, unknown> }
// @ts-expect-error JSX defaults cannot make the private diagnostic key optional.
void (<DefaultedCard />)

// React defaults are applied to ordinary components, including when wrapped in memo.
class Label extends Component<{ text: string }> {
  static defaultProps = { text: 'Label' }
  render() {
    return this.props.text
  }
}
const MemoLabel = memo(Label)
void (<MemoLabel />)
// @ts-expect-error Providing the defaulted prop still checks its declared type.
void (<Label text={42} />)

const MemoCard = memo(ProjectCard)
const LazyCard = lazy(() => import('./project-card'))
void (<MemoCard projectId="42" />)
void (<LazyCard projectId="42" />)
// @ts-expect-error A memoized managed component still requires its caller inputs.
void (<MemoCard />)
// @ts-expect-error A lazy managed component still rejects injected data through a spread.
void (<LazyCard {...{ projectId: '42', data: { heading: 'forged', count: 1 } }} />)
