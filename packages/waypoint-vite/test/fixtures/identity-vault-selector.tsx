import type { ErrorBoundaryProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./identity-vault-selector')
type Vault = typeof import('./identity-vault.server')

/** This selector also runs in the browser, which has none of the vault’s data. */
export function select(_state: unknown, { routeData }: SelectArgs<Module>) {
  return { vault: routeData<Vault>('/teams/:team/vault/:vault').params.vault }
}

export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return <p id="vault-selector-error">Vault selector error: {error.message}</p>
}

export default function IdentityVaultSelector() {
  return <p id="vault-selector">Unreachable</p>
}
