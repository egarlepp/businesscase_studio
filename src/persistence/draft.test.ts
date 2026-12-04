import { describe, expect, it } from 'vitest';
import { calculateBusinessCase } from '../calculations/engine';
import { VALUE_CLAIM_KEYS, blankInputs, defaultAssumptions, defaultInputs } from '../data/defaults';
import { VALUE_TYPES, isClaimed } from '../data/valueTypes';
import {
  DRAFT_SCHEMA,
  DRAFT_VERSION,
  MAX_CASE_NAME_LENGTH,
  STORAGE_KEY,
  clearStoredDraft,
  createDraftFile,
  loadStoredDraft,
  parseDraft,
  parseDraftText,
  saveStoredDraft,
  type DraftState,
} from './draft';

const state: DraftState = {
  caseName: 'Pipeline Hub FY27 funding request',
  inputs: { ...defaultInputs, applicationName: 'Pipeline Hub', users: 120, currency: 'EUR' },
  scenario: 'Upside',
  assumptions: defaultAssumptions,
};

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

describe('draft export/import', () => {
  it('round-trips a versioned draft', () => {
    const file = createDraftFile(state, calculateBusinessCase(state.inputs), '0.3.0');
    expect(file.schema).toBe(DRAFT_SCHEMA);
    expect(file.version).toBe(DRAFT_VERSION);
    const parsed = parseDraftText(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state).toEqual(state);
      expect(parsed.guide).toBeNull();
      expect(parsed.warnings).toEqual([]);
    }
  });

  it('round-trips the case name and walkthrough answers', () => {
    const guide = {
      answers: {
        audience: 'cro' as const,
        stage: 'idea' as const,
        aiAssisted: 'yes' as const,
        buyOption: 'yes' as const,
        levers: ['productivity' as const],
      },
      stepId: 'profile-scope',
      done: ['profile-basics'],
    };
    const file = createDraftFile(state, calculateBusinessCase(state.inputs), '0.6.0', {
      guide: { ...guide, introDismissed: true } as typeof guide,
      now: new Date('2026-11-27T00:00:00Z'),
    });
    expect(file.caseName).toBe(state.caseName);
    expect(file.exportedAt).toBe('2026-11-27T00:00:00.000Z');
    expect(file.guide).toEqual(guide);
    const parsed = parseDraftText(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.caseName).toBe(state.caseName);
      expect(parsed.guide?.answers).toEqual(guide.answers);
      expect(parsed.warnings).toEqual([]);
    }
  });

  it('opens a format 1 file with no case name or walkthrough', () => {
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: 1,
      inputs: state.inputs,
      scenario: 'Upside',
      assumptions: [],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.caseName).toBe('');
      expect(parsed.state.inputs).toEqual(state.inputs);
      expect(parsed.guide).toBeNull();
      expect(parsed.warnings).toEqual([]);
    }
  });

  it('ignores extra fields and leaves missing ones blank instead of using sample figures', () => {
    const inputs: Record<string, unknown> = { ...defaultInputs, futureValueType: 42 };
    delete inputs.contractorHoursAvoided;
    delete inputs.influencedPipeline;
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: DRAFT_VERSION,
      caseName: 'Case',
      inputs,
      somethingNew: { nested: true },
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.inputs.contractorHoursAvoided).toBe(0);
      expect(parsed.state.inputs.influencedPipeline).toBe(0);
      expect(parsed.state.inputs).not.toHaveProperty('futureValueType');
      const text = parsed.warnings.join(' ');
      expect(text).toMatch(/futureValueType/);
      expect(text).toMatch(/left blank: contractorHoursAvoided, influencedPipeline/);
    }
  });

  it('trims, caps, and type-checks the case name', () => {
    const name = (caseName: unknown) => {
      const parsed = parseDraft({ schema: DRAFT_SCHEMA, version: 2, caseName, inputs: {} });
      return parsed.ok ? parsed.state.caseName : null;
    };
    expect(name('  Spaced  ')).toBe('Spaced');
    expect(name(42)).toBe('');
    expect(name('x'.repeat(500))).toHaveLength(MAX_CASE_NAME_LENGTH);
  });

  it('omits an unstarted walkthrough from the file and accepts one quietly', () => {
    const empty = { answers: null, stepId: null, done: [] };
    const file = createDraftFile(state, calculateBusinessCase(state.inputs), '0.6.0', {
      guide: empty,
    });
    expect(file).not.toHaveProperty('guide');
    const parsed = parseDraft({ ...file, guide: empty });
    expect(parsed.ok && parsed.guide).toBeNull();
    expect(parsed.ok && parsed.warnings).toEqual([]);
  });

  it('skips unrecognized walkthrough answers but keeps the case', () => {
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: 2,
      inputs: {},
      guide: { answers: { audience: 'nobody' } },
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.guide).toBeNull();
      expect(parsed.warnings.join(' ')).toMatch(/Walkthrough answers/);
    }
  });

  it('imports the legacy unversioned export format', () => {
    // Legacy exports predate monthsSinceLaunch.
    const legacyInputs: Partial<typeof defaultInputs> = { ...defaultInputs, users: 5 };
    delete legacyInputs.monthsSinceLaunch;
    const legacy = {
      inputs: legacyInputs,
      scenario: 'Conservative',
      results: {},
    };
    const parsed = parseDraft(legacy);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.inputs.users).toBe(5);
      expect(parsed.state.scenario).toBe('Conservative');
      expect(parsed.warnings.join(' ')).toMatch(/legacy/i);
      expect(parsed.warnings.join(' ')).toMatch(/monthsSinceLaunch/);
    }
  });

  it('rejects non-drafts, foreign schemas, and newer versions', () => {
    expect(parseDraftText('not json').ok).toBe(false);
    expect(parseDraft([]).ok).toBe(false);
    expect(parseDraft({ hello: 'world' }).ok).toBe(false);
    expect(parseDraft({ schema: 'other-app', version: 1, inputs: {} }).ok).toBe(false);
    const newer = parseDraft({ schema: DRAFT_SCHEMA, version: DRAFT_VERSION + 1, inputs: {} });
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.error).toMatch(/newer version/);
  });

  it('keeps defaults for wrongly typed values and reports ignored fields', () => {
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: 1,
      inputs: { users: '100', horizonYears: Infinity, evil: 1, applicationName: 7 },
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.inputs.users).toBe(blankInputs.users);
      expect(parsed.state.inputs.applicationName).toBe(blankInputs.applicationName);
      const text = parsed.warnings.join(' ');
      expect(text).toMatch(/users/);
      expect(text).toMatch(/evil/);
    }
  });

  it('leaves build vs buy unconfigured for drafts saved before v0.4.0', () => {
    const legacyInputs: Record<string, unknown> = { ...defaultInputs };
    for (const key of Object.keys(legacyInputs))
      if (key.startsWith('buy') || key.startsWith('bvb')) delete legacyInputs[key];
    const parsed = parseDraft({ schema: DRAFT_SCHEMA, version: 1, inputs: legacyInputs });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.inputs.buyImplementationCost).toBe(0);
      expect(parsed.state.inputs.buySubscriptionPerUserMonth).toBe(0);
      expect(parsed.state.inputs.buyBenefitFit).toBe(blankInputs.buyBenefitFit);
      const text = parsed.warnings.join(' ');
      expect(text).toMatch(/predates the build-vs-buy comparison/);
      expect(text).not.toMatch(/left blank:/);
    }
  });

  it('keeps the original four benefit types claimed for drafts saved before value claims', () => {
    const legacyInputs: Record<string, unknown> = { ...defaultInputs };
    for (const key of VALUE_CLAIM_KEYS) delete legacyInputs[key];
    const parsed = parseDraft({ schema: DRAFT_SCHEMA, version: 1, inputs: legacyInputs });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const inputs = parsed.state.inputs;
    for (const t of VALUE_TYPES) expect(isClaimed(inputs, t.id), t.id).toBe(t.core);
    expect(inputs.costRetiredSpend).toBe(0);
    expect(inputs.killCriterion).toBe('');
    // The legacy case calculates exactly as it did before claims existed.
    expect(calculateBusinessCase(inputs).totalBenefits).toBeCloseTo(
      calculateBusinessCase(defaultInputs).totalBenefits,
    );
    const text = parsed.warnings.join(' ');
    expect(text).toMatch(/predates value claims/);
    expect(text).not.toMatch(/left blank:/);
  });

  it('keeps build-vs-buy values from a current draft', () => {
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: 1,
      inputs: { ...defaultInputs, buyImplementationCost: 1234 },
    });
    expect(parsed.ok && parsed.state.inputs.buyImplementationCost).toBe(1234);
    expect(parsed.ok && parsed.warnings).toEqual([]);
  });

  it('normalizes an invalid currency to USD', () => {
    const parsed = parseDraft({ schema: DRAFT_SCHEMA, version: 1, inputs: { currency: 'XX' } });
    expect(parsed.ok && parsed.state.inputs.currency).toBe('USD');
  });

  it('sanitizes assumptions', () => {
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: 1,
      inputs: {},
      assumptions: [
        { name: 'Valid', confidence: 'Measured', status: 'Approved' },
        { name: 'Bad enums', confidence: 'Certain', status: 'Done' },
        { notAName: true },
        'nope',
      ],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.assumptions).toHaveLength(2);
      expect(parsed.state.assumptions[1]).toMatchObject({
        confidence: 'Estimated',
        status: 'Draft',
      });
      expect(parsed.state.assumptions[0].id).toBe('imported-1');
      expect(parsed.warnings.join(' ')).toMatch(/Skipped 2/);
    }
  });
});

