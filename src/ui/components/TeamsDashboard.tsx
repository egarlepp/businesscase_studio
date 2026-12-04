import { useMemo } from 'react';
import { AlertTriangle, BarChart3, Scale, Sparkles, UsersRound } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { calculateBusinessCase } from '../../calculations/engine';
import { SCENARIOS, applyScenario } from '../../data/defaults';
import { isClaimed } from '../../data/valueTypes';
import { useChartColors } from '../../theme/theme';
import type { Inputs, Results, ScenarioName, TeamBenefit } from '../../types';
import type { Formatters } from '../format';
import { ChartTable } from './ChartTable';
import { PanelTitle } from './PanelTitle';

interface TeamsDashboardProps {
  /** The case as entered; scenarios are applied here for the comparison table. */
  inputs: Inputs;
  /** Results for the selected scenario. */
  results: Results;
  scenario: ScenarioName;
  fmt: Formatters;
  onEditTeams: () => void;
}

const teamLabel = (t: TeamBenefit, index: number) => t.name.trim() || `Team ${index + 1}`;
const perUser = (t: TeamBenefit) => (t.users > 0 ? t.annualBenefit / t.users : 0);

/** The Teams page: how user time savings break out by team. */
export function TeamsDashboard({
  inputs,
  results,
  scenario,
  fmt,
  onEditTeams,
}: TeamsDashboardProps) {
  const colors = useChartColors();
  const byScenario = useMemo(
    () =>
      new Map(
        SCENARIOS.map((s) => [
          s,
          new Map(
            calculateBusinessCase(applyScenario(inputs, s)).teamBreakdown.map((t) => [
              t.id,
              t.annualBenefit,
            ]),
          ),
        ]),
      ),
    [inputs],
  );

  const teams = results.teamBreakdown;
  const claimed = isClaimed(inputs, 'productivity');
  if (teams.length === 0)
    return (
      <section className="form-layout">
        <article className="panel span-2 teams-empty">
          <PanelTitle icon={UsersRound}>No teams yet</PanelTitle>
          <p className="body-copy">
            Time savings use one population of {fmt.number(inputs.users)} users. Split it into teams
            on the Benefits page when headcount, rates, minutes saved, or adoption differ between
            groups. This page then shows each team&apos;s value side by side.
            {!claimed &&
              ' Teams apply to user time savings, so claim Time saved on the Benefits page first.'}
          </p>
          <button type="button" className="primary" onClick={onEditTeams}>
            <UsersRound size={15} aria-hidden="true" />
            Set up teams
          </button>
        </article>
      </section>
    );

  const total = teams.reduce((sum, t) => sum + t.annualBenefit, 0);
  const users = teams.reduce((sum, t) => sum + t.users, 0);
  const hours = teams.reduce((sum, t) => sum + t.hoursSavedYear, 0);
  const ranked = teams
    .map((t, i) => ({ ...t, label: teamLabel(t, i) }))
    .sort((a, b) => b.annualBenefit - a.annualBenefit);
  const top = ranked[0];
  const chartData = ranked.map((t) => ({ name: t.label, value: t.annualBenefit }));

  return (
    <>
      {!claimed && (
        <div className="warning">
          <AlertTriangle size={17} />
          <span>
            Time saved is not claimed on the Benefits page, so every team counts zero. Claim it to
            include user time savings.
          </span>
        </div>
      )}
      <section className="metric-grid" aria-label="Team metrics">
        <article className="metric">
          <div className="metric-top">
            <span>Teams</span>
          </div>
          <strong>{fmt.number(teams.length)}</strong>
          <small>{fmt.number(users)} users in total</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Year-one time savings</span>
          </div>
          <strong>{fmt.money(total)}</strong>
          <small>
            {results.annualBenefits > 0
              ? `${fmt.percent(total / results.annualBenefits)} of recurring benefits`
              : `${scenario} scenario`}
          </small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Hours saved a year</span>
          </div>
          <strong>{fmt.number(Math.round(hours))}</strong>
          <small>After adoption and realization</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Largest team value</span>
          </div>
          <strong>{top.label}</strong>
          <small>
            {fmt.money(top.annualBenefit)} ({fmt.percent(top.share)})
          </small>
        </article>
      </section>

      <section className="dashboard-grid">
        <article className="panel">
          <div className="panel-heading">
            <div>
              <PanelTitle icon={BarChart3}>Year-one value by team</PanelTitle>
              <p>User time savings in the {scenario} scenario, largest first.</p>
            </div>
          </div>
          <div className="chart small" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickFormatter={fmt.moneyCompact} />
                <YAxis type="category" dataKey="name" width={140} />
                <Tooltip formatter={(v) => fmt.money(Number(v))} />
                <Bar
                  isAnimationActive={false}
                  dataKey="value"
                  name="Year-one value"
                  fill={colors.benefits}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ChartTable
            caption="Year-one value by team"
            columns={['Team', 'Year-one value']}
            rows={chartData.map((d) => [d.name, fmt.money(d.value)])}
          />
        </article>
        <article className="panel">
          <div className="panel-heading">
            <div>
              <PanelTitle icon={Sparkles}>Value per user</PanelTitle>
              <p>Year-one value divided by each team&apos;s users.</p>
            </div>
          </div>
          <div className="chart small" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={ranked.map((t) => ({ name: t.label, value: perUser(t) }))}
                layout="vertical"
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickFormatter={fmt.moneyCompact} />
                <YAxis type="category" dataKey="name" width={140} />
                <Tooltip formatter={(v) => fmt.money(Number(v))} />
                <Bar
                  isAnimationActive={false}
                  dataKey="value"
                  name="Value per user"
                  fill={colors.bar}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ChartTable
            caption="Value per user by team"
            columns={['Team', 'Value per user']}
            rows={ranked.map((t) => [t.label, fmt.money(perUser(t))])}
          />
        </article>
      </section>

      <section className="form-layout">
        <article className="panel span-2">
          <div className="panel-heading">
            <div>
              <PanelTitle icon={Scale}>Team comparison</PanelTitle>
              <p>Each team under every scenario. Edit the figures on the Benefits page.</p>
            </div>
            <button type="button" className="secondary" onClick={onEditTeams}>
              <UsersRound size={15} aria-hidden="true" />
              Edit teams
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Team comparison</caption>
              <thead>
                <tr>
                  <th scope="col">Team</th>
                  <th scope="col">Users</th>
                  <th scope="col">Hours saved/year</th>
                  <th scope="col">Value per user</th>
                  <th scope="col">Share</th>
                  {SCENARIOS.map((s) => (
                    <th scope="col" key={s} className={s === scenario ? 'selected-col' : ''}>
                      {s}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ranked.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">{t.label}</th>
                    <td>{fmt.number(t.users)}</td>
                    <td>{fmt.number(Math.round(t.hoursSavedYear))}</td>
                    <td>{fmt.money(perUser(t))}</td>
                    <td>{fmt.percent(t.share)}</td>
                    {SCENARIOS.map((s) => (
                      <td key={s} className={s === scenario ? 'selected-col' : ''}>
                        {fmt.money(byScenario.get(s)?.get(t.id) ?? 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td>{fmt.number(users)}</td>
                  <td>{fmt.number(Math.round(hours))}</td>
                  <td>{users > 0 ? fmt.money(total / users) : '—'}</td>
                  <td>{fmt.percent(total > 0 ? 1 : 0)}</td>
                  {SCENARIOS.map((s) => (
                    <td key={s} className={s === scenario ? 'selected-col' : ''}>
                      {fmt.money(
                        [...(byScenario.get(s)?.values() ?? [])].reduce((a, b) => a + b, 0),
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </article>
      </section>
    </>
  );
}

/** Team breakout for the Reports page; renders nothing for a case without teams. */
export function TeamsReport({
  results,
  scenario,
  fmt,
}: {
  results: Results;
  scenario: ScenarioName;
  fmt: Formatters;
}) {
  const teams = results.teamBreakdown;
  if (teams.length === 0) return null;
  return (
    <article className="panel span-2">
      <PanelTitle icon={UsersRound}>Time savings by team</PanelTitle>
      <div className="table-wrap">
        <table>
          <caption className="sr-only">Time savings by team, {scenario} scenario</caption>
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col">Users</th>
              <th scope="col">Hours saved/year</th>
              <th scope="col">Year-one value</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((t, i) => (
              <tr key={t.id}>
                <th scope="row">{teamLabel(t, i)}</th>
                <td>{fmt.number(t.users)}</td>
                <td>{fmt.number(Math.round(t.hoursSavedYear))}</td>
                <td>{fmt.money(t.annualBenefit)}</td>
                <td>{fmt.percent(t.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
