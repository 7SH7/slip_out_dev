'use strict';

// SLIP OUT: replay, challenge, progression, favorites and creator analytics.
(function exposeEngagementStore(global) {
  const STORAGE_KEY = 'slip-out-engagement-v1';
  const VERSION = 1;
  const MAX_GHOST_FRAMES = 1800;
  const MAX_DEATH_POINTS = 120;
  const MODIFIERS = Object.freeze({
    none: { id: 'none', name: '기본 규칙', description: '추가 변칙 없이 정규 규칙으로 진행합니다.' },
    low_gravity: { id: 'low_gravity', name: '저중력 활주', description: '더 높고 오래 점프할 수 있습니다.' },
    overdrive: { id: 'overdrive', name: '오버드라이브', description: '가속과 최고 속도가 크게 상승합니다.' },
    one_brake: { id: 'one_brake', name: '브레이크 절약', description: '브레이크 최대 충전이 1회로 제한됩니다.' },
    fragile: { id: 'fragile', name: '취약 코어', description: '최대 체력이 3칸으로 줄어듭니다.' },
    blackout: { id: 'blackout', name: '블랙아웃', description: '시야가 좁아지고 장애물 대비가 강해집니다.' },
    pulse_rush: { id: 'pulse_rush', name: '펄스 러시', description: '장애물 주기가 빨라지는 대신 획득 경험치가 늘어납니다.' }
  });
  const MODIFIER_IDS = Object.keys(MODIFIERS).filter(id => id !== 'none');
  const COSMETICS = Object.freeze([
    { id: 'cyan', name: '빙하 시안', color: '#58f7ff', xp: 0 },
    { id: 'lime', name: '구조 라임', color: '#b4ff62', xp: 250 },
    { id: 'pink', name: '펄스 핑크', color: '#ff5c8d', xp: 600 },
    { id: 'violet', name: '블랙아웃 바이올렛', color: '#bc78ff', xp: 950 },
    { id: 'gold', name: '기록 골드', color: '#ffd45d', xp: 1400 }
  ]);

  const copy = value => JSON.parse(JSON.stringify(value));
  const clampValue = (value, min, max) => Math.max(min, Math.min(max, value));
  const hashText = text => {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) { hash ^= text.charCodeAt(index); hash = Math.imul(hash, 16777619); }
    return hash >>> 0;
  };
  const localDateKey = (date = new Date()) => {
    const year = date.getFullYear(), month = String(date.getMonth() + 1).padStart(2, '0'), day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  const weekKey = (date = new Date()) => {
    const value = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = (value.getDay() + 6) % 7;
    value.setDate(value.getDate() - day);
    return localDateKey(value);
  };
  const blankState = () => ({
    version: VERSION, xp: 0, selectedCosmetic: 'cyan', favorites: [], ghosts: {}, analytics: {},
    daily: {}, weekly: { key: weekKey(), runs: 0, clears: 0, rescues: 0, collectibles: 0, noBrakeClears: 0 },
    settings: { reducedMotion: false, reducedEffects: false, highContrast: false },
    totalRuns: 0, totalClears: 0
  });

  function normalizeState(value) {
    const base = blankState();
    if (!value || typeof value !== 'object') return base;
    base.xp = clampValue(Math.round(Number(value.xp) || 0), 0, 9999999);
    base.selectedCosmetic = COSMETICS.some(item => item.id === value.selectedCosmetic && item.xp <= base.xp) ? value.selectedCosmetic : 'cyan';
    base.favorites = Array.isArray(value.favorites) ? [...new Set(value.favorites.map(String))].slice(-200) : [];
    base.ghosts = value.ghosts && typeof value.ghosts === 'object' && !Array.isArray(value.ghosts) ? value.ghosts : {};
    base.analytics = value.analytics && typeof value.analytics === 'object' && !Array.isArray(value.analytics) ? value.analytics : {};
    base.daily = value.daily && typeof value.daily === 'object' && !Array.isArray(value.daily) ? value.daily : {};
    base.weekly = value.weekly?.key === weekKey() ? { ...base.weekly, ...value.weekly } : base.weekly;
    base.settings = { ...base.settings, ...(value.settings || {}) };
    base.totalRuns = clampValue(Math.round(Number(value.totalRuns) || 0), 0, 9999999);
    base.totalClears = clampValue(Math.round(Number(value.totalClears) || 0), 0, 9999999);
    return base;
  }

  function readState() {
    try { return normalizeState(JSON.parse(global.localStorage?.getItem(STORAGE_KEY) || 'null')); }
    catch { return blankState(); }
  }
  let state = readState();
  let activeRun = null;
  let replay = null;
  function persist() {
    try { global.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode can reject storage */ }
  }

  function dailyChallenge(date = new Date()) {
    const key = localDateKey(date), seed = hashText(`SLIP-OUT:${key}`);
    const mapIndex = seed % 5;
    const modifier = MODIFIER_IDS[(seed >>> 4) % MODIFIER_IDS.length];
    const gold = 72 + mapIndex * 16;
    return {
      key, mapIndex, modifier, modifierName: MODIFIERS[modifier].name,
      medalTimes: { gold, silver: Math.round(gold * 1.28), bronze: Math.round(gold * 1.62) },
      result: state.daily[key] || null
    };
  }

  function medalFor(time, medalTimes) {
    if (!Number.isFinite(time) || time <= 0) return null;
    if (time <= medalTimes.gold) return 'GOLD';
    if (time <= medalTimes.silver) return 'SILVER';
    if (time <= medalTimes.bronze) return 'BRONZE';
    return 'FINISH';
  }

  function unlockedCosmetics() { return COSMETICS.filter(item => item.xp <= state.xp).map(copy); }
  function selectedCosmetic() { return copy(COSMETICS.find(item => item.id === state.selectedCosmetic) || COSMETICS[0]); }
  function selectCosmetic(id) {
    const item = COSMETICS.find(candidate => candidate.id === id && candidate.xp <= state.xp);
    if (!item) return false;
    state.selectedCosmetic = item.id; persist(); return true;
  }

  function settings() { return { ...state.settings }; }
  function setSetting(name, value) {
    if (!(name in state.settings)) return settings();
    state.settings[name] = value === true; persist(); applySettings(); return settings();
  }
  function applySettings() {
    if (!global.document) return;
    document.body.classList.toggle('reduce-motion', !!state.settings.reducedMotion);
    document.body.classList.toggle('reduce-effects', !!state.settings.reducedEffects);
    document.body.classList.toggle('high-contrast', !!state.settings.highContrast);
  }

  function mapKey(options) {
    if (options.customCode) return `custom:${String(options.customCode).slice(0, 16)}`;
    return `course:${clampValue(Number(options.mapIndex) || 0, 0, 6)}:${options.mode || 'normal'}`;
  }

  function beginRun(options = {}) {
    const daily = options.daily === true ? dailyChallenge() : null;
    const modifier = daily?.modifier || (MODIFIERS[options.modifier] ? options.modifier : 'none');
    const key = mapKey(options);
    const customCode = options.customCode ? String(options.customCode).slice(0, 16) : '';
    if (customCode) {
      const analytics = state.analytics[customCode] || { plays: 0, clears: 0, retries: 0, deaths: [], totalTime: 0 };
      analytics.plays += 1;
      if (analytics.lastPlayedAt) analytics.retries += 1;
      analytics.lastPlayedAt = new Date().toISOString();
      state.analytics[customCode] = analytics;
    }
    activeRun = {
      key, mapIndex: Number(options.mapIndex) || 0, mode: options.mode || 'normal', customCode,
      daily, modifier, frames: [], tail: [], sampleAt: 0, deaths: [], rescues: 0, checkpoints: 0,
      collectibles: 0, brakesUsed: 0, startedAt: Date.now(), ghost: state.ghosts[key] || null
    };
    persist();
    return runContext();
  }

  function runContext() {
    if (!activeRun) return { modifier: MODIFIERS.none, modifierId: 'none', daily: null, ghost: null };
    return { modifier: MODIFIERS[activeRun.modifier], modifierId: activeRun.modifier, daily: copy(activeRun.daily), ghost: copy(activeRun.ghost) };
  }

  function sample(time, player) {
    if (!activeRun || !player || !Number.isFinite(player.x) || time + .0001 < activeRun.sampleAt) return;
    activeRun.sampleAt = time + .1;
    const frame = [Math.round(time * 10) / 10, Math.round(player.x), Math.round(player.y), Math.round(player.z || 0)];
    activeRun.frames.push(frame);
    activeRun.tail.push(frame);
    if (activeRun.frames.length > MAX_GHOST_FRAMES) activeRun.frames.shift();
    while (activeRun.tail.length && activeRun.tail[0][0] < time - 8) activeRun.tail.shift();
  }

  function recordDeath(point) {
    if (!activeRun || !point) return;
    const death = { x: Math.round(Number(point.x) || 0), y: Math.round(Number(point.y) || 0) };
    activeRun.deaths.push(death);
    if (activeRun.customCode) {
      const analytics = state.analytics[activeRun.customCode];
      analytics.deaths ||= [];
      analytics.deaths.push(death);
      analytics.deaths = analytics.deaths.slice(-MAX_DEATH_POINTS);
      persist();
    }
  }
  function recordEvent(type, amount = 1) {
    if (!activeRun) return;
    if (type === 'rescue') activeRun.rescues += amount;
    else if (type === 'checkpoint') activeRun.checkpoints += amount;
    else if (type === 'collectible') activeRun.collectibles += amount;
    else if (type === 'brake') activeRun.brakesUsed += amount;
  }

  function finishRun(result = {}) {
    if (!activeRun) return null;
    const full = result.full === true;
    state.totalRuns += 1;
    if (full) state.totalClears += 1;
    let xpEarned = 20 + (full ? 45 : 0) + activeRun.collectibles * 8 + activeRun.rescues * 12;
    if (activeRun.modifier === 'pulse_rush') xpEarned = Math.round(xpEarned * 1.35);
    state.xp += xpEarned;
    const weekly = state.weekly.key === weekKey() ? state.weekly : { key: weekKey(), runs: 0, clears: 0, rescues: 0, collectibles: 0, noBrakeClears: 0 };
    weekly.runs += 1; weekly.clears += full ? 1 : 0; weekly.rescues += activeRun.rescues; weekly.collectibles += activeRun.collectibles;
    if (full && activeRun.brakesUsed === 0) weekly.noBrakeClears += 1;
    state.weekly = weekly;
    if (activeRun.customCode) {
      const analytics = state.analytics[activeRun.customCode];
      if (full) analytics.clears += 1;
      analytics.totalTime = Number(analytics.totalTime || 0) + (Number(result.time) || 0);
      analytics.lastResultAt = new Date().toISOString();
    }
    const previousGhost = state.ghosts[activeRun.key];
    const newGhost = full && Number(result.time) > 0 && (!previousGhost || result.time < previousGhost.time);
    if (newGhost && activeRun.frames.length) {
      state.ghosts[activeRun.key] = { time: Number(result.time), frames: activeRun.frames.slice(-MAX_GHOST_FRAMES), savedAt: new Date().toISOString() };
    }
    let medal = null;
    if (activeRun.daily) {
      medal = full ? medalFor(Number(result.time), activeRun.daily.medalTimes) : null;
      const previous = state.daily[activeRun.daily.key];
      if (!previous || (full && (!previous.bestTime || result.time < previous.bestTime))) {
        state.daily[activeRun.daily.key] = { bestTime: full ? Number(result.time) : previous?.bestTime || null, medal: medal || previous?.medal || null, plays: (previous?.plays || 0) + 1, score: Number(result.score) || 0 };
      } else previous.plays = (previous.plays || 0) + 1;
    }
    const summary = {
      xpEarned, totalXp: state.xp, medal, newGhost, modifier: MODIFIERS[activeRun.modifier], daily: copy(activeRun.daily),
      collectibles: activeRun.collectibles, weekly: copy(state.weekly), replayFrames: activeRun.tail.slice(),
      customCode: activeRun.customCode, deaths: activeRun.deaths.slice(), brakesUsed: activeRun.brakesUsed
    };
    replay = { frames: activeRun.tail.slice(), time: 0, duration: activeRun.tail.length ? activeRun.tail.at(-1)[0] - activeRun.tail[0][0] : 0, active: false };
    activeRun = null; persist();
    return summary;
  }

  function interpolateFrames(frames, time) {
    if (!Array.isArray(frames) || !frames.length) return null;
    if (time <= frames[0][0]) return { x: frames[0][1], y: frames[0][2], z: frames[0][3] };
    let index = 1;
    while (index < frames.length && frames[index][0] < time) index++;
    const after = frames[Math.min(index, frames.length - 1)], before = frames[Math.max(0, index - 1)];
    const span = Math.max(.001, after[0] - before[0]), ratio = clampValue((time - before[0]) / span, 0, 1);
    return { x: before[1] + (after[1] - before[1]) * ratio, y: before[2] + (after[2] - before[2]) * ratio, z: before[3] + (after[3] - before[3]) * ratio };
  }
  function ghostFrame(time) { return activeRun?.ghost ? interpolateFrames(activeRun.ghost.frames, time) : null; }
  function hasReplay() { return !!replay?.frames?.length; }
  function startReplay() { if (!hasReplay()) return false; replay.active = true; replay.time = 0; return true; }
  function tickReplay(dt) {
    if (!replay?.active) return { active: false, finished: true, frame: null };
    replay.time += Math.max(0, Number(dt) || 0);
    const start = replay.frames[0][0], frame = interpolateFrames(replay.frames, start + replay.time);
    if (replay.time >= replay.duration) replay.active = false;
    return { active: replay.active, finished: !replay.active, frame };
  }
  function replayFrame() {
    if (!replay?.frames?.length) return null;
    return interpolateFrames(replay.frames, replay.frames[0][0] + replay.time);
  }
  function replayData() { return replay ? copy(replay.frames || []) : []; }

  function isFavorite(code) { return state.favorites.includes(String(code)); }
  function toggleFavorite(code) {
    const value = String(code);
    state.favorites = isFavorite(value) ? state.favorites.filter(item => item !== value) : [...state.favorites, value].slice(-200);
    persist(); return isFavorite(value);
  }
  function analytics(code) {
    const data = state.analytics[String(code)] || { plays: 0, clears: 0, retries: 0, deaths: [], totalTime: 0 };
    return { ...copy(data), clearRate: data.plays ? Math.round((data.clears / data.plays) * 100) : 0, averageTime: data.clears ? data.totalTime / data.clears : 0 };
  }
  function weeklyMissions() {
    const value = state.weekly.key === weekKey() ? state.weekly : blankState().weekly;
    return [
      { id: 'runs', label: '런 5회 플레이', value: value.runs, target: 5 },
      { id: 'rescues', label: '동료 3회 구조', value: value.rescues, target: 3 },
      { id: 'collectibles', label: '슬립 코어 8개 수집', value: value.collectibles, target: 8 },
      { id: 'noBrakeClears', label: '브레이크 없이 1회 완주', value: value.noBrakeClears, target: 1 }
    ].map(item => ({ ...item, complete: item.value >= item.target }));
  }
  function profile() { return { xp: state.xp, totalRuns: state.totalRuns, totalClears: state.totalClears, selectedCosmetic: selectedCosmetic(), cosmetics: unlockedCosmetics(), weekly: weeklyMissions() }; }
  function modifier(id) { return MODIFIERS[id] || MODIFIERS.none; }
  function randomModifier(seed = Date.now()) { return MODIFIER_IDS[hashText(String(seed)) % MODIFIER_IDS.length]; }
  function resetForTests() { state = blankState(); activeRun = null; replay = null; persist(); applySettings(); }

  applySettings();
  global.EngagementStore = Object.freeze({
    VERSION, MODIFIERS, COSMETICS, dailyChallenge, medalFor, beginRun, runContext, sample, recordDeath, recordEvent, finishRun,
    ghostFrame, hasReplay, startReplay, tickReplay, replayFrame, replayData,
    isFavorite, toggleFavorite, analytics, weeklyMissions, profile, selectedCosmetic, selectCosmetic,
    settings, setSetting, applySettings, modifier, randomModifier, resetForTests
  });
})(typeof window !== 'undefined' ? window : globalThis);
