import { BarChart3, Plus, Trash2, UsersRound } from 'lucide-react';
import {
  MAX_TEAMS,
  MAX_TEAM_NAME_LENGTH,
  createTeam,
  teamFromCaseWide,
  teamUserTotal,
  type TeamNumberField,
} from '../../calculations/teams';
import type { Inputs, Results, ScenarioName, TeamSegment } from '../../types';
import type { Formatters } from '../format';
import { PanelTitle } from './PanelTitle';

interface TeamsEditorProps {
  inputs: Inputs;
  /** Results for the selected scenario: the per-team values shown beside each row. */
  results: Results;
  scenario: ScenarioName;
  fmt: Formatters;
  onChange: (teams: TeamSegment[]) => void;
  /** Opens the Teams dashboard. */
  onOpenDashboard: () => void;
}

interface Column {
  field: TeamNumberField;
  label: string;
  kind: 'number' | 'money' | 'percent';
}

const COLUMNS: Column[] = [
  { field: 'users', label: 'Users', kind: 'number' },
  { field: 'loadedHourlyRate', label: 'Loaded hourly rate', kind: 'money' },
  { field: 'minutesSavedPerUserWeek', label: 'Minutes saved/user/week', kind: 'number' },
  { field: 'adoptionRate', label: 'Adoption', kind: 'percent' },
  { field: 'realizationRate', label: 'Realization', kind: 'percent' },
];

/** The editable team list behind user time savings, on the Benefits page. */
export function TeamsEditor({
  inputs,
  results,
  scenario,
  fmt,
  onChange,
  onOpenDashboard,
}: TeamsEditorProps) {
  const teams = inputs.teams;
  const valueById = new Map(results.teamBreakdown.map((t) => [t.id, t.annualBenefit]));
  const total = results.teamBreakdown.reduce((sum, t) => sum + t.annualBenefit, 0);
  const users = teamUserTotal(teams);

  const setField = (id: string, patch: Partial<TeamSegment>) =>
    onChange(teams.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const addTeam = () => onChange([...teams, createTeam(inputs, `Team ${teams.length + 1}`)]);
  const splitCaseWide = () =>
    onChange([teamFromCaseWide(inputs, 'All users'), createTeam(inputs, 'Team 2')]);
  const removeTeam = (id: string) => onChange(teams.filter((t) => t.id !== id));

  return (
    <article className="panel form-panel span-2 teams-editor">
      <div className="panel-heading">
        <div>
          <PanelTitle icon={UsersRound}>Teams</PanelTitle>
          <p>
            {teams.length
              ? 'Each team has its own size, rate, time saved, and uptake. User time savings add up across teams.'
              : `Time savings use one population: ${fmt.number(inputs.users)} users at ${fmt.money(inputs.loadedHourlyRate)} an hour. Split it into teams when headcount, rates, or uptake differ.`}
          </p>
        </div>
        {teams.length > 0 && (
          <button type="button" className="secondary" onClick={onOpenDashboard}>
            <BarChart3 size={15} aria-hidden="true" />
            Teams dashboard
          </button>
        )}
      </div>

      {teams.length === 0 ? (
        <button type="button" className="primary" onClick={splitCaseWide}>
          <UsersRound size={15} aria-hidden="true" />
          Split users into teams
        </button>
      ) : (
        <>
          <div className="table-wrap">
            <table className="teams-table">
              <caption className="sr-only">Teams for user time savings</caption>
              <thead>
                <tr>
                  <th scope="col">Team</th>
                  {COLUMNS.map((c) => (
                    <th scope="col" key={c.field}>
                      {c.label}
                    </th>
                  ))}
                  <th scope="col">Year-one value ({scenario})</th>
                  <th scope="col">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {teams.map((team, index) => {
                  const label = team.name.trim() || `Team ${index + 1}`;
                  return (
                    <tr key={team.id}>
                      <th scope="row">
                        <input
                          className="input"
                          aria-label={`Team ${index + 1} name`}
                          value={team.name}
                          maxLength={MAX_TEAM_NAME_LENGTH}
                          onChange={(e) => setField(team.id, { name: e.target.value })}
                        />
                      </th>
                      {COLUMNS.map((c) => (
                        <td key={c.field}>
                          <TeamNumberInput
                            label={`${label} ${c.label.toLowerCase()}`}
                            kind={c.kind}
                            value={team[c.field]}
                            fmt={fmt}
                            onChange={(value) => setField(team.id, { [c.field]: value })}
                          />
                        </td>
                      ))}
                      <td className="numeric">{fmt.money(valueById.get(team.id) ?? 0)}</td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Remove ${label}`}
                          title={`Remove ${label}`}
                          onClick={() => removeTeam(team.id)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td className="numeric">{fmt.number(users)}</td>
                  <td colSpan={COLUMNS.length - 1} />
                  <td className="numeric">{fmt.money(total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="teams-actions">
            <button
              type="button"
              className="secondary"
              onClick={addTeam}
              disabled={teams.length >= MAX_TEAMS}
            >
              <Plus size={15} aria-hidden="true" />
              Add team
            </button>
            <small>
              {users !== inputs.users
                ? `Teams add up to ${fmt.number(users)} users; the profile lists ${fmt.number(inputs.users)}.`
                : 'Removing every team returns to the single population on the Profile page.'}
            </small>
          </div>
        </>
      )}
    </article>
  );
}

function TeamNumberInput({
  label,
  kind,
  value,
  fmt,
  onChange,
}: {
  label: string;
  kind: Column['kind'];
  value: number;
  fmt: Formatters;
  onChange: (value: number) => void;
}) {
  const percent = kind === 'percent';
  const money = kind === 'money';
  const display = percent ? Math.round(value * 100 * 1000) / 1000 : value;
  return (
    <div className="input-wrap">
      {money && (
        <span className="prefix" aria-hidden="true">
          {fmt.currencySymbol}
        </span>
      )}
      <input
        className="input"
        type="number"
        inputMode="decimal"
        min={0}
        max={percent ? 100 : undefined}
        step={percent ? '0.1' : 'any'}
        aria-label={label}
        style={money ? { paddingLeft: `${0.9 + fmt.currencySymbol.length * 0.6}em` } : undefined}
        value={Number.isFinite(display) ? display : 0}
        onChange={(e) => {
          const next = e.target.value === '' ? 0 : Number(e.target.value);
          if (!Number.isFinite(next)) return;
          const bounded = Math.max(next, 0);
          onChange(percent ? Math.min(bounded / 100, 1) : bounded);
        }}
      />
      {percent && (
        <span className="suffix" aria-hidden="true">
          %
        </span>
      )}
    </div>
  );
}
