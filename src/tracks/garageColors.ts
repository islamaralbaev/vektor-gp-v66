/**
 * Garage colours: a team's own, except "Mening jamoam" (the player's team), whose garage wears the player's livery
 * colours from the car builder.
 */
import { MY_TEAM, type Team } from '../data/teams';
import { playerBuild } from '../cars/garageSave';

export function garageColor(team: Team): Team {
  if (team.id !== MY_TEAM) return team;
  try {
    const l = playerBuild(MY_TEAM).livery;
    return { ...team, primary: l.primary, secondary: l.secondary, accent: l.accent };
  } catch {
    return team;
  }
}
