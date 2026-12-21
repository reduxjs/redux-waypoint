import type { ErrorBoundaryProps, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

export const routeId = 'vault'

type Module = typeof import('./identity-vault.server')
type Team = typeof import('./identity-team')

export function loader({ params }: LoaderArgs) {
  return { vault: `Vault ${params.vault}`, privateField: 'vault-private-record' }
}

/** A Server Component reads the routes above it here, and receives what it selects as props. */
export function select(_state: unknown, { loaderData, routeData }: SelectArgs<Module>) {
  const team = routeData<Team>('/teams/:team')

  return {
    vault: loaderData.vault,
    team: team.loaderData.name,
    tab: typeof team.search.tab === 'string' ? team.search.tab : 'overview',
  }
}

export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return <p id="vault-error">Vault error: {error.message}</p>
}

export default function IdentityVault({ data, children }: RouteProps<Module>) {
  return (
    <section id="vault">
      <p id="vault-summary">
        {data.vault} of {data.team} on {data.tab}
      </p>
      {children}
    </section>
  )
}
