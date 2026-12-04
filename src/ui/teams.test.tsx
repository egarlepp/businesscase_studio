// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { saveStoredDraft } from '../persistence/draft';
import { blankDraft, sampleDraft, saveWorkspacePrefs } from '../workspace/workspace';

const nav = () => within(screen.getByRole('navigation', { name: 'Sections' }));
const goTo = async (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(nav().getByRole('button', { name }));

beforeEach(() => {
  window.localStorage.clear();
  saveWorkspacePrefs(window.localStorage, { demoMode: false });
});

describe('Teams', () => {
  it('edits teams on Benefits and shows them on the Teams page', async () => {
    saveStoredDraft(window.localStorage, sampleDraft());
    const user = userEvent.setup();
    render(<App />);
    await goTo(user, 'Benefits');
    const editor = within(screen.getByRole('table', { name: 'Teams for user time savings' }));
    expect(editor.getByLabelText('Team 1 name')).toHaveValue('Finance operations');
    // The case-wide minutes field is replaced by the team figures.
    expect(screen.queryByLabelText('Minutes saved/user/week')).toBeNull();

    const users = editor.getByLabelText('Customer support users');
    await user.clear(users);
    await user.type(users, '100');
    await user.click(screen.getByRole('button', { name: 'Add team' }));
    const name = screen.getByLabelText('Team 3 name');
    await user.clear(name);
    await user.type(name, 'Field sales');

    await goTo(user, 'Teams');
    const comparison = within(screen.getByRole('table', { name: 'Team comparison' }));
    expect(comparison.getByRole('rowheader', { name: 'Customer support' })).toBeInTheDocument();
    expect(comparison.getByRole('rowheader', { name: 'Field sales' })).toBeInTheDocument();
    expect(screen.getByText('Largest team value').closest('article')).toHaveTextContent(
      'Customer support',
    );
    for (const s of ['Conservative', 'Expected', 'Upside'])
      expect(comparison.getByRole('columnheader', { name: s })).toBeInTheDocument();

    await goTo(user, 'Reports');
    expect(screen.getByRole('table', { name: /Time savings by team/ })).toBeInTheDocument();
  });

  it('splits a single population into teams and returns to it when every team is removed', async () => {
    saveStoredDraft(window.localStorage, {
      ...blankDraft(),
      inputs: { ...blankDraft().inputs, users: 40, minutesSavedPerUserWeek: 30 },
    });
    const user = userEvent.setup();
    render(<App />);
    await goTo(user, 'Teams');
    expect(screen.getByRole('heading', { name: 'No teams yet' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set up teams' }));

    const timeSaved = document.getElementById('claim-productivity') as HTMLInputElement;
    if (!timeSaved.checked) await user.click(timeSaved);
    await user.click(screen.getByRole('button', { name: 'Split users into teams' }));
    expect(screen.getByLabelText('All users users')).toHaveValue(40);
    expect(screen.getByLabelText('Team 2 users')).toHaveValue(0);

    await user.click(screen.getByRole('button', { name: 'Remove Team 2' }));
    await user.click(screen.getByRole('button', { name: 'Remove All users' }));
    expect(screen.getByRole('button', { name: 'Split users into teams' })).toBeInTheDocument();
    expect(screen.getByLabelText('Minutes saved/user/week')).toHaveValue(30);
  });
});
