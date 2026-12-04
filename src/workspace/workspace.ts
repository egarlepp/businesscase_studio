import {
  BUILD_VS_BUY_CATEGORY,
  BUILD_VS_BUY_KEYS,
  VALUE_CLAIM_KEYS,
  blankInputs,
  defaultAssumptions,
  defaultInputs,
  SCALAR_INPUT_KEYS,
} from '../data/defaults';
import { sameTeams } from '../calculations/teams';
import { loadStoredDraft, type DraftState } from '../persistence/draft';
import { SCOPE_INPUT_KEYS } from '../data/scope';

/**
 * Workspace mode, stored apart from the draft so that demo data never overwrites the user's own
 * case. Its presence also records that the user has made the first-launch choice.
 */
export const WORKSPACE_KEY = 'business-case-studio:workspace';
export const WORKSPACE_VERSION = 1;

export interface WorkspacePrefs {
  /** True while the sample case is shown. Demo edits are kept in memory only. */
  demoMode: boolean;
}

/** The illustrative case shipped with the app. Returns fresh copies on every call. */
export function sampleDraft(): DraftState {
  return {
    caseName: '',
    inputs: { ...defaultInputs, teams: defaultInputs.teams.map((t) => ({ ...t })) },
    scenario: 'Expected',
    assumptions: defaultAssumptions.map((item) => ({ ...item })),
  };
}

/** An empty case: no names, no figures, no assumptions. Returns fresh copies on every call. */
export function blankDraft(): DraftState {
  return {
    caseName: '',
    inputs: { ...blankInputs, teams: [] },
    scenario: 'Expected',
    assumptions: [],
  };
}

const SKIPPED_SAMPLE_KEYS = new Set<string>([
  ...BUILD_VS_BUY_KEYS,
  ...VALUE_CLAIM_KEYS,
  ...SCOPE_INPUT_KEYS,
]);

/**
 * True when a stored draft is the untouched sample case. Earlier versions saved the sample
 * on first load, so such a draft is not the user's work. Build-vs-buy inputs and assumptions are
 * ignored because drafts saved before 0.4.0 lack them and are migrated on load; value-claim inputs
 * likewise for drafts saved before 0.7.0.
 */
export function isSampleDraft(state: DraftState): boolean {
  if (state.caseName.trim()) return false;
  const inputsMatch = SCALAR_INPUT_KEYS.filter((key) => !SKIPPED_SAMPLE_KEYS.has(key)).every(
    (key) => state.inputs[key] === defaultInputs[key],
  );
  if (!inputsMatch) return false;
  // Drafts saved before 0.11.0 have no teams; the sample's teams were added then.
  if (state.inputs.teams.length && !sameTeams(state.inputs.teams, defaultInputs.teams))
    return false;
  const core = (items: DraftState['assumptions']) =>
    JSON.stringify(items.filter((item) => item.category !== BUILD_VS_BUY_CATEGORY));
  return core(state.assumptions) === core(defaultAssumptions);
}

/** True when any figure, name, or assumption differs from a blank case. */
export function hasEnteredData(state: DraftState): boolean {
  if (state.caseName.trim() || state.assumptions.length > 0) return true;
  if (state.inputs.teams.length > 0) return true;
  return SCALAR_INPUT_KEYS.some((key) => state.inputs[key] !== blankInputs[key]);
}

export function loadWorkspacePrefs(storage: Storage | undefined): WorkspacePrefs | null {
  if (!storage) return null;
  try {
    const text = storage.getItem(WORKSPACE_KEY);
    if (!text) return null;
    const data: unknown = JSON.parse(text);
    if (typeof data !== 'object' || data === null) return null;
    const demoMode = (data as Record<string, unknown>).demoMode;
    return typeof demoMode === 'boolean' ? { demoMode } : null;
  } catch {
    return null;
  }
}

export function saveWorkspacePrefs(storage: Storage | undefined, prefs: WorkspacePrefs): boolean {
  if (!storage) return false;
  try {
    storage.setItem(WORKSPACE_KEY, JSON.stringify({ version: WORKSPACE_VERSION, ...prefs }));
    return true;
  } catch {
    return false;
  }
}

export interface InitialWorkspace {
  draft: DraftState;
  demoMode: boolean;
  /** True on a first launch: the user has not yet chosen between a blank case and the demo. */
  needsChoice: boolean;
}

/**
 * Decide what to show on load.
 * - A saved mode wins: demo shows the sample, otherwise the saved draft (or a blank case).
 * - No saved mode but a draft with real edits (an upgrade from an earlier version): keep it.
 * - Otherwise (first launch, or an untouched legacy sample): ask, showing the demo meanwhile.
 */
export function resolveInitialWorkspace(storage: Storage | undefined): InitialWorkspace {
  const prefs = loadWorkspacePrefs(storage);
  const stored = loadStoredDraft(storage);
  if (prefs?.demoMode) return { draft: sampleDraft(), demoMode: true, needsChoice: false };
  if (prefs) return { draft: stored ?? blankDraft(), demoMode: false, needsChoice: false };
  if (stored && !isSampleDraft(stored))
    return { draft: stored, demoMode: false, needsChoice: false };
  return { draft: sampleDraft(), demoMode: true, needsChoice: true };
}
