import { describe, expect, it } from 'vitest';
import { applyScenario, blankInputs, defaultInputs } from '../data/defaults';
import { claimKey } from '../data/valueTypes';
import type { Inputs, TeamSegment } from '../types';
import { calculateBusinessCase } from './engine';
import { runSensitivity } from './sensitivity';
import {
  MAX_TEAMS,
  createTeam,
  parseTeams,
  sameTeams,
  scaleLinkedTeams,
  teamAnnualBenefit,
  teamFromCaseWide,
} from './teams';

const team = (over: Partial<TeamSegment> = {}): TeamSegment => ({
  id: 'a',
  name: 'Sales',
  users: 40,
  loadedHourlyRate: 100,
  minutesSavedPerUserWeek: 60,
  adoptionRate: 0.5,
  realizationRate: 0.5,
  ...over,
});

const singlePopulation: Inputs = { ...defaultInputs, teams: [] };

describe('team breakout', () => {
  it('keeps the sample case productivity identical to the single-population figure', () => {
    const split = calculateBusinessCase(defaultInputs);
    const single = calculateBusinessCase(singlePopulation);
    expect(split.benefitBreakdown.productivity).toBeCloseTo(
      single.benefitBreakdown.productivity,
      6,
    );
    expect(split.npv).toBeCloseTo(single.npv, 6);
    expect(split.teamBreakdown).toHaveLength(2);
    expect(single.teamBreakdown).toEqual([]);
  });

  it('values each team with its own figures and sums them into productivity', () => {
    const a = team();
    const b = team({ id: 'b', name: 'Ops', users: 10, loadedHourlyRate: 50, adoptionRate: 1 });
    const r = calculateBusinessCase({ ...defaultInputs, workWeeks: 48, teams: [a, b] });
    // 40 × 1h × $100 × 48 × 0.5 × 0.5 = 48,000; 10 × 1h × $50 × 48 × 1 × 0.5 = 12,000
    expect(teamAnnualBenefit(a, 48)).toBeCloseTo(48_000, 6);
    expect(r.teamBreakdown.map((t) => t.annualBenefit)).toEqual([48_000, 12_000]);
    expect(r.teamBreakdown.map((t) => t.share)).toEqual([0.8, 0.2]);
    expect(r.teamBreakdown[0].hoursSavedYear).toBeCloseTo(480, 6);
    expect(r.benefitBreakdown.productivity).toBeCloseTo(60_000, 6);
  });

  it('ignores the case-wide productivity inputs once teams are listed', () => {
    const withTeams: Inputs = { ...defaultInputs, teams: [team()] };
    const before = calculateBusinessCase(withTeams).benefitBreakdown.productivity;
    const after = calculateBusinessCase({
      ...withTeams,
      users: 999,
      minutesSavedPerUserWeek: 999,
      adoptionRate: 0.1,
    }).benefitBreakdown.productivity;
    expect(after).toBeCloseTo(before, 6);
  });

  it('counts zero for every team while productivity is not claimed', () => {
    const r = calculateBusinessCase({
      ...defaultInputs,
      [claimKey('productivity')]: 0,
    });
    expect(r.benefitBreakdown.productivity).toBe(0);
    expect(r.teamBreakdown.every((t) => t.annualBenefit === 0 && t.share === 0)).toBe(true);
  });

  it('warns when team users differ from the profile and when a team is at 100% adoption', () => {
    const r = calculateBusinessCase({
      ...defaultInputs,
      users: 80,
      teams: [team({ users: 50, adoptionRate: 1 })],
    });
    expect(r.warnings.some((w) => w.includes('Teams list 50 users'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('100% for Sales'))).toBe(true);
    expect(
      calculateBusinessCase(defaultInputs).warnings.some((w) => w.startsWith('Teams list')),
    ).toBe(false);
  });
});

describe('scenarios and sensitivity with teams', () => {
  it('scales each team’s adoption and realization by the scenario multipliers, capped at 100%', () => {
    const base: Inputs = { ...defaultInputs, teams: [team({ adoptionRate: 0.9 })] };
    const conservative = applyScenario(base, 'Conservative').teams[0];
    expect(conservative.adoptionRate).toBeCloseTo(0.72, 6);
    expect(conservative.realizationRate).toBeCloseTo(0.4, 6);
    expect(applyScenario(base, 'Upside').teams[0].adoptionRate).toBe(1);
    expect(applyScenario(base, 'Expected').teams[0]).toEqual(base.teams[0]);
    // The base case is never mutated.
    expect(base.teams[0].adoptionRate).toBe(0.9);
  });

  it('moves the same productivity value under a scenario with or without teams', () => {
    for (const s of ['Conservative', 'Upside'] as const) {
      const split = calculateBusinessCase(applyScenario(defaultInputs, s));
      const single = calculateBusinessCase(applyScenario(singlePopulation, s));
      expect(split.benefitBreakdown.productivity).toBeCloseTo(
        single.benefitBreakdown.productivity,
        6,
      );
    }
  });

  it('flexes every team when a linked driver is flexed', () => {
    expect(scaleLinkedTeams([team()], 'users', 1.2)[0].users).toBeCloseTo(48, 6);
    expect(scaleLinkedTeams([team()], 'managers', 1.2)[0]).toEqual(team());
    const split = runSensitivity(defaultInputs, 'npv', 0.2);
    const single = runSensitivity(singlePopulation, 'npv', 0.2);
    for (const key of ['users', 'minutesSavedPerUserWeek', 'adoptionRate'] as const) {
      const a = split.rows.find((row) => row.key === key);
      const b = single.rows.find((row) => row.key === key);
      expect(a, key).toBeDefined();
      expect(a!.swing).toBeCloseTo(b!.swing, 4);
    }
  });
});

describe('team helpers', () => {
  it('prefills new teams from the case-wide figures', () => {
    const t = createTeam(defaultInputs, 'New');
    expect(t).toMatchObject({
      name: 'New',
      users: 0,
      loadedHourlyRate: defaultInputs.loadedHourlyRate,
      minutesSavedPerUserWeek: defaultInputs.minutesSavedPerUserWeek,
      adoptionRate: defaultInputs.adoptionRate,
      realizationRate: defaultInputs.realizationRate,
    });
    expect(teamFromCaseWide(defaultInputs, 'All').users).toBe(defaultInputs.users);
    expect(createTeam(defaultInputs, 'x').id).not.toBe(createTeam(defaultInputs, 'x').id);
  });

  it('blank cases have no teams', () => {
    expect(blankInputs.teams).toEqual([]);
  });

  it('compares team lists by name and figures, ignoring ids', () => {
    expect(sameTeams([team()], [team({ id: 'other' })])).toBe(true);
    expect(sameTeams([team()], [team({ users: 41 })])).toBe(false);
    expect(sameTeams([team()], [])).toBe(false);
  });
});

describe('parseTeams', () => {
  it('returns no teams when the field is missing', () => {
    const warnings: string[] = [];
    expect(parseTeams(undefined, warnings)).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('rejects a non-list and skips invalid rows', () => {
    const warnings: string[] = [];
    expect(parseTeams({ name: 'x' }, warnings)).toEqual([]);
    expect(warnings[0]).toMatch(/not a list/);
    const rows = parseTeams([team(), 'nope', { users: 3 }], warnings);
    expect(rows).toEqual([team()]);
    expect(warnings.some((w) => w.includes('Skipped 2 invalid team'))).toBe(true);
  });

  it('bounds shares, negatives, and invalid numbers, and fixes duplicate ids', () => {
    const warnings: string[] = [];
    const rows = parseTeams(
      [
        team({ adoptionRate: 1.5, users: -4 }),
        { ...team(), realizationRate: 'high', name: 'x'.repeat(200) },
      ],
      warnings,
    );
    expect(rows[0]).toMatchObject({ adoptionRate: 1, users: 0 });
    expect(rows[1].realizationRate).toBe(0);
    expect(rows[1].name).toHaveLength(80);
    expect(rows[1].id).not.toBe(rows[0].id);
    expect(warnings.some((w) => w.includes('Corrected 3'))).toBe(true);
  });

  it('keeps at most MAX_TEAMS teams', () => {
    const warnings: string[] = [];
    const many = Array.from({ length: MAX_TEAMS + 5 }, (_, i) => team({ id: `t${i}` }));
    expect(parseTeams(many, warnings)).toHaveLength(MAX_TEAMS);
    expect(warnings.some((w) => w.includes(`first ${MAX_TEAMS} teams`))).toBe(true);
  });
});
