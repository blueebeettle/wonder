/**
 * Stage 3F.1 / 3F.2 — exploration view selection and the Journey trail.
 *
 * Pure logic only (there is no DOM in `node --test`): which view opens on mobile vs desktop, how an explicit
 * choice is remembered and validated, and how the path of visited topics grows, shrinks and survives changes to
 * the discovered graph. What these tests cannot show — that the real workspace keeps its state while the view
 * switches — is checked in a browser and by the structural guard at the end of this file.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_EXPLORATION_VIEW,
  DESKTOP_MEDIA_QUERY,
  EXPLORATION_VIEW_STORAGE_KEY,
  EXPLORATION_VIEW_STORAGE_VERSION,
  isExplorationView,
  parseExplorationViewPreferences,
  readExplorationViewPreferences,
  resolveExplorationView,
  saveExplorationViewPreference,
  serializeExplorationViewPreferences,
  viewportClassFor,
  type PreferenceStorage,
} from '../src/utils/explorationView.ts';
import {
  MAX_TRAIL_LENGTH,
  canGoBack,
  createTrail,
  currentTopic,
  goBack,
  jumpToIndex,
  resolveTrail,
  returnToRoot,
  visitTopic,
} from '../src/utils/journeyTrail.ts';

/** A tiny in-memory stand-in for localStorage that also records which keys were written. */
function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const written: string[] = [];
  const storage: PreferenceStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      written.push(key);
      data.set(key, value);
    },
  };
  return { storage, data, written };
}

// ---------------------------------------------------------------------------------------------------------
// Which view opens
// ---------------------------------------------------------------------------------------------------------

test('defaults: Journey on mobile, Graph on desktop, with no saved choice', () => {
  assert.deepEqual(DEFAULT_EXPLORATION_VIEW, { mobile: 'journey', desktop: 'graph' });
  assert.equal(resolveExplorationView({}, 'mobile'), 'journey');
  assert.equal(resolveExplorationView({}, 'desktop'), 'graph');
});

test('the mobile/desktop split is the existing 768px (Tailwind md) breakpoint', () => {
  assert.equal(DESKTOP_MEDIA_QUERY, '(min-width: 768px)');
  assert.equal(viewportClassFor(true), 'desktop');
  assert.equal(viewportClassFor(false), 'mobile');
});

test('an explicit choice wins over the default, for its own viewport class only', () => {
  assert.equal(resolveExplorationView({ mobile: 'graph' }, 'mobile'), 'graph');
  assert.equal(resolveExplorationView({ mobile: 'graph' }, 'desktop'), 'graph'); // desktop default
  assert.equal(resolveExplorationView({ desktop: 'journey' }, 'desktop'), 'journey');
  assert.equal(resolveExplorationView({ desktop: 'journey' }, 'mobile'), 'journey'); // mobile default
  // The mobile choice never decides the desktop view (and vice versa).
  assert.equal(resolveExplorationView({ mobile: 'graph', desktop: 'journey' }, 'mobile'), 'graph');
  assert.equal(resolveExplorationView({ mobile: 'graph', desktop: 'journey' }, 'desktop'), 'journey');
  assert.equal(resolveExplorationView({ mobile: 'journey', desktop: 'graph' }, 'mobile'), 'journey');
});

test('isExplorationView accepts exactly the two views', () => {
  assert.equal(isExplorationView('graph'), true);
  assert.equal(isExplorationView('journey'), true);
  for (const bad of ['Graph', 'list', '', null, undefined, 1, {}, ['graph']]) {
    assert.equal(isExplorationView(bad), false, `rejects ${JSON.stringify(bad)}`);
  }
});

// ---------------------------------------------------------------------------------------------------------
// The stored preference: its own key, validated
// ---------------------------------------------------------------------------------------------------------

test('the preference has its own key and does not reuse an existing rh.* key', () => {
  assert.equal(EXPLORATION_VIEW_STORAGE_KEY, 'wonder.explorationView');
  assert.equal(EXPLORATION_VIEW_STORAGE_KEY.startsWith('rh.'), false);
});

