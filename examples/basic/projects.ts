const projects = [
  { id: '42', name: 'Trail atlas', description: 'A field guide to the local trail network.' },
  { id: 'café', name: 'Coffee map', description: 'A neighborhood directory of coffee shops.' },
]

export function listProjects() {
  return projects.map(({ id, name }) => ({ id, name }))
}

export async function findProject(id: string | undefined) {
  const project = projects.find((project) => project.id === id)
  return project && { ...project }
}
