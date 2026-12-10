import { dayOf } from '../calendar'
import { Agenda } from '../components/Agenda'
import Assignment from '../components/Assignment'
import Panel from '../components/Panel'
import { ProjectHeading } from '../components/ProjectHeading.server'

export default function Schedule() {
  const start = new Date('2027-02-01T09:30:00Z')
  const assignments = new Map([['Ada', 'Atlas']])

  return (
    <>
      <h1>Schedule for {dayOf(start)}</h1>
      <Agenda start={start}>
        <Panel title="Project">
          <ProjectHeading id="atlas" />
        </Panel>
      </Agenda>
      <Assignment projects={assignments} />
    </>
  )
}
