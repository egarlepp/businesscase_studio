import type { Inputs, TeamBenefit, TeamSegment } from '../types';

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);
const positive = (v: number) => (Number.isFinite(v) ? Math.max(v, 0) : 0);

/** Most teams a case can hold; keeps files, tables, and charts readable. */
export const MAX_TEAMS = 50;
/** Longest team name kept on import. */
export const MAX_TEAM_NAME_LENGTH = 80;

/** Team fields that are shares (0–100%) and must never exceed 1. */
export const TEAM_RATE_FIELDS = ['adoptionRate', 'realizationRate'] as const;

export type TeamNumberField = Exclude<keyof TeamSegment, 'id' | 'name'>;

export const TEAM_NUMBER_FIELDS: readonly TeamNumberField[] = [
  'users',
  'loadedHourlyRate',
  'minutesSavedPerUserWeek',
  'adoptionRate',
  'realizationRate',
];

/**
 * Case-wide inputs that each team overrides for user time savings. When a case lists teams,
 * flexing one of these (in a scenario or the sensitivity analysis) flexes the matching field on
 * every team by the same factor, so the comparison still moves the productivity line.
 */
export const TEAM_LINKED_INPUTS: Partial<Record<keyof Inputs, TeamNumberField>> = {
  users: 'users',
  loadedHourlyRate: 'loadedHourlyRate',
  minutesSavedPerUserWeek: 'minutesSavedPerUserWeek',
  adoptionRate: 'adoptionRate',
  realizationRate: 'realizationRate',
};

let nextId = 0;
/** A unique id for a new team row. */
export function newTeamId(): string {
  nextId += 1;
  return `team-${Date.now().toString(36)}-${nextId}`;
}

/** A new team row, prefilled from the case-wide figures so the total does not jump. */
export function createTeam(inputs: Inputs, name: string): TeamSegment {
  return {
    id: newTeamId(),
    name,
    users: 0,
    loadedHourlyRate: positive(inputs.loadedHourlyRate),
    minutesSavedPerUserWeek: positive(inputs.minutesSavedPerUserWeek),
    adoptionRate: clamp01(inputs.adoptionRate),
    realizationRate: clamp01(inputs.realizationRate),
  };
}

/** The case-wide user population as one team: the starting point when a user splits it up. */
export function teamFromCaseWide(inputs: Inputs, name: string): TeamSegment {
  return { ...createTeam(inputs, name), users: positive(inputs.users) };
}

/** Annual value of the time one team saves, before the productivity claim gate. */
export function teamAnnualBenefit(team: TeamSegment, workWeeks: number): number {
  return (
    positive(team.users) *
    (positive(team.minutesSavedPerUserWeek) / 60) *
    positive(team.loadedHourlyRate) *
    positive(workWeeks) *
    clamp01(team.adoptionRate) *
    clamp01(team.realizationRate)
  );
}

/** Per-team user time savings. `gate` is 1 while productivity is claimed, 0 otherwise. */
export function teamBreakdown(inputs: Inputs, gate: number): TeamBenefit[] {
  const rows = inputs.teams.map((team) => {
    const annualBenefit = gate * teamAnnualBenefit(team, inputs.workWeeks);
    const hoursSavedYear =
      gate *
      positive(team.users) *
      (positive(team.minutesSavedPerUserWeek) / 60) *
      positive(inputs.workWeeks) *
      clamp01(team.adoptionRate) *
      clamp01(team.realizationRate);
    return {
      id: team.id,
      name: team.name,
      users: positive(team.users),
      hoursSavedYear,
      annualBenefit,
      share: 0,
    };
  });
  const total = rows.reduce((sum, row) => sum + row.annualBenefit, 0);
  for (const row of rows) row.share = total > 0 ? row.annualBenefit / total : 0;
  return rows;
}

/** Total users across the listed teams. */
export function teamUserTotal(teams: readonly TeamSegment[]): number {
  return teams.reduce((sum, t) => sum + positive(t.users), 0);
}

/** Scale one numeric field on every team; share fields are capped at 100%. */
export function scaleTeams(
  teams: readonly TeamSegment[],
  field: TeamNumberField,
  factor: number,
): TeamSegment[] {
  const isRate = (TEAM_RATE_FIELDS as readonly string[]).includes(field);
  return teams.map((t) => {
    const scaled = t[field] * factor;
    return { ...t, [field]: isRate ? Math.min(scaled, 1) : scaled };
  });
}

/**
 * Apply a multiplier on a case-wide input to the matching team field as well, when the input is
 * one teams override. Returns the teams unchanged otherwise.
 */
export function scaleLinkedTeams(
  teams: readonly TeamSegment[],
  key: keyof Inputs,
  factor: number,
): TeamSegment[] {
  const field = TEAM_LINKED_INPUTS[key];
  return field && teams.length ? scaleTeams(teams, field, factor) : [...teams];
}

/** Two team lists hold the same figures and names (ids ignored). */
export function sameTeams(a: readonly TeamSegment[], b: readonly TeamSegment[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (t, i) => t.name === b[i].name && TEAM_NUMBER_FIELDS.every((field) => t[field] === b[i][field]),
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Validate an untrusted team list from a saved file. Invalid rows are skipped and invalid numbers
 * fall back to zero; problems are reported through `warnings`.
 */
export function parseTeams(raw: unknown, warnings: string[]): TeamSegment[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    warnings.push('Teams were not a list; the case was opened without teams.');
    return [];
  }
  const teams: TeamSegment[] = [];
  const seen = new Set<string>();
  let skipped = 0,
    fixed = 0;
  for (const [index, entry] of raw.slice(0, MAX_TEAMS).entries()) {
    if (!isRecord(entry) || typeof entry.name !== 'string') {
      skipped++;
      continue;
    }
    let id = typeof entry.id === 'string' && entry.id ? entry.id.slice(0, 64) : '';
    if (!id || seen.has(id)) id = `imported-team-${index + 1}`;
    seen.add(id);
    const team: TeamSegment = {
      id,
      name: entry.name.slice(0, MAX_TEAM_NAME_LENGTH),
      users: 0,
      loadedHourlyRate: 0,
      minutesSavedPerUserWeek: 0,
      adoptionRate: 0,
      realizationRate: 0,
    };
    for (const field of TEAM_NUMBER_FIELDS) {
      const value = entry[field];
      if (typeof value === 'number' && Number.isFinite(value)) {
        const isRate = (TEAM_RATE_FIELDS as readonly string[]).includes(field);
        const bounded = isRate ? clamp01(value) : Math.max(value, 0);
        if (bounded !== value) fixed++;
        team[field] = bounded;
      } else if (value !== undefined) fixed++;
    }
    teams.push(team);
  }
  if (raw.length > MAX_TEAMS) warnings.push(`Only the first ${MAX_TEAMS} teams were imported.`);
  if (skipped) warnings.push(`Skipped ${skipped} invalid team(s).`);
  if (fixed) warnings.push(`Corrected ${fixed} out-of-range or invalid team figure(s).`);
  return teams;
}
