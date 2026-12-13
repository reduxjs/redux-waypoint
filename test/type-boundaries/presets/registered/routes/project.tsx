import { Link } from '@reduxjs/waypoint'

// The basic example opts into both checks locally.
// @ts-expect-error An absent property and an explicit undefined are distinct.
export const options: { title?: string } = { title: undefined }

// @ts-expect-error An array lookup can miss.
export const first: string = ['home'][0]

export default function Project({ projectId }: { projectId: string }) {
  return (
    <>
      <Link to="/projects/:projectId" params={{ projectId }} />
      {/* @ts-expect-error Only the unregistered application accepts this template. */}
      <Link to="/projects/:id" params={{ id: projectId }} />
    </>
  )
}