test('parse: valid payloads round-trip, and only explicit choices are written', () => {
  assert.deepEqual(
    parseExplorationViewPreferences(
      serializeExplorationViewPreferences({ mobile: 'graph', desktop: 'journey' })
    ),
    { mobile: 'graph', desktop: 'journey' }
  );
  const onlyMobile = serializeExplorationViewPreferences({ mobile: 'graph' });
  assert.deepEqual(JSON.parse(onlyMobile), {
    version: EXPLORATION_VIEW_STORAGE_VERSION,
    mobile: 'graph',
  });
  assert.deepEqual(parseExplorationViewPreferences(onlyMobile), { mobile: 'graph' });
  assert.deepEqual(JSON.parse(serializeExplorationViewPreferences({})), {
    version: EXPLORATION_VIEW_STORAGE_VERSION,
  });
});

test('parse: malformed, foreign and wrong-version data is ignored, never trusted', () => {
  const ignored: Array<string | null | undefined> = [
    null,
    undefined,
    '',
    'not json',
    '{',
    'null',
    'true',
    '42',
    '"graph"',
    '[]',
    '["graph","journey"]',
    '{}', // no version
    JSON.stringify({ mobile: 'graph' }), // no version
    JSON.stringify({ version: 0, mobile: 'graph' }),
    JSON.stringify({ version: 2, mobile: 'graph' }),
    JSON.stringify({ version: '1', mobile: 'graph' }),
  ];
  for (const raw of ignored) {
    assert.deepEqual(parseExplorationViewPreferences(raw), {}, `ignores ${JSON.stringify(raw)}`);
  }
});

test('parse: invalid values are dropped one by one while valid ones are kept', () => {
  const raw = JSON.stringify({ version: 1, mobile: 'list', desktop: 'journey', extra: 'graph' });
  assert.deepEqual(parseExplorationViewPreferences(raw), { desktop: 'journey' });
  const prototypeNoise = JSON.stringify({ version: 1, mobile: 'graph', __proto__: { desktop: 'journey' } });
  assert.deepEqual(parseExplorationViewPreferences(prototypeNoise), { mobile: 'graph' });
});

test('corrupt stored data falls back to the defaults on both viewport classes', () => {
  const { storage } = memoryStorage({ [EXPLORATION_VIEW_STORAGE_KEY]: '{"version":1,"mobile":' });
  const preferences = readExplorationViewPreferences(storage);
  assert.deepEqual(preferences, {});
  assert.equal(resolveExplorationView(preferences, 'mobile'), 'journey');
  assert.equal(resolveExplorationView(preferences, 'desktop'), 'graph');
});

// ---------------------------------------------------------------------------------------------------------
// Saving a choice
// ---------------------------------------------------------------------------------------------------------

test('saving a mobile choice leaves the desktop choice alone, and the other way round', () => {
  const { storage } = memoryStorage();
  assert.deepEqual(saveExplorationViewPreference('mobile', 'graph', storage), { mobile: 'graph' });
  assert.deepEqual(saveExplorationViewPreference('desktop', 'journey', storage), {
    mobile: 'graph',
    desktop: 'journey',
  });
  // Choosing again on mobile keeps the desktop choice.
  assert.deepEqual(saveExplorationViewPreference('mobile', 'journey', storage), {
    mobile: 'journey',
    desktop: 'journey',
  });
  assert.deepEqual(readExplorationViewPreferences(storage), {
    mobile: 'journey',
    desktop: 'journey',
  });
});

test('saving writes only the new key and leaves every existing key untouched', () => {
  const { storage, data, written } = memoryStorage({
    'rh.spoilerPolicy': '"cautious"',
    'rh.knowledge.v1': 'cached',
    'rh.unrelated': '1',
  });
  const before = new Map(data);
  saveExplorationViewPreference('desktop', 'journey', storage);
  assert.deepEqual(written, [EXPLORATION_VIEW_STORAGE_KEY]);
  for (const [key, value] of before) {
    assert.equal(data.get(key), value, `${key} unchanged`);
  }
  assert.equal(data.size, before.size + 1);
});

