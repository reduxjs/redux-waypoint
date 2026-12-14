import type { ComponentProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'

import { Component, lazy, memo } from 'react'

import ProjectCard from './project-card'
import ProjectPanel from './project-panel'
import SummaryCard from './summary-card'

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

type ModuleWithSchemas = { params: import('zod').ZodNumber; search: import('zod').ZodDate }

export function ProjectLink({ params, search, projectId }: ComponentProps<ModuleWithSchemas, { projectId: number }>) {
  // Only the explicitly supplied ID is numeric. The URL can supply multiple limits.
  const limit = typeof search.limit === 'string' ? search.limit : search.limit?.[0]

  return (
    <a href={`/projects/${projectId.toFixed()}`} title={params.projectId?.trim()}>
      {limit}
    </a>
  )
}

void (<ProjectLink projectId={42} />)
// @ts-expect-error The caller supplies a number even though the component sees raw URL values.
void (<ProjectLink projectId="42" />)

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

// @ts-expect-error Optional nested fields retain their declared types.
void (<ProjectCard projectId="42" options={{ labels: [3] }} />)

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

type SummaryCardModule = typeof import('./summary-card')
type SummaryCardProps = Parameters<typeof SummaryCard>[0]
export type InferredSelection = Expect<
  Equal<SummaryCardProps['data'], { heading: string; compact: boolean; note: string | undefined }>
>
type Loader = Parameters<SummaryCardModule['loader']>[0]
type Selector = Parameters<SummaryCardModule['select']>[1]
export type CallerInputs = Expect<Equal<Loader['props'], Selector['props']>>
export type LoaderRecord = Expect<
  Equal<Awaited<ReturnType<SummaryCardModule['loader']>>, SummaryCardProps['loaderData']>
>
export type ComponentLookup = Expect<Equal<Extract<'routeData', keyof Selector>, never>>
export type CallerError = Expect<Equal<Parameters<SummaryCardModule['Pending']>[0]['error'], string | undefined>>
export type FailureError = Expect<
  Equal<Parameters<SummaryCardModule['ErrorBoundary']>[0]['error'], { readonly message: string }>
>

const summaryInputs: Loader['props'] = { title: 'Overview' }
void (<SummaryCard {...summaryInputs}>Details</SummaryCard>)
// @ts-expect-error Children belong to the view and never reach the loader.
export type LoaderChildren = Loader['props']['children']
// @ts-expect-error The caller must supply a title.
void (<SummaryCard />)
// @ts-expect-error Optional caller inputs retain their types.
void (<SummaryCard title="Overview" error={3} />)
// @ts-expect-error The component declares only title and error as caller fields.
void (<SummaryCard title="Overview" detail="Unknown" />)
// @ts-expect-error Caller props do not include the server's data.
void (<SummaryCard {...{ title: 'Overview', data: {} }} />)

// @ts-expect-error Even a component with no caller fields must declare its inputs.
export type MissingInputs = ComponentProps<Module>

declare function EmptyCard(props: ComponentProps<{}, {}>): null
void (<EmptyCard />)
// @ts-expect-error An empty input type declares no named caller fields.
void (<EmptyCard title="Overview" />)

type Target = { kind: 'project'; id: string; note?: string } | { kind: 'team'; slug: string }
declare function TargetCard(props: ComponentProps<{}, Target>): null
void (<TargetCard kind="project" id="42" note="urgent" />)
void (<TargetCard kind="team" slug="design" />)
// @ts-expect-error A team must supply a slug.
void (<TargetCard kind="team" id="42" />)
// @ts-expect-error A note belongs only to a project.
void (<TargetCard kind="team" slug="design" note="urgent" />)

declare function Counts(props: ComponentProps<{}, Record<string, number>>): null
void (<Counts completed={3} remaining={2} />)
// @ts-expect-error Each dictionary entry must be a number.
void (<Counts completed="three" />)
// @ts-expect-error Framework fields stay reserved even for a dictionary.
void (<Counts data={3} />)
