import { useRouteData } from '@reduxjs/waypoint'

type Vault = typeof import('./identity-vault.server')

/** The vault renders only on the server, so the browser has none of its data. */
export default function IdentityVaultReader() {
  const vault = useRouteData<Vault>('/teams/:team/vault/:vault')

  return <p id="vault-reader">{vault.data.vault}</p>
}