test('saving over corrupt data replaces it with a valid payload', () => {
  const { storage, data } = memoryStorage({ [EXPLORATION_VIEW_STORAGE_KEY]: 'garbage' });
  assert.deepEqual(saveExplorationViewPreference('mobile', 'graph', storage), { mobile: 'graph' });
  assert.deepEqual(JSON.parse(data.get(EXPLORATION_VIEW_STORAGE_KEY) ?? ''), {
    version: 1,
    mobile: 'graph',
  });
});

test('storage that is missing or throws never breaks the view choice', () => {
  // No storage at all (SSR / disabled): the choice is returned for this page view and nothing throws.
  assert.deepEqual(readExplorationViewPreferences(null), {});
  assert.deepEqual(saveExplorationViewPreference('mobile', 'graph', null), { mobile: 'graph' });

  const throwingRead: PreferenceStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {},
  };
  assert.deepEqual(readExplorationViewPreferences(throwingRead), {});

  const quotaExceeded: PreferenceStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  assert.deepEqual(saveExplorationViewPreference('desktop', 'journey', quotaExceeded), {
    desktop: 'journey',
  });
});

test('with the default storage argument, a server render has no preference and does not throw', () => {
  // `window` does not exist under `node --test`, which is exactly the SSR situation.
  assert.deepEqual(readExplorationViewPreferences(), {});
  assert.deepEqual(saveExplorationViewPreference('mobile', 'journey'), { mobile: 'journey' });
});

// ---------------------------------------------------------------------------------------------------------
// The Journey trail
// ---------------------------------------------------------------------------------------------------------

test('a trail starts at its root and grows as topics are visited', () => {
  let trail = createTrail('root');
  assert.deepEqual(trail, ['root']);
  assert.equal(canGoBack(trail), false);
  trail = visitTopic(trail, 'a');
  trail = visitTopic(trail, 'b');
  assert.deepEqual(trail, ['root', 'a', 'b']);
  assert.equal(currentTopic(trail), 'b');
  assert.equal(canGoBack(trail), true);
});

test('visiting does not mutate the input trail', () => {
  const trail = Object.freeze(['root', 'a']);
  const next = visitTopic(trail, 'b');
  assert.deepEqual(trail, ['root', 'a']);
  assert.notEqual(next, trail);
});

test('visiting ignores empty ids and the topic already on screen (a background click is not a step)', () => {
  assert.deepEqual(visitTopic(['root', 'a'], ''), ['root', 'a']);
  assert.deepEqual(visitTopic(['root', 'a'], 'a'), ['root', 'a']);
  assert.deepEqual(visitTopic([], 'root'), ['root']);
});

test('revisiting an earlier topic is a new step (the path records where the person actually went)', () => {
  assert.deepEqual(visitTopic(['root', 'a', 'b'], 'a'), ['root', 'a', 'b', 'a']);
});

test('Back removes the newest step and stops at the root', () => {
  assert.deepEqual(goBack(['root', 'a', 'b']), ['root', 'a']);
  assert.deepEqual(goBack(['root', 'a']), ['root']);
  assert.deepEqual(goBack(['root']), ['root']);
  assert.deepEqual(goBack([]), []);
  const frozen = Object.freeze(['root', 'a']);
  goBack(frozen);
  assert.deepEqual(frozen, ['root', 'a']);
});

test('choosing a breadcrumb keeps the path up to it and drops what came after', () => {
  const trail = ['root', 'a', 'b', 'c'];
  assert.deepEqual(jumpToIndex(trail, 0), ['root']);
  assert.deepEqual(jumpToIndex(trail, 1), ['root', 'a']);
  assert.deepEqual(jumpToIndex(trail, 3), trail);
  for (const bad of [-1, 4, 99, 1.5, Number.NaN]) {
    assert.deepEqual(jumpToIndex(trail, bad), trail, `ignores index ${bad}`);
  }
});

