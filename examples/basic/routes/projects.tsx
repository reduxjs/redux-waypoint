import type { ReactNode } from 'react'

export default function ProjectsLayout({ children }: { children?: ReactNode }) {
  return (
    <>
      <h1>Projects</h1>
      <ul>
        <li>
          <a href="/projects/42">Project 42</a>
        </li>
        <li>
          <a href="/projects/caf%C3%A9">Project café</a>
        </li>
      </ul>
      {children}
    </>
  )
}
