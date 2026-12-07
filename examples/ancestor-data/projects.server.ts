/**
 * The projects live in this server's memory. A real application would use a database here. The `.server` suffix
 * keeps this module out of the browser.
 */
export type Project = { slug: string; name: string; lead: string; description: string }
export type Task = { id: string; title: string; done: boolean }

const projects: (Project & { tasks: Task[] })[] = [
  {
    slug: 'community-garden',
    name: 'Community garden',
    lead: 'Rosa',
    description: 'Turn the empty lot on Elm Street into raised beds that anyone on the block can tend.',
    tasks: [
      { id: '1', title: 'Get a permit from the city', done: true },
      { id: '2', title: 'Build six raised beds', done: false },
      { id: '3', title: 'Set up a watering rota', done: false },
    ],
  },
  {
    slug: 'book-swap',
    name: 'Book swap',
    lead: 'Jamal',
    description: 'A little free library outside the café, restocked every month.',
    tasks: [
      { id: '1', title: 'Ask the café for a spot', done: true },
      { id: '2', title: 'Collect the first fifty books', done: false },
    ],
  },
]

export function listProjects(): Project[] {
  return projects.map(({ slug, name, lead, description }) => ({ slug, name, lead, description }))
}

/** Read one project. A missing project throws, so the project route shows its Error view. */
export function getProject(slug: string): Project {
  const project = listProjects().find((project) => project.slug === slug)
  if (!project) throw new Error(`There's no project named ${slug}.`)

  return project
}

/** Tasks arrive asynchronously, as a database query's would. */
export async function listTasks(slug: string): Promise<Task[]> {
  return structuredClone(projects.find((project) => project.slug === slug)?.tasks ?? [])
}
