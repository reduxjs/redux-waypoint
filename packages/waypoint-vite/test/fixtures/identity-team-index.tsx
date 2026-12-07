import { useRouteData } from '@reduxjs/waypoint'

type Team = typeof import('./identity-team')

/** An index shares its parent’s pattern, so the pattern names the parent. */
export default function IdentityTeamIndex() {
  const team = useRouteData<Team>('/teams/:team')

  return (
    <p id="team-index">
      Index of {team.data.name} ({team.params.team}), title {team.data.title}
    </p>
  )
}