test('Return to root collapses the trail to the root alone', () => {
  assert.deepEqual(returnToRoot('root'), ['root']);
});

test('the trail is capped, always keeping the root and the newest steps', () => {
  let trail = createTrail('root');
  for (let i = 1; i <= MAX_TRAIL_LENGTH + 20; i += 1) trail = visitTopic(trail, `n${i}`);
  assert.equal(trail.length, MAX_TRAIL_LENGTH);
  assert.equal(trail[0], 'root');
  assert.equal(currentTopic(trail), `n${MAX_TRAIL_LENGTH + 20}`);
  // The newest stretch is contiguous.
  assert.equal(trail[1], `n${MAX_TRAIL_LENGTH + 20 - (MAX_TRAIL_LENGTH - 2)}`);
});

test('resolveTrail drops steps whose node is gone, collapses repeats and always leads with the root', () => {
  const existing = new Set(['root', 'a', 'c']);
  assert.deepEqual(resolveTrail(['root', 'a', 'gone', 'c'], existing, 'root'), ['root', 'a', 'c']);
  assert.deepEqual(resolveTrail(['a', 'a', 'c'], existing, 'root'), ['root', 'a', 'c']);
  assert.deepEqual(resolveTrail([], existing, 'root'), ['root']);
  assert.deepEqual(resolveTrail(['gone'], existing, 'root'), ['root']);
  // The root can be revisited later in the path; only a duplicate directly after the leading root is dropped.
  assert.deepEqual(resolveTrail(['root', 'a', 'root'], existing, 'root'), ['root', 'a', 'root']);
});

test('a Back / breadcrumb walk never touches which topics have been discovered', () => {
  // The trail holds ids only; the discovered node list is a separate input that no trail operation receives.
  const discovered = new Set(['root', 'a', 'b', 'c']);
  let trail = ['root', 'a', 'b', 'c'];
  trail = goBack(trail);
  trail = jumpToIndex(trail, 1);
  trail = returnToRoot('root');
  assert.deepEqual([...discovered], ['root', 'a', 'b', 'c']);
  // Walking forward again over the same, still-discovered topics reproduces the path.
  for (const id of ['a', 'b', 'c']) trail = visitTopic(trail, id);
  assert.deepEqual(resolveTrail(trail, discovered, 'root'), ['root', 'a', 'b', 'c']);
});

// ---------------------------------------------------------------------------------------------------------
// Structural guard (source level, not behavioural)
// ---------------------------------------------------------------------------------------------------------

test('structural guard: one workspace owns both views, and the parked graph is kept mounted but inert', () => {
  const source = readFileSync(new URL('../src/pages/ExplorePage.tsx', import.meta.url), 'utf8');
  // One canvas and one Journey view, both rendered by the same workspace component.
  assert.equal(source.match(/<KnowledgeGraphCanvas\b/g)?.length, 1, 'exactly one graph canvas');
  assert.equal(source.match(/<JourneyView\b/g)?.length, 1, 'exactly one Journey view');
  assert.equal(source.match(/function ExploreWorkspace\b/g)?.length, 1);
  // The canvas is created once (first time Graph is shown) and then only parked, never unmounted by a switch:
  // the wrapper is rendered by `graphMounted`, not by `view`.
  assert.match(source, /\{renderGraph && \(/, 'the canvas wrapper is gated on "has the graph been shown", not on the active view');
  assert.match(source, /inert=\{isJourney\}/, 'the parked graph is inert, so its nodes leave the tab order');
  assert.match(source, /aria-hidden=\{isJourney \? true : undefined\}/);
  // The Journey view is fed by the workspace's own state, with no second retrieval of its own.
  const journey = readFileSync(
    new URL('../src/components/journey/JourneyView.tsx', import.meta.url),
    'utf8'
  );
  assert.equal(/\bfetch\(|useState\(|lookupTopic|expandNode|enrichTopic/.test(journey), false,
    'JourneyView holds no knowledge state and makes no requests');
});
