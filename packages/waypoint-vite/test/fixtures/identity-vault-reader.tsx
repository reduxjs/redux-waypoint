import { useRouteData } from '@reduxjs/waypoint'

/** The vault renders only on the server, so the browser has none of its data. */
export default function IdentityVaultReader() {
  const vault = useRouteData('vault')

  return <p id="vault-reader">{vault.data.vault}</p>
}
