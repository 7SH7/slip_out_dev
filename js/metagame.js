'use strict';

// SLIP OUT: long-term goals, cosmetic economy and commerce integration boundary.
(function exposeMetagameStore(global) {
  const STORAGE_KEY = 'slip-out-metagame-v1';
  const VERSION = 1;
  const CAPSULE_COST = 100;
  const PITY_LIMIT = 20;
  const RARITY_ODDS = Object.freeze({ common: 55, rare: 30, epic: 12, legendary: 3 });
  const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];
  const SKINS = Object.freeze([
    { id: 'glacier', name: '빙하 러너', color: '#58f7ff', trail: '#b9fbff', rarity: 'common', source: 'starter', price: 0 },
    { id: 'mint', name: '민트 드리프트', color: '#65e6b7', trail: '#bcffe8', rarity: 'common', source: 'capsule', price: null },
    { id: 'graphite', name: '그래파이트 슬립', color: '#8293a6', trail: '#cbd3dc', rarity: 'common', source: 'capsule', price: null },
    { id: 'rescue', name: '구조대 라임', color: '#b4ff62', trail: '#e4ffad', rarity: 'common', source: 'shop', price: 180 },
    { id: 'pulse', name: '펄스 핑크', color: '#ff5c8d', trail: '#ffb0c8', rarity: 'rare', source: 'shop', price: 320 },
    { id: 'storm', name: '스톰 코발트', color: '#4d8dff', trail: '#91b8ff', rarity: 'rare', source: 'capsule', price: null },
    { id: 'hazard', name: '해저드 옐로', color: '#ffd45d', trail: '#fff0aa', rarity: 'rare', source: 'shop', price: 360 },
    { id: 'void', name: '보이드 크롬', color: '#bc78ff', trail: '#e0bfff', rarity: 'epic', source: 'capsule', price: null },
    { id: 'aurora', name: '오로라 시프트', color: '#6dffcf', trail: '#ff8ce8', rarity: 'epic', source: 'capsule', price: null },
    { id: 'inferno', name: '인페르노 코어', color: '#ff623d', trail: '#ffd45d', rarity: 'epic', source: 'shop', price: 680 },
    { id: 'singularity', name: '싱귤래리티', color: '#f4f2ff', trail: '#8a5cff', rarity: 'legendary', source: 'capsule', price: null, aura: '#8a5cff' },
    { id: 'founder', name: '파운더 블랙', color: '#e7f3f4', trail: '#54f5ff', rarity: 'legendary', source: 'product', price: null, aura: '#10151d' }
  ]);
  const PRODUCTS = Object.freeze([
    { id: 'starter_pack', name: '스타터 팩', priceLabel: '₩3,900', description: '파운더 블랙 스킨 · 500 토큰', includes: ['founder', 'token:500'] },
    { id: 'season_zero', name: '시즌 ZERO 패스', priceLabel: '₩7,500', description: '전용 보상 트랙 · 추가 스킨 슬롯', includes: ['season-pass'] }
  ]);
  const ACHIEVEMENTS = Object.freeze([
    { id: 'first_escape', name: '첫 탈출', description: '코스를 처음 완주', reward: 80 },
    { id: 'core_sweep', name: '코어 스위퍼', description: '한 런에서 SLIP CORE 5개 수집', reward: 100 },
    { id: 'no_brake', name: '노 브레이크', description: '브레이크 없이 완주', reward: 120 },
    { id: 'rescue_chain', name: '구조 전문가', description: '누적 10회 구조', reward: 140 },
    { id: 'party_survivor', name: '파티 생존자', description: '함정 파티 4라운드 이상 완주', reward: 160 },
    { id: 'secret_master', name: '금고 해제자', description: '비밀 트랙 완주', reward: 220 },
    { id: 'playlist_runner', name: '끊김 없는 질주', description: '플레이리스트 3개 맵 연속 완주', reward: 180 },
    { id: 'wardrobe', name: '수집가', description: '스킨 5개 보유', reward: 150 }
  ]);

  const copy = value => JSON.parse(JSON.stringify(value));
  const clampValue = (value, min, max) => Math.max(min, Math.min(max, value));
  const blankState = () => ({
    version: VERSION,
    tokens: 150,
    ownedSkins: ['glacier'],
    selectedSkin: 'glacier',
    capsulePulls: 0,
    pullsSinceEpic: 0,
    achievements: {},
    stats: { clears: 0, rescues: 0, cores: 0, noBrakeClears: 0, secretClears: 0, playlistClears: 0 },
    splits: {},
    playlist: { codes: [], index: 0, completed: 0 },
    season: { id: 'zero', xp: 0, premium: false },
    claimedProducts: [],
    lastCapsule: null,
    highlights: []
  });
  function normalizeState(value) {
    const base = blankState();
    if (!value || typeof value !== 'object') return base;
    base.tokens = clampValue(Math.round(Number(value.tokens) || 0), 0, 99999999);
    base.ownedSkins = Array.isArray(value.ownedSkins)
      ? [...new Set(['glacier', ...value.ownedSkins.filter(id => SKINS.some(skin => skin.id === id))])]
      : ['glacier'];
    base.selectedSkin = base.ownedSkins.includes(value.selectedSkin) ? value.selectedSkin : 'glacier';
    base.capsulePulls = clampValue(Math.round(Number(value.capsulePulls) || 0), 0, 999999);
    base.pullsSinceEpic = clampValue(Math.round(Number(value.pullsSinceEpic) || 0), 0, PITY_LIMIT - 1);
    base.achievements = value.achievements && typeof value.achievements === 'object' && !Array.isArray(value.achievements) ? value.achievements : {};
    base.stats = { ...base.stats, ...(value.stats || {}) };
    base.splits = value.splits && typeof value.splits === 'object' && !Array.isArray(value.splits) ? value.splits : {};
    base.playlist = { ...base.playlist, ...(value.playlist || {}) };
    base.playlist.codes = Array.isArray(base.playlist.codes) ? base.playlist.codes.map(String).slice(0, 20) : [];
    base.season = { ...base.season, ...(value.season || {}) };
    base.claimedProducts = Array.isArray(value.claimedProducts) ? [...new Set(value.claimedProducts.filter(id => PRODUCTS.some(product => product.id === id)))] : [];
    base.lastCapsule = value.lastCapsule || null;
    base.highlights = Array.isArray(value.highlights) ? value.highlights.slice(-10) : [];
    return base;
  }
  function readState() {
    try { return normalizeState(JSON.parse(global.localStorage?.getItem(STORAGE_KEY) || 'null')); }
    catch { return blankState(); }
  }
  let state = readState();
  function persist() { try { global.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {} }

  function selectedSkin() { return copy(SKINS.find(skin => skin.id === state.selectedSkin) || SKINS[0]); }
  function profile() {
    return {
      tokens: state.tokens,
      ownedSkins: [...state.ownedSkins],
      selectedSkin: selectedSkin(),
      capsulePulls: state.capsulePulls,
      pityRemaining: PITY_LIMIT - state.pullsSinceEpic,
      achievements: ACHIEVEMENTS.map(item => ({ ...item, unlocked: !!state.achievements[item.id], unlockedAt: state.achievements[item.id] || null })),
      season: { ...state.season, level: 1 + Math.floor(Number(state.season.xp || 0) / 250), progress: Number(state.season.xp || 0) % 250 },
      stats: { ...state.stats },
      playlist: copy(state.playlist),
      lastCapsule: copy(state.lastCapsule),
      claimedProducts: [...state.claimedProducts]
    };
  }
  function grantAchievement(id) {
    const achievement = ACHIEVEMENTS.find(item => item.id === id);
    if (!achievement || state.achievements[id]) return null;
    state.achievements[id] = new Date().toISOString();
    state.tokens += achievement.reward;
    persist();
    return { ...achievement };
  }
  function checkWardrobe(unlocked = []) {
    if (state.ownedSkins.length >= 5) {
      const item = grantAchievement('wardrobe');
      if (item) unlocked.push(item);
    }
    return unlocked;
  }
  function rewardRun(result = {}, context = {}) {
    const full = result.full === true;
    const cores = Math.max(0, Number(result.collectedCores) || 0);
    const rescues = Math.max(0, Number(result.rescues) || 0);
    const noBrake = full && Number(context.brakesUsed || 0) === 0;
    const baseReward = 8 + (full ? 24 : 0) + cores * 3 + rescues * 5 + (context.secretTrack && full ? 20 : 0);
    state.tokens += baseReward;
    state.season.xp = Math.max(0, Number(state.season.xp) || 0) + Math.max(12, Math.round(baseReward * 1.8));
    state.stats.clears += full ? 1 : 0;
    state.stats.rescues += rescues;
    state.stats.cores += cores;
    state.stats.noBrakeClears += noBrake ? 1 : 0;
    state.stats.secretClears += context.secretTrack && full ? 1 : 0;
    const unlocked = [];
    const unlock = id => { const item = grantAchievement(id); if (item) unlocked.push(item); };
    if (full) unlock('first_escape');
    if (cores >= 5) unlock('core_sweep');
    if (noBrake) unlock('no_brake');
    if (state.stats.rescues >= 10) unlock('rescue_chain');
    if (full && context.mode === 'party' && Number(context.partyRound) >= 3) unlock('party_survivor');
    if (full && context.secretTrack) unlock('secret_master');
    const achievementReward = unlocked.reduce((sum, item) => sum + item.reward, 0);
    persist();
    return { tokensEarned: baseReward + achievementReward, baseReward, achievementReward, totalTokens: state.tokens, seasonXp: state.season.xp, achievements: unlocked };
  }
  function buySkin(id) {
    const skin = SKINS.find(item => item.id === id && item.source === 'shop');
    if (!skin) return { ok: false, error: '직접 구매할 수 없는 스킨입니다.' };
    if (state.ownedSkins.includes(id)) return { ok: false, error: '이미 보유한 스킨입니다.' };
    if (state.tokens < skin.price) return { ok: false, error: 'SLIP TOKEN이 부족합니다.' };
    state.tokens -= skin.price; state.ownedSkins.push(id); state.selectedSkin = id;
    const unlocked = checkWardrobe([]); persist();
    return { ok: true, skin: copy(skin), tokens: state.tokens, achievements: unlocked };
  }
  function selectSkin(id) {
    if (!state.ownedSkins.includes(id)) return false;
    state.selectedSkin = id; persist(); return true;
  }
  function capsuleTier(randomValue, forcedEpic) {
    const roll = clampValue(Number(randomValue) || 0, 0, .999999) * 100;
    if (forcedEpic) return roll < 80 ? 'epic' : 'legendary';
    if (roll < RARITY_ODDS.legendary) return 'legendary';
    if (roll < RARITY_ODDS.legendary + RARITY_ODDS.epic) return 'epic';
    if (roll < RARITY_ODDS.legendary + RARITY_ODDS.epic + RARITY_ODDS.rare) return 'rare';
    return 'common';
  }
  function openCapsule(random = Math.random) {
    if (state.tokens < CAPSULE_COST) return { ok: false, error: '캡슐에 필요한 SLIP TOKEN이 부족합니다.' };
    state.tokens -= CAPSULE_COST;
    const forcedEpic = state.pullsSinceEpic >= PITY_LIMIT - 1;
    let tier = capsuleTier(random(), forcedEpic);
    let pool = SKINS.filter(item => item.source === 'capsule' && item.rarity === tier && !state.ownedSkins.includes(item.id));
    if (!pool.length) {
      const start = RARITY_ORDER.indexOf(tier);
      for (let index = start + 1; index < RARITY_ORDER.length && !pool.length; index++) {
        tier = RARITY_ORDER[index];
        pool = SKINS.filter(item => item.source === 'capsule' && item.rarity === tier && !state.ownedSkins.includes(item.id));
      }
    }
    let result;
    if (pool.length) {
      const skin = pool[Math.floor(clampValue(random(), 0, .999999) * pool.length)];
      state.ownedSkins.push(skin.id); state.selectedSkin = skin.id;
      result = { type: 'skin', skin: copy(skin), duplicate: false };
    } else {
      const refund = tier === 'legendary' ? 120 : tier === 'epic' ? 90 : 60;
      state.tokens += refund;
      result = { type: 'refund', rarity: tier, tokens: refund, duplicate: true };
    }
    state.capsulePulls += 1;
    state.pullsSinceEpic = ['epic', 'legendary'].includes(tier) ? 0 : state.pullsSinceEpic + 1;
    state.lastCapsule = { ...result, rarity: tier, at: new Date().toISOString(), forcedEpic };
    const unlocked = checkWardrobe([]); persist();
    return { ok: true, ...copy(state.lastCapsule), totalTokens: state.tokens, pityRemaining: PITY_LIMIT - state.pullsSinceEpic, achievements: unlocked };
  }
  function splitKey(options = {}) { return options.customCode ? `custom:${String(options.customCode).slice(0, 16)}` : `course:${Number(options.mapIndex) || 0}:${options.mode || 'normal'}`; }
  function recordSplit(options, checkpointIndex, time) {
    const key = splitKey(options), index = String(Math.max(0, Math.round(Number(checkpointIndex) || 0)));
    const value = Math.max(0, Number(time) || 0);
    state.splits[key] ||= {};
    const previous = Number(state.splits[key][index]) || null;
    const delta = previous == null ? null : value - previous;
    if (previous == null || value < previous) state.splits[key][index] = value;
    persist();
    return { time: value, previous, delta, best: Number(state.splits[key][index]) };
  }
  function startPlaylist(codes) {
    state.playlist = { codes: [...new Set((codes || []).map(String))].slice(0, 20), index: 0, completed: 0 };
    persist(); return copy(state.playlist);
  }
  function playlistCurrent() { return state.playlist.codes[state.playlist.index] || null; }
  function playlistAdvance(full) {
    if (!state.playlist.codes.length) return { active: false, next: null };
    if (full) state.playlist.completed += 1;
    state.playlist.index += 1;
    const next = playlistCurrent();
    const finished = !next;
    const unlocked = [];
    if (finished && state.playlist.completed >= 3) {
      state.stats.playlistClears += 1;
      const item = grantAchievement('playlist_runner'); if (item) unlocked.push(item);
    }
    if (finished) state.playlist = { codes: [], index: 0, completed: 0 };
    persist(); return { active: !finished, finished, next, unlocked };
  }
  function createHighlight(meta = {}, frames = []) {
    const payload = { v: 1, map: String(meta.map || '').slice(0, 24), time: Number(meta.time) || 0, frames: (frames || []).slice(-100) };
    const json = JSON.stringify(payload);
    let code;
    if (global.btoa) {
      const bytes = new TextEncoder().encode(json);
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      code = global.btoa(binary);
    } else code = Buffer.from(json, 'utf8').toString('base64');
    state.highlights.push({ code, map: payload.map, time: payload.time, at: new Date().toISOString() });
    state.highlights = state.highlights.slice(-10); persist(); return code;
  }
  function claimPreviewProduct(productId) {
    const product = PRODUCTS.find(item => item.id === productId);
    if (!product) return { ok: false, error: '상품을 찾을 수 없습니다.' };
    if (state.claimedProducts.includes(productId)) return { ok: false, error: '이미 무료 체험 보상을 받았습니다.' };
    state.claimedProducts.push(productId);
    if (productId === 'starter_pack') {
      state.tokens += 500;
      if (!state.ownedSkins.includes('founder')) state.ownedSkins.push('founder');
      state.selectedSkin = 'founder';
    }
    if (productId === 'season_zero') state.season.premium = true;
    const unlocked = checkWardrobe([]); persist();
    return { ok: true, product: copy(product), profile: profile(), achievements: unlocked, preview: true };
  }
  function resetForTests() { state = blankState(); persist(); }

  const CommerceBridge = Object.freeze({
    products: () => PRODUCTS.map(copy),
    configured: () => typeof global.SlipPurchaseProvider?.purchase === 'function',
    adsConfigured: () => typeof global.SlipAdProvider?.showRewarded === 'function',
    async purchase(productId) {
      const product = PRODUCTS.find(item => item.id === productId);
      if (!product) return { ok: false, error: '상품을 찾을 수 없습니다.' };
      if (!this.configured()) {
        global.dispatchEvent?.(new CustomEvent('slip:purchase-request', { detail: { productId } }));
        return { ok: false, pending: true, error: '결제 제공자가 아직 연결되지 않았습니다.' };
      }
      return global.SlipPurchaseProvider.purchase(productId);
    },
    async showRewardedAd() {
      if (!this.adsConfigured()) return { ok: false, pending: true, error: '보상형 광고 제공자가 아직 연결되지 않았습니다.' };
      const result = await global.SlipAdProvider.showRewarded('shop-token');
      if (result?.completed === true) { state.tokens += 40; persist(); return { ok: true, tokens: 40, totalTokens: state.tokens }; }
      return { ok: false, error: '광고 시청이 완료되지 않았습니다.' };
    }
  });

  global.MetagameStore = Object.freeze({
    VERSION, SKINS, PRODUCTS, ACHIEVEMENTS, CAPSULE_COST, PITY_LIMIT, RARITY_ODDS,
    profile, selectedSkin, selectSkin, buySkin, openCapsule, rewardRun, grantAchievement,
    recordSplit, startPlaylist, playlistCurrent, playlistAdvance, createHighlight, claimPreviewProduct, resetForTests
  });
  global.CommerceBridge = CommerceBridge;
})(typeof window !== 'undefined' ? window : globalThis);
