import type { Equal, Expect } from '../assert'

import ProjectCard from './project-card'

type Implementation = Parameters<typeof ProjectCard>[0]
export type Selected = Expect<Equal<Implementation['data'], { heading: string; count: number }>>
export type Raw = Expect<Equal<Implementation['loaderData'], { title: Promise<string>; count: number }>>

export const card = <ProjectCard projectId="42" />

// @ts-expect-error The module requires a project ID.
void (<ProjectCard />)
// @ts-expect-error Caller inputs retain their declared types.
void (<ProjectCard projectId={42} />)
// @ts-expect-error The caller cannot supply selected data, even via a spread.
void (<ProjectCard {...{ projectId: '42', data: { heading: 'forged', count: 1 } }} />)
// @ts-expect-error Only Waypoint supplies the raw loader record.
void (<ProjectCard projectId="42" loaderData={{ title: Promise.resolve(''), count: 1 }} />)
