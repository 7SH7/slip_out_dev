const memory = new Map();
globalThis.localStorage = {
  getItem(key) { return memory.has(key) ? memory.get(key) : null; },
  setItem(key, value) { memory.set(key, String(value)); },
  removeItem(key) { memory.delete(key); }
};

await import('../js/engagement.js');
const store = globalThis.EngagementStore;
if (!store) throw new Error('EngagementStore was not exposed.');
store.resetForTests();

const dailyA = store.dailyChallenge(new Date(2026, 7, 13));
const dailyB = store.dailyChallenge(new Date(2026, 7, 13));
if (JSON.stringify(dailyA) !== JSON.stringify(dailyB)) throw new Error('Daily challenge is not deterministic.');
if (dailyA.mapIndex < 0 || dailyA.mapIndex > 4 || dailyA.modifier === 'none') throw new Error('Daily challenge selection is invalid.');

store.beginRun({ mapIndex: 2, mode: 'normal', customCode: 'ABC234', modifier: 'overdrive' });
for (let index = 0; index < 50; index++) store.sample(index * .1, { x: 400 + index * 25, y: 800, z: index % 3 });
store.recordDeath({ x: 1200, y: 800 });
store.recordEvent('rescue');
store.recordEvent('collectible', 3);
const first = store.finishRun({ full: true, time: 55.2, score: 120000 });
if (!first.newGhost || first.xpEarned <= 0 || first.collectibles !== 3 || !store.hasReplay()) throw new Error('Run progression did not persist expected rewards and replay.');

store.beginRun({ mapIndex: 2, mode: 'normal', customCode: 'ABC234', modifier: 'none' });
const ghost = store.ghostFrame(2.5);
if (!ghost || ghost.x <= 400) throw new Error('Best ghost could not be replayed.');
store.finishRun({ full: false, time: 90, score: 1000 });

const analytics = store.analytics('ABC234');
if (analytics.plays !== 2 || analytics.clears !== 1 || analytics.clearRate !== 50 || analytics.deaths.length !== 1) throw new Error(`Creator analytics are incorrect: ${JSON.stringify(analytics)}`);
if (!store.toggleFavorite('ABC234') || !store.isFavorite('ABC234') || store.toggleFavorite('ABC234')) throw new Error('Favorite toggle failed.');
store.setSetting('reducedMotion', true);
if (!store.settings().reducedMotion) throw new Error('Accessibility setting was not stored.');

console.log(JSON.stringify({ ok: true, daily: dailyA, ghost: true, replay: true, xp: first.xpEarned, analytics, favorites: true, accessibility: true }));
