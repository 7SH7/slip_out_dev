const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key)
};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class CustomEvent { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } };

await import('../js/metagame.js');

const assert = (condition, message) => { if (!condition) throw new Error(message); };

MetagameStore.resetForTests();
let profile = MetagameStore.profile();
assert(profile.tokens === 150 && profile.ownedSkins.length === 1, 'Fresh metagame state is invalid.');
assert(!CommerceBridge.configured() && !CommerceBridge.adsConfigured(), 'Commerce adapters must be disabled by default.');

const runReward = MetagameStore.rewardRun(
  { full: true, collectedCores: 5, rescues: 2 },
  { brakesUsed: 0, secretTrack: true, mode: 'normal' }
);
profile = MetagameStore.profile();
assert(runReward.tokensEarned > 0 && profile.tokens > 150, 'A completed run did not award free play currency.');
assert(['first_escape', 'core_sweep', 'no_brake', 'secret_master'].every(id => profile.achievements.find(item => item.id === id)?.unlocked), 'Run achievements were not unlocked.');

const direct = MetagameStore.buySkin('rescue');
assert(direct.ok && MetagameStore.profile().selectedSkin.id === 'rescue', 'Direct token skin exchange failed.');

const rolls = [.99, 0];
const capsule = MetagameStore.openCapsule(() => rolls.shift() ?? 0);
assert(capsule.ok && capsule.type === 'skin' && capsule.rarity === 'common', 'Transparent free-currency capsule failed.');
assert(MetagameStore.profile().ownedSkins.includes(capsule.skin.id), 'Capsule skin was not added to the collection.');

const firstSplit = MetagameStore.recordSplit({ mapIndex: 0, mode: 'normal' }, 1, 12);
const slowerSplit = MetagameStore.recordSplit({ mapIndex: 0, mode: 'normal' }, 1, 14);
const fasterSplit = MetagameStore.recordSplit({ mapIndex: 0, mode: 'normal' }, 1, 11);
assert(firstSplit.delta === null && slowerSplit.delta === 2 && fasterSplit.delta === -1 && fasterSplit.best === 11, 'Checkpoint split delta or best split is incorrect.');

MetagameStore.startPlaylist(['A1', 'B2', 'C3']);
assert(MetagameStore.playlistCurrent() === 'A1', 'Playlist did not start at the first map.');
assert(MetagameStore.playlistAdvance(true).next === 'B2', 'Playlist did not advance to the second map.');
MetagameStore.playlistAdvance(true);
const playlistEnd = MetagameStore.playlistAdvance(true);
assert(playlistEnd.finished && playlistEnd.unlocked.some(item => item.id === 'playlist_runner'), 'Three-map playlist completion was not rewarded.');

const starter = MetagameStore.claimPreviewProduct('starter_pack');
assert(starter.ok && starter.preview && MetagameStore.profile().ownedSkins.includes('founder'), 'Current free product preview was not granted.');
assert(!MetagameStore.claimPreviewProduct('starter_pack').ok, 'Free product preview was claimable twice.');

const highlight = MetagameStore.createHighlight({ map: '비밀 금고', time: 42.5 }, [{ t: 1, x: 20, y: 30 }]);
const decoded = JSON.parse(Buffer.from(highlight, 'base64').toString('utf8'));
assert(decoded.map === '비밀 금고' && decoded.frames.length === 1, 'Unicode finish highlight code is invalid.');

console.log(JSON.stringify({
  ok: true,
  tokens: MetagameStore.profile().tokens,
  ownedSkins: MetagameStore.profile().ownedSkins.length,
  capsule: capsule.rarity,
  splitDelta: fasterSplit.delta,
  freePreview: starter.product.id,
  commerceEnabled: CommerceBridge.configured()
}));