describe('browser storage', () => {
  it('saves, loads, and clears a draft', () => {
    const storage = new MemoryStorage();
    expect(loadStoredDraft(storage)).toBeNull();
    expect(saveStoredDraft(storage, state)).toBe(true);
    expect(loadStoredDraft(storage)).toEqual(state);
    clearStoredDraft(storage);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('ignores corrupt stored data and missing storage', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{broken');
    expect(loadStoredDraft(storage)).toBeNull();
    expect(loadStoredDraft(undefined)).toBeNull();
    expect(saveStoredDraft(undefined, state)).toBe(false);
  });

  it('reports failure when storage throws (quota or privacy mode)', () => {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(saveStoredDraft(storage, state)).toBe(false);
  });
});

describe('team breakout in drafts', () => {
  it('round-trips teams through a saved file', () => {
    const file = createDraftFile(state, calculateBusinessCase(state.inputs), '0.11.0');
    expect(file.version).toBe(3);
    const parsed = parseDraftText(JSON.stringify(file));
    expect(parsed.ok && parsed.state.inputs.teams).toEqual(defaultInputs.teams);
  });

  it('opens a format 2 file without teams as one population, with no missing-field warning', () => {
    const { teams: _omit, ...older } = defaultInputs;
    void _omit;
    const parsed = parseDraft({
      schema: DRAFT_SCHEMA,
      version: 2,
      caseName: '',
      inputs: older,
      scenario: 'Expected',
      assumptions: [],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.state.inputs.teams).toEqual([]);
    expect(parsed.warnings.join(' ')).not.toMatch(/teams/);
  });
});
