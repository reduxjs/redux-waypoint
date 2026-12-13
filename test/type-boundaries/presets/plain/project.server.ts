// @ts-expect-error The Node project has no DOM.
document.createElement('a')

// @ts-expect-error Strict null checking applies to server helpers too.
export const invalid: string = null

export function readProject() {
  const id = process.env.PROJECT_ID ?? 'home'
  return { id, title: Buffer.from(id).toString('utf8') }
}
