'use strict';

// SLIP OUT: engine layer
function isHole(x, y) {
    for (const h of holes) {
      if (h.kind === 'circle' && dist(x, y, h.x, h.y) < h.r) return true;
      if (h.kind === 'rect' && pointInRect(x, y, h)) return true;
    }
    for (const tile of collapseTiles) {
      if (tile.state === 'gone' && pointInRect(x, y, tile)) return true;
    }
    return false;
  }

  function surfaceAt(x, y) {
    if (isHole(x, y)) return null;
    let surface = null;
    for (const floor of floors) if (pointInRect(x, y, floor)) surface = floor;
    if (!surface) return null;
    for (const pad of boostPads) if (pointInRect(x, y, pad)) return { ...surface, type: 'boost', pad };
    for (const pad of slowPads) if (pointInRect(x, y, pad)) return { ...surface, type: 'slow' };
    return surface;
  }

  let state = 'menu';
  let selectedPlayers = 1;
  let selectedMode = 'normal';
  let selectedMap = 0;
  let players = [];
  let particles = [];
  let projectiles = [];
  let enemies = [];
  let worldTime = 0;
  let runTime = 0;
  let deaths = 0;
  let rescues = 0;
  let reviveChoiceSequence = 0;
  let checkpointIndex = 0;
  let startCountdown = 0;
  let wipeTimer = 0;
  let exitActive = false;
  let exitTimer = 2;
  let escapeOrder = [];
  let toastTimer = 0;
  let hudTimer = 0;
  let shake = 0;
  let lastTimestamp = performance.now();
  let resultData = null;
  let activeRunId = '';
  let activeRunContext = null;
  let lastRunOptions = {};
  let randomMutatorEnabled = false;
  let partyTrapRound = 0;
  let runStartCheckpointIndex = 0;
  let runCollectibles = [];
  let collectedCores = 0;
  let teamCombo = 1;
  let teamComboTimer = 0;
  let comboScore = 0;
  let teamPings = [];
  let lastEngagementResult = null;
  let lastMetagameResult = null;
  let lastHighlightCode = '';
  let activeRunMapCode = '';
  let splitDeltaUntil = 0;
  const TUTORIAL_KEY = 'slip-out-tutorial-complete-v1';
  const EXTREME_RULES_KEY = 'slip-out-extreme-rules-seen-v1';
  const BRAKE_RECHARGE_SECONDS = 10;
  let tutorialSession = { active: false, finishing: false, saved: null, progress: { move: false, jump: false, boost: false, brake: false } };
  let pendingExtremeStart = null;
  const camera = { x: 620, y: 800, zoom: 1 };

  const activeModifierId = () => activeRunContext?.modifierId || 'none';
  const maxRunHp = () => activeModifierId() === 'fragile' ? 60 : 100;
  const maxBrakeCharges = () => selectedMode === 'extreme' ? 0 : activeModifierId() === 'one_brake' ? 1 : 2;

  function addTeamCombo(label, amount = 1) {
    if (teamComboTimer > 0) teamCombo = clamp(teamCombo + amount, 1, 8);
    else teamCombo = 2;
    teamComboTimer = 8;
    comboScore += 250 * teamCombo;
    showToast(`${label} · TEAM COMBO ×${teamCombo}`, 1.5);
  }

  function buildRunCollectibles() {
    const startX = checkpoints[0]?.x || 430;
    const endX = exit.x;
    runCollectibles = Array.from({ length: 5 }, (_, index) => {
      const targetX = lerp(startX, endX, (index + 1) / 6);
      const candidates = floors
        .filter(floor => floor.x + floor.w > startX + 250 && floor.x < endX - 220)
        .map(floor => ({ floor, distance: Math.abs(floor.x + floor.w / 2 - targetX) }))
        .sort((a, b) => a.distance - b.distance);
      const floor = candidates[0]?.floor || floors[0];
      const x = clamp(targetX, floor.x + 45, floor.x + floor.w - 45);
      const y = floor.y + floor.h * (index % 2 ? .24 : .76);
      return { id: index, x, y: clamp(y, floor.y + 45, floor.y + floor.h - 45), collected: false, pulse: index * .7 };
    }).filter(item => surfaceAt(item.x, item.y) && !isCheckpointSafe(item.x, item.y));
  }

  function addTeamPing(type, playerId = 0, position = null) {
    const labels = { here: '여기로!', wait: '기다려!', help: '도와줘!', nice: '좋아요!' };
    if (!labels[type]) return false;
    const player = players[playerId] || players.find(item => !item.disconnected);
    const point = position || (player?.downed ? { x: player.coreX, y: player.coreY } : player ? { x: player.x, y: player.y } : null);
    if (!point) return false;
    teamPings.push({ type, label: labels[type], playerId, x: point.x, y: point.y, life: 3.2, maxLife: 3.2 });
    teamPings = teamPings.slice(-12);
    sound.tone(type === 'help' ? 330 : type === 'nice' ? 780 : 560, .09, 'sine', .015, 690);
    return true;
  }

  function sendTeamPing(type) {
    if (state !== 'playing') return false;
    const slot = window.OnlineSession?.isOnlineRun() ? window.OnlineSession.localSlot() : 0;
    if (!addTeamPing(type, slot)) return false;
    window.OnlineSession?.sendPing?.(type);
    return true;
  }

  function createPlayer(id, spawn) {
    const cosmetic = id === 0 ? MetagameStore.selectedSkin() : null;
    return {
      id, color: cosmetic?.color || PLAYER_COLORS[id], trailColor: cosmetic?.trail || cosmetic?.color || PLAYER_COLORS[id], aura: cosmetic?.aura || null, skinId: cosmetic?.id || null, x: spawn.x, y: spawn.y + (id - (selectedPlayers - 1) / 2) * 52,
      vx: 0, vy: 0, r: 19, z: 0, vz: 0, hp: maxRunHp(), invulnerable: .8, reviveGrace: 0,
      brakeCharges: maxBrakeCharges(), brakeRegen: 0, brakeTimer: 0,
      jumpCooldown: 0, jumpCooldownMax: 2, boostCooldown: 0, boostCooldownMax: 5,
      padCooldown: 0, downed: false, escaped: false, disconnected: false, finishPlace: null, finishTime: null,
      deathCount: 0,
      awaitingReviveChoice: false, reviveRescuerId: null, reviveQueuedAt: null, reviveChoice: null, reviveChoiceRemaining: 0,
      coreX: 0, coreY: 0, lastGroundX: spawn.x, lastGroundY: spawn.y,
      trail: [], previousInput: {}, exitHold: 0, zone: 0
    };
  }

  function resetDynamics() {
    projectiles = [];
    enemies = currentCourse.enemies.filter(enemy => !isCheckpointSafe(enemy.x, enemy.y)).map((enemy, index) => ({
      ...enemy, homeX: enemy.x, homeY: enemy.y, vx: 0, vy: 0,
      r: 30 + Math.min(6, Math.floor(selectedMap / 2) + (index % 2)), zone: getZone(enemy.x)
    }));
    launchers.forEach(l => l.last = worldTime + Math.random());
    collapseTiles.forEach(t => { t.state = 'idle'; t.timer = 0; });
  }

  function tutorialCompleted() {
    try { return localStorage.getItem(TUTORIAL_KEY) === '1'; } catch { return false; }
  }

  function saveTutorialCompleted() {
    try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* storage can be disabled */ }
  }

  function extremeRulesSeen() {
    try { return localStorage.getItem(EXTREME_RULES_KEY) === '1'; } catch { return false; }
  }

  function requestExtremeRulesStart(callback, mode = selectedMode) {
    if (mode !== 'extreme' || extremeRulesSeen()) { callback(); return true; }
    pendingExtremeStart = callback;
    ui.extremeRules.classList.add('is-visible');
    return false;
  }

  function confirmExtremeRules() {
    try { localStorage.setItem(EXTREME_RULES_KEY, '1'); } catch { /* storage can be disabled */ }
    ui.extremeRules.classList.remove('is-visible');
    const callback = pendingExtremeStart;
    pendingExtremeStart = null;
    callback?.();
  }

  function cancelExtremeRules() {
    pendingExtremeStart = null;
    ui.extremeRules.classList.remove('is-visible');
    if (state === 'playing' && window.OnlineSession?.isOnlineRun()) window.OnlineSession.handleMenu();
  }

  function showTutorialIntro() {
    if (state !== 'menu') return;
    ui.tutorial.classList.add('is-visible');
  }

  function requestSinglePlayerStart() {
    selectedPlayers = 1;
    if (!tutorialCompleted()) { showTutorialIntro(); return; }
    requestExtremeRulesStart(() => startGame());
  }

  function beginTutorial() {
    if (state !== 'menu') return;
    tutorialSession = {
      active: true, finishing: false,
      saved: { map: selectedMap, mode: selectedMode, customMap: selectedCustomMap ? JSON.parse(JSON.stringify(selectedCustomMap)) : null },
      progress: { move: false, jump: false, boost: false, brake: false }
    };
    selectedPlayers = 1;
    selectedMode = 'normal';
    ui.tutorial.classList.remove('is-visible');
    ui.tutorialCoach.classList.add('is-visible');
    ui.tutorialCoach.querySelectorAll('[data-tutorial-step]').forEach(item => item.classList.remove('is-done'));
    startGame({ tutorial: true });
  }

  function restoreTutorialSelection() {
    const saved = tutorialSession.saved;
    if (!saved) return;
    selectedMode = ['normal', 'extreme', 'party'].includes(saved.mode) ? saved.mode : 'normal';
    document.querySelectorAll('[data-mode]').forEach(button => button.classList.toggle('selected', button.dataset.mode === selectedMode));
    if (saved.customMap) configureCustomCourse(saved.customMap);
    else {
      configureCourse(saved.map);
      document.querySelectorAll('[data-map]').forEach(button => button.classList.toggle('selected', Number(button.dataset.map) === selectedMap));
    }
  }

  function finishTutorial() {
    if (!tutorialSession.active) return;
    saveTutorialCompleted();
    restoreTutorialSelection();
    tutorialSession.active = false;
    tutorialSession.finishing = false;
    ui.tutorialCoach.classList.remove('is-visible');
    selectedPlayers = 1;
    returnToMenu();
    showToast('튜토리얼 완료 · 메인 화면에서 코스와 모드를 선택하세요.', 3);
  }

  function skipTutorial() {
    if (state !== 'menu') return;
    saveTutorialCompleted();
    ui.tutorial.classList.remove('is-visible');
    selectedPlayers = 1;
  }

  function updateTutorialProgress(input) {
    if (!tutorialSession.active || tutorialSession.finishing) return;
    const progress = tutorialSession.progress;
    if (Math.hypot(input.x, input.y) > .25) progress.move = true;
    if (input.jumpPressed) progress.jump = true;
    if (input.boostPressed) progress.boost = true;
    if (input.brakePressed) progress.brake = true;
    ui.tutorialCoach.querySelectorAll('[data-tutorial-step]').forEach(item => {
      const done = !!progress[item.dataset.tutorialStep];
      item.classList.toggle('is-done', done);
      item.textContent = `${done ? '✓' : '○'} ${item.dataset.tutorialStep === 'move' ? '이동·조향' : item.dataset.tutorialStep === 'jump' ? '점프' : item.dataset.tutorialStep === 'boost' ? '부스터' : '브레이크'}`;
    });
    if (Object.values(progress).every(Boolean)) {
      tutorialSession.finishing = true;
      showCenter('TRAINING COMPLETE', '네 가지 조작 확인 · 메인 화면으로 돌아갑니다', 1.25, '#b4ff62');
      setTimeout(finishTutorial, 1250);
    }
  }

  function initializeTutorial() {
    if (!tutorialCompleted()) showTutorialIntro();
  }

  function startGame(options = {}) {
    sound.init();
    const priorState = state;
    const providedOptions = Object.keys(options).length > 0;
    const runOptions = providedOptions ? { ...options } : priorState === 'results' ? { ...lastRunOptions } : {};
    if (runOptions.tutorial === true) configureTutorialCourse();
    else configureSelectedCourse();
    if (selectedMode === 'party') {
      partyTrapRound = Number.isInteger(Number(runOptions.partyRound))
        ? clamp(Number(runOptions.partyRound), 0, 12)
        : priorState === 'results' ? partyTrapRound + 1 : 0;
      applyPartyTrapRound(partyTrapRound);
    } else partyTrapRound = 0;
    configureCoopGates(selectedPlayers);
    lastRunOptions = { ...runOptions };
    state = 'playing';
    activeRunId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    worldTime = 0; runTime = 0; deaths = 0; rescues = 0; reviveChoiceSequence = 0; checkpointIndex = 0;
    wipeTimer = 0; exitActive = false; exitTimer = exitDuration(); escapeOrder = []; particles = []; resultData = null;
    collectedCores = 0; teamCombo = 1; teamComboTimer = 0; comboScore = 0; teamPings = []; lastEngagementResult = null;
    lastMetagameResult = null; lastHighlightCode = ''; splitDeltaUntil = 0;
    const customCode = selectedCustomMap ? (() => { try { return CustomMapStore.serialize(selectedCustomMap); } catch { return ''; } })() : '';
    activeRunMapCode = customCode;
    const modifier = runOptions.daily === true
      ? EngagementStore.dailyChallenge().modifier
      : EngagementStore.MODIFIERS[runOptions.modifier]
        ? runOptions.modifier
        : randomMutatorEnabled ? EngagementStore.randomModifier(activeRunId) : 'none';
    activeRunContext = EngagementStore.beginRun({ mapIndex: selectedMap, mode: selectedMode, customCode, daily: runOptions.daily === true, modifier });
    skillGates.forEach(gate => { gate.open = false; gate.openedBy = null; });
    runStartCheckpointIndex = clamp(Number(runOptions.testCheckpoint) || 0, 0, Math.max(0, checkpoints.length - 1));
    checkpointIndex = runStartCheckpointIndex;
    players = Array.from({ length: selectedPlayers }, (_, i) => createPlayer(i, checkpoints[runStartCheckpointIndex] || checkpoints[0]));
    buildRunCollectibles();
    resetDynamics();
    camera.x = 560; camera.y = 800; camera.zoom = 1;
    startCountdown = runOptions.tutorial === true ? 0 : 3.25;
    ui.menu.classList.remove('is-visible');
    ui.results.classList.remove('is-visible');
    ui.pause.classList.remove('is-visible');
    ui.settings.classList.remove('is-visible');
    ui.tutorial.classList.remove('is-visible');
    ui.extremeRules.classList.remove('is-visible');
    clearToast();
    ui.reviveChoice.classList.remove('show');
    ui.hud.classList.add('is-visible');
    buildPlayerHud();
    updateMobileVisibility();
    const modifierLabel = activeRunContext.modifierId === 'none' ? '' : ` · ${activeRunContext.modifier.name}`;
    showCenter(runOptions.tutorial === true ? 'CONTROL TRAINING' : '3', runOptions.tutorial === true ? '바닥 안내를 따라 네 기능을 모두 사용하세요' : `${currentCourse.name}${modifierLabel}`, runOptions.tutorial === true ? 1.4 : .8);
  }

  function returnToMenu() {
    if (tutorialSession.active) {
      restoreTutorialSelection();
      tutorialSession.active = false;
      tutorialSession.finishing = false;
    }
    state = 'menu';
    ui.menu.classList.add('is-visible');
    ui.hud.classList.remove('is-visible');
    ui.pause.classList.remove('is-visible');
    ui.results.classList.remove('is-visible');
    ui.settings.classList.remove('is-visible');
    ui.reviveChoice.classList.remove('show');
    ui.tutorial.classList.remove('is-visible');
    ui.extremeRules.classList.remove('is-visible');
    ui.tutorialCoach.classList.remove('is-visible');
    clearToast();
    lastRunOptions = {};
    updateMobileVisibility();
    camera.x = 800; camera.y = 800; camera.zoom = .9;
    window.refreshEngagementMenu?.();
  }

  function togglePause() {
    if (window.OnlineSession?.isOnlineRun()) {
      showToast('온라인 런에서는 일시정지를 사용할 수 없습니다.');
      return;
    }
    if (state === 'playing') { state = 'paused'; ui.pause.classList.add('is-visible'); }
    else if (state === 'paused') { state = 'playing'; ui.pause.classList.remove('is-visible'); lastTimestamp = performance.now(); }
    updateMobileVisibility();
  }

  function buildPlayerHud() {
    const localSlot = window.OnlineSession?.isOnlineRun() ? window.OnlineSession.localSlot() : 0;
    ui.playerHud.innerHTML = players.filter(p => !p.disconnected && p.id === localSlot).map(p => `
      <div class="player-chip" id="playerChip${p.id}" style="--player:${p.color}">
        <div class="chip-top"><span>P${p.id + 1}</span><span class="chip-state">ACTIVE</span></div>
        <div class="hp">${'<i class="on"></i>'.repeat(5)}</div>
        <div class="chip-bottom">
          <div class="charges"><i class="on"></i><i class="on"></i><small class="brake-recharge">BRAKE READY</small></div>
          <div class="ability-cooldowns">
            <div class="ability jump-cd" style="--ready:100%"><span><b>JUMP</b><em>READY</em></span></div>
            <div class="ability boost-cd" style="--ready:100%"><span><b>BOOST</b><em>READY</em></span></div>
          </div>
        </div>
      </div>`).join('');
  }

  function removePlayerFromRun(slot) {
    const player = players[slot];
    if (!player || player.disconnected) return false;
    player.disconnected = true;
    player.downed = false;
    player.escaped = false;
    player.awaitingReviveChoice = false;
    player.reviveChoiceRemaining = 0;
    player.vx = player.vy = player.vz = player.z = 0;
    player.trail = [];
    escapeOrder = escapeOrder.filter(id => id !== player.id);
    buildPlayerHud();
    updateReviveChoiceUi();
    return true;
  }

  function showCenter(title, subtitle = '', duration = 1.2, color = '#eaf9ff') {
    ui.center.style.color = color;
    ui.center.innerHTML = `${title}${subtitle ? `<small>${subtitle}</small>` : ''}`;
    ui.center.classList.add('show');
    clearTimeout(showCenter.timeout);
    showCenter.timeout = setTimeout(() => ui.center.classList.remove('show'), duration * 1000);
  }

  function showToast(message, duration = 2.2) {
    ui.toast.textContent = message;
    ui.toast.classList.add('show');
    toastTimer = duration;
  }

  function clearToast() {
    toastTimer = 0;
    ui.toast.textContent = '';
    ui.toast.classList.remove('show');
  }

  function spawnParticles(x, y, color, count = 12, speed = 150) {
    if (EngagementStore.settings().reducedEffects) count = Math.max(2, Math.ceil(count * .35));
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const velocity = speed * (.35 + Math.random() * .75);
      particles.push({ x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity, life: .35 + Math.random() * .45, maxLife: .8, size: 2 + Math.random() * 5, color });
    }
  }

  function downPlayer(player, reason = '충돌') {
    if (player.disconnected || player.downed || player.escaped) return;
    player.downed = true;
    player.awaitingReviveChoice = false;
    player.reviveRescuerId = null;
    player.reviveQueuedAt = null;
    player.reviveChoice = null;
    player.reviveChoiceRemaining = 0;
    player.reviveGrace = 0;
    player.coreX = player.lastGroundX;
    player.coreY = player.lastGroundY;
    player.vx = player.vy = 0;
    deaths++;
    player.deathCount++;
    EngagementStore.recordDeath({ x: player.coreX, y: player.coreY });
    if (!EngagementStore.settings().reducedMotion) shake = Math.max(shake, 15);
    spawnParticles(player.coreX, player.coreY, player.color, 28, 230);
    sound.down();
    showToast(`P${player.id + 1} 구조 신호 — 코어에 접촉해 부활 연결`);
    const active = players.filter(p => !p.disconnected && !p.downed && !p.escaped);
    const escaped = players.filter(p => !p.disconnected && p.escaped);
    if (!active.length) {
      if (escaped.length) finishRun(true);
      else { wipeTimer = 1.35; showCenter('TEAM WIPE', reason, 1.25, '#ff4d78'); }
    }
  }

  function pendingRevivePlayers() {
    return players
      .filter(player => !player.disconnected && player.downed && player.awaitingReviveChoice)
      .sort((a, b) => a.reviveQueuedAt - b.reviveQueuedAt || a.id - b.id);
  }

  function promptReviveChoice(player) {
    showToast(`P${player.id + 1} · 5초 안에 I 체크포인트 / O 쓰러진 위치를 선택하세요`, 2.2);
  }

  function localReviveChoicePlayer() {
    if (window.OnlineSession?.isGuestPlaying()) {
      const player = players[window.OnlineSession.localSlot()];
      return player?.downed && player.awaitingReviveChoice ? player : null;
    }
    if (window.OnlineSession?.isHostPlaying()) {
      const player = players[0];
      return player?.downed && player.awaitingReviveChoice ? player : null;
    }
    return pendingRevivePlayers()[0] || null;
  }

  function updateReviveChoiceUi() {
    const player = state === 'playing' ? localReviveChoicePlayer() : null;
    players.forEach(candidate => $(`playerChip${candidate.id}`)?.classList.toggle('revive-contact', candidate.awaitingReviveChoice));
    ui.reviveChoice.classList.toggle('show', !!player);
    if (!player) return;
    ui.reviveChoice.style.setProperty('--revive-player', player.color);
    ui.reviveChoicePlayer.textContent = `P${player.id + 1} 부활 위치`;
    ui.reviveChoiceCountdown.textContent = Math.max(0, player.reviveChoiceRemaining || 0).toFixed(1);
  }

  function beginReviveChoice(player, rescuer) {
    if (!player.downed || player.escaped || player.awaitingReviveChoice) return;
    if (selectedMode === 'extreme') {
      revivePlayer(player, rescuer, 'start');
      return;
    }
    const hadPendingChoice = pendingRevivePlayers().length > 0;
    player.awaitingReviveChoice = true;
    player.reviveRescuerId = rescuer.id;
    player.reviveQueuedAt = ++reviveChoiceSequence;
    player.reviveChoice = null;
    player.reviveChoiceRemaining = 5;
    prepareReviveChoiceInput();
    spawnParticles(player.coreX, player.coreY, '#b4ff62', 34, 185);
    if (!EngagementStore.settings().reducedMotion) shake = Math.max(shake, 6);
    sound.tone(440, .12, 'sine', .024, 880);
    showCenter('CORE LINKED', `P${rescuer.id + 1} → P${player.id + 1} · 부활 위치를 선택하세요`, 1.05, '#b4ff62');
    if (!hadPendingChoice) promptReviveChoice(player);
    updateReviveChoiceUi();
  }

  function consumeReviveChoiceKey(code) {
    if (state !== 'playing' || selectedMode === 'extreme' || (code !== 'KeyI' && code !== 'KeyO')) return false;
    if (window.OnlineSession?.isGuestPlaying()) return window.OnlineSession.sendReviveChoice(code);
    const player = window.OnlineSession?.isHostPlaying() ? players[0]?.awaitingReviveChoice && players[0] : pendingRevivePlayers()[0];
    if (!player) return false;
    const rescuer = players.find(candidate => candidate.id === player.reviveRescuerId);
    revivePlayer(player, rescuer, code === 'KeyI' ? 'checkpoint' : 'core');
    return true;
  }

  function revivePointIsSafe(x, y, radius = 28) {
    const samples = [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]];
    if (samples.some(([dx, dy]) => !surfaceAt(x + dx, y + dy))) return false;
    if (pillars.some(item => dist(x, y, item.x, item.y) < radius + item.r + 16)) return false;
    if (bumpers.some(item => dist(x, y, item.x, item.y) < radius + item.r + 20)) return false;
    if (enemies.some(item => dist(x, y, item.x, item.y) < radius + item.r + 60)) return false;
    if (rotors.some(item => dist(x, y, item.x, item.y) < item.length / 2 + radius + 24)) return false;
    if (lasers.some(item => {
      const dx = item.x2 - item.x1, dy = item.y2 - item.y1;
      const t = clamp(((x - item.x1) * dx + (y - item.y1) * dy) / Math.max(1, dx * dx + dy * dy), 0, 1);
      return dist(x, y, item.x1 + dx * t, item.y1 + dy * t) < radius + 24;
    })) return false;
    if (movers.some(item => pointInRect(x, y, { x: item.x - radius - 12, y: item.y - radius - 12, w: item.w + radius * 2 + 24, h: item.h + radius * 2 + 24 }))) return false;
    if (gates.some(item => !item.open && pointInRect(x, y, { x: item.x - radius - 12, y: item.y - radius - 12, w: item.w + radius * 2 + 24, h: item.h + radius * 2 + 24 }))) return false;
    return true;
  }

  function findSafeRevivePosition(preferred, fallback = checkpoints[checkpointIndex] || checkpoints[0]) {
    const candidates = [preferred];
    for (const radius of [70, 130, 200, 280, 360]) {
      for (let step = 0; step < 16; step++) {
        const angle = step / 16 * TAU;
        candidates.push({ x: preferred.x + Math.cos(angle) * radius, y: preferred.y + Math.sin(angle) * radius });
      }
    }
    candidates.push(fallback, checkpoints[0]);
    return candidates.find(point => point && revivePointIsSafe(point.x, point.y)) || fallback;
  }

  function revivePlayer(player, rescuer, choice = 'core') {
    const resolvedChoice = selectedMode === 'extreme' ? 'start' : choice;
    const requestedSpawn = resolvedChoice === 'start'
      ? checkpoints[0]
      : resolvedChoice === 'checkpoint'
        ? checkpoints[checkpointIndex]
        : { x: player.coreX, y: player.coreY };
    const spawn = findSafeRevivePosition(requestedSpawn, checkpoints[resolvedChoice === 'start' ? 0 : checkpointIndex]);
    player.downed = false;
    player.awaitingReviveChoice = false;
    player.reviveChoice = resolvedChoice;
    player.reviveChoiceRemaining = 0;
    player.x = spawn.x;
    player.y = spawn.y + (resolvedChoice === 'core' ? 0 : (player.id - (players.length - 1) / 2) * 34);
    player.lastGroundX = player.x; player.lastGroundY = player.y;
    player.vx = resolvedChoice === 'core' ? (rescuer?.vx || 0) * .12 : 0;
    player.vy = resolvedChoice === 'core' ? (rescuer?.vy || 0) * .12 : 0;
    player.hp = maxRunHp(); player.z = 0; player.vz = 0;
    player.invulnerable = selectedMode === 'extreme' ? 1.5 : 2.5;
    player.reviveGrace = selectedMode === 'extreme' ? 1.5 : 2.5;
    player.reviveRescuerId = null;
    player.reviveQueuedAt = null;
    player.previousInput = {};
    wipeTimer = 0;
    rescues++;
    EngagementStore.recordEvent('rescue');
    addTeamCombo('구조 연계');
    spawnParticles(player.x, player.y, player.color, 30, 200);
    sound.rescue();
    const locationLabel = resolvedChoice === 'start' ? '출발 지점' : resolvedChoice === 'checkpoint' ? '최신 체크포인트' : '쓰러진 위치';
    showCenter(selectedMode === 'extreme' ? 'HARD REVIVE' : 'RESCUE!', `P${player.id + 1} · ${locationLabel}`, 1.1, player.color);
    showToast(`P${player.id + 1} ${locationLabel}에서 부활`, 1.3);
    updateReviveChoiceUi();
    const next = pendingRevivePlayers()[0];
    if (next) setTimeout(() => {
      if (state === 'playing' && next.downed && next.awaitingReviveChoice) promptReviveChoice(next);
    }, 1150);
  }

  function restartFromCheckpoint() {
    const resetIndex = selectedMode === 'extreme' ? 0 : checkpointIndex;
    checkpointIndex = resetIndex;
    const spawn = checkpoints[resetIndex];
    players.forEach((p, i) => {
      if (p.disconnected) return;
      p.x = spawn.x - i * 36; p.y = spawn.y + (i - (players.length - 1) / 2) * 52;
      p.vx = p.vy = p.vz = p.z = 0; p.hp = maxRunHp(); p.downed = false; p.escaped = false;
      p.invulnerable = 1; p.lastGroundX = p.x; p.lastGroundY = p.y; p.trail.length = 0;
      p.brakeCharges = maxBrakeCharges(); p.brakeRegen = 0; p.exitHold = 0;
      p.jumpCooldown = p.boostCooldown = 0; p.finishPlace = p.finishTime = null; p.previousInput = {};
      p.awaitingReviveChoice = false; p.reviveRescuerId = null; p.reviveQueuedAt = null; p.reviveChoice = null; p.reviveChoiceRemaining = 0;
    });
    escapeOrder = [];
    wipeTimer = 0; exitActive = false; exitTimer = exitDuration();
    resetDynamics();
    camera.x = spawn.x; camera.y = spawn.y;
    showCenter(selectedMode === 'extreme' ? 'HARD RESET' : 'CHECKPOINT', selectedMode === 'extreme' ? '출발 지점으로 복귀' : '팀 재정렬 완료', 1.1, '#54f5ff');
  }

  function setCheckpoint(index) {
    if (index <= checkpointIndex) return;
    checkpointIndex = index;
    players.filter(player => !player.disconnected && !player.downed && !player.escaped).forEach(player => {
      player.hp = maxRunHp();
      player.jumpCooldown = 0;
      player.boostCooldown = 0;
      player.brakeCharges = maxBrakeCharges();
      player.brakeRegen = 0;
      player.brakeTimer = 0;
    });
    sound.checkpoint();
    EngagementStore.recordEvent('checkpoint');
    const split = MetagameStore.recordSplit({ mapIndex: selectedMap, mode: selectedMode, customCode: activeRunMapCode }, index, runTime);
    const splitHud = $('splitDeltaHud');
    if (splitHud) {
      splitHud.classList.remove('is-hidden', 'is-ahead', 'is-behind');
      const label = split.delta == null ? 'FIRST SPLIT' : `${split.delta <= 0 ? '−' : '+'}${formatTime(Math.abs(split.delta))}`;
      splitHud.querySelector('b').textContent = label;
      splitHud.classList.add(split.delta == null || split.delta <= 0 ? 'is-ahead' : 'is-behind');
      splitDeltaUntil = runTime + 4;
    }
    addTeamCombo('체크포인트 연계');
    spawnParticles(checkpoints[index].x, checkpoints[index].y, '#54f5ff', 38, 170);
    showCenter(`SECTOR ${String(index + 1).padStart(2, '0')}`, currentCourse.zoneNames[index], 1.35, currentCourse.accent);
  }

  function isCheckpointSafe(x, y) {
    return checkpoints.some(point => dist(x, y, point.x, point.y) <= 205);
  }

  function damagePlayer(player, amount, nx, ny, force = 210) {
    if (player.invulnerable > 0 || player.downed || player.escaped || player.z > 30 || isCheckpointSafe(player.x, player.y)) return;
    player.hp = Math.max(0, player.hp - 20);
    player.invulnerable = .48;
    player.vx += nx * force; player.vy += ny * force;
    if (!EngagementStore.settings().reducedMotion) shake = Math.max(shake, 8);
    spawnParticles(player.x, player.y, '#ff5c7a', 10, 120);
    sound.hit();
    if (player.hp <= 0) downPlayer(player, '에너지 소진');
  }

  function hazardPace() {
    const progression = [.82, .88, .94, 1, 1.06][clamp(selectedMap, 0, 4)];
    const modifierPace = activeModifierId() === 'pulse_rush' ? 1.18 : 1;
    return progression * (selectedMode === 'extreme' ? 1.18 : 1) * modifierPace;
  }

  function resolveCircleRect(player, rect, damage = 18, force = 210) {
    const nearestX = clamp(player.x, rect.x, rect.x + rect.w);
    const nearestY = clamp(player.y, rect.y, rect.y + rect.h);
    let dx = player.x - nearestX, dy = player.y - nearestY;
    let d = Math.hypot(dx, dy);
    if (d >= player.r || player.z > 30) return false;
    if (d < .001) {
      const sides = [
        { depth: Math.abs(player.x - rect.x), x: -1, y: 0 },
        { depth: Math.abs(rect.x + rect.w - player.x), x: 1, y: 0 },
        { depth: Math.abs(player.y - rect.y), x: 0, y: -1 },
        { depth: Math.abs(rect.y + rect.h - player.y), x: 0, y: 1 }
      ].sort((a, b) => a.depth - b.depth);
      dx = sides[0].x; dy = sides[0].y; d = 1;
    }
    const nx = dx / d, ny = dy / d;
    player.x += nx * (player.r - d + 1); player.y += ny * (player.r - d + 1);
    const dot = player.vx * nx + player.vy * ny;
    if (dot < 0) { player.vx -= 1.55 * dot * nx; player.vy -= 1.55 * dot * ny; }
    if (damage > 0) damagePlayer(player, damage, nx, ny, force);
    return true;
  }

  function updateCoopGates(dt) {
    for (const gate of coopGates) {
      if (gate.open) continue;
      const active = players.filter(player => !player.disconnected && !player.downed && !player.escaped);
      const onA = active.filter(player => dist(player.x, player.y, gate.padA.x, gate.padA.y) <= gate.padA.r);
      const onB = active.filter(player => dist(player.x, player.y, gate.padB.x, gate.padB.y) <= gate.padB.r);
      const synchronized = onA.some(first => onB.some(second => second.id !== first.id));
      gate.progress = clamp(gate.progress + (synchronized ? dt : -dt * 1.6), 0, 1);
      if (gate.progress < 1) continue;
      gate.open = true; gate.justOpened = true;
      addTeamCombo('2인 동시 스위치');
      spawnParticles(gate.x, gate.y + gate.h / 2, '#b4ff62', 42, 190);
      sound.checkpoint();
      showCenter('CO-OP GATE OPEN', '두 스위치 동기화 성공', 1.15, '#b4ff62');
    }
  }

  function updateSkillGate(player, input) {
    for (const gate of skillGates) {
      if (gate.open || dist(player.x, player.y, gate.terminalX, gate.terminalY) > 115) continue;
      const activated = gate.action === 'jump' ? input.jumpPressed : gate.action === 'boost' ? input.boostPressed : gate.action === 'brake' ? input.brakePressed : false;
      if (!activated) continue;
      gate.open = true; gate.openedBy = player.id;
      addTeamCombo(`${gate.label} 인증`);
      spawnParticles(gate.terminalX, gate.terminalY, currentCourse.accent, 44, 190);
      sound.checkpoint();
      showCenter(`${gate.label} PROTOCOL`, '비밀 금고 잠금 해제', 1.15, currentCourse.accent);
    }
  }

  function updateTether(dt) {
    if (!currentCourse.tethered) return;
    const active = players.filter(player => !player.disconnected && !player.downed && !player.escaped).slice(0, 2);
    if (active.length < 2) return;
    const [first, second] = active;
    const dx = second.x - first.x, dy = second.y - first.y, distance = Math.max(.001, Math.hypot(dx, dy));
    const slack = 300;
    if (distance <= slack) return;
    const tension = Math.min(760, (distance - slack) * 2.5);
    const nx = dx / distance, ny = dy / distance;
    first.vx += nx * tension * dt; first.vy += ny * tension * dt;
    second.vx -= nx * tension * dt; second.vy -= ny * tension * dt;
    if (distance > 720) {
      first.vx += nx * 90; first.vy += ny * 90; second.vx -= nx * 90; second.vy -= ny * 90;
    }
  }

  function collideCircle(player, obstacle, damage = 12, force = 180) {
    if (player.z > 30) return false;
    let dx = player.x - obstacle.x, dy = player.y - obstacle.y;
    let d = Math.hypot(dx, dy);
    const min = player.r + obstacle.r;
    if (d >= min) return false;
    if (d < .001) { dx = 1; dy = 0; d = 1; }
    const nx = dx / d, ny = dy / d;
    player.x += nx * (min - d + 1); player.y += ny * (min - d + 1);
    const dot = player.vx * nx + player.vy * ny;
    if (dot < 0) { player.vx -= 1.65 * dot * nx; player.vy -= 1.65 * dot * ny; }
    damagePlayer(player, damage, nx, ny, force);
    return true;
  }

  function collideRotor(player, rotor) {
    if (player.z > 34) return;
    const angle = rotor.angle + worldTime * rotor.speed * hazardPace();
    const dx = Math.cos(angle) * rotor.length / 2;
    const dy = Math.sin(angle) * rotor.length / 2;
    const ax = rotor.x - dx, ay = rotor.y - dy, bx = rotor.x + dx, by = rotor.y + dy;
    const abx = bx - ax, aby = by - ay;
    const t = clamp(((player.x - ax) * abx + (player.y - ay) * aby) / (abx * abx + aby * aby), 0, 1);
    const cx = ax + abx * t, cy = ay + aby * t;
    const ox = player.x - cx, oy = player.y - cy;
    const d = Math.hypot(ox, oy);
    const min = player.r + rotor.width / 2;
    if (d >= min) return;
    const n = d > .001 ? { x: ox / d, y: oy / d } : normalize(-dy, dx);
    player.x += n.x * (min - d + 1); player.y += n.y * (min - d + 1);
    const tangent = normalize(-dy, dx);
    const sweep = Math.sign(rotor.speed) * Math.abs(rotor.speed) * rotor.length * .42;
    player.vx += tangent.x * sweep; player.vy += tangent.y * sweep;
    damagePlayer(player, 34, n.x, n.y, 310);
  }

  function collideLaser(player, laser) {
    if (!laser.active || player.z > 42) return;
    const abx = laser.x2 - laser.x1, aby = laser.y2 - laser.y1;
    const lengthSquared = abx * abx + aby * aby;
    const t = clamp(((player.x - laser.x1) * abx + (player.y - laser.y1) * aby) / lengthSquared, 0, 1);
    const cx = laser.x1 + abx * t, cy = laser.y1 + aby * t;
    const dx = player.x - cx, dy = player.y - cy;
    const distance = Math.hypot(dx, dy);
    if (distance > player.r + 8) return;
    const normal = distance > .001 ? { x: dx / distance, y: dy / distance } : normalize(-aby, abx);
    damagePlayer(player, 38 + selectedMap * 2, normal.x, normal.y, 330 + selectedMap * 20);
  }

  function collideShockwave(player, emitter) {
    if (player.z > 34) return;
    const period = emitter.period / hazardPace();
    const progress = ((worldTime + emitter.phase) % period) / period;
    const radius = progress * emitter.maxRadius;
    const dx = player.x - emitter.x, dy = player.y - emitter.y;
    const distance = Math.hypot(dx, dy);
    if (Math.abs(distance - radius) > player.r + emitter.width) return;
    const normal = distance > .001 ? { x: dx / distance, y: dy / distance } : { x: 1, y: 0 };
    damagePlayer(player, 22 + selectedMap * 2, normal.x, normal.y, 290 + selectedMap * 24);
  }

  function updatePlayer(player, dt) {
    if (player.disconnected || player.downed || player.escaped) return;
    const input = readInput(player);
    updateTutorialProgress(input);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.reviveGrace = Math.max(0, (player.reviveGrace || 0) - dt);
    player.jumpCooldown = Math.max(0, player.jumpCooldown - dt);
    player.boostCooldown = Math.max(0, player.boostCooldown - dt);
    player.padCooldown = Math.max(0, player.padCooldown - dt);
    const surface = surfaceAt(player.x, player.y);
    const speed = Math.hypot(player.vx, player.vy);

    if (input.jumpPressed && player.z <= .01 && player.jumpCooldown <= 0) {
      player.vz = activeModifierId() === 'low_gravity' ? 340 : 285; player.z = .1; sound.jump();
      player.jumpCooldown = player.jumpCooldownMax;
      spawnParticles(player.x, player.y, player.color, 7, 75);
    }
    if (player.z > 0 || player.vz > 0) {
      player.vz -= (activeModifierId() === 'low_gravity' ? 505 : 760) * dt;
      player.z += player.vz * dt;
      if (player.z <= 0) { player.z = 0; player.vz = 0; }
    }

    if (input.boostPressed && player.boostCooldown <= 0) {
      let dir = normalize(input.x, input.y);
      if (!dir.x && !dir.y) dir = normalize(player.vx, player.vy);
      if (!dir.x && !dir.y) dir = { x: 1, y: 0 };
      player.vx += dir.x * 275; player.vy += dir.y * 275;
      player.boostCooldown = player.boostCooldownMax;
      sound.boost(); shake = Math.max(shake, 4);
      spawnParticles(player.x - dir.x * 15, player.y - dir.y * 15, player.color, 14, 140);
    }

    if (selectedMode !== 'extreme' && input.brakePressed && player.brakeCharges > 0 && player.brakeTimer <= 0) {
      const wasFull = player.brakeCharges === 2;
      player.brakeCharges--; player.brakeTimer = .48;
      EngagementStore.recordEvent('brake');
      if (wasFull) player.brakeRegen = 0;
      sound.brake(); spawnParticles(player.x, player.y, '#d8fbff', 12, 85);
    }
    player.brakeTimer = Math.max(0, player.brakeTimer - dt);
    if (selectedMode !== 'extreme' && player.brakeCharges < maxBrakeCharges()) {
      player.brakeRegen += dt;
      if (player.brakeRegen >= BRAKE_RECHARGE_SECONDS) { player.brakeCharges++; player.brakeRegen = 0; sound.tone(520, .08, 'sine', .015, 720); }
    }

    const inputLength = Math.hypot(input.x, input.y);
    if (inputLength > .05) {
      const velocityDir = speed > 1 ? { x: player.vx / speed, y: player.vy / speed } : { x: input.x, y: input.y };
      const dot = input.x * velocityDir.x + input.y * velocityDir.y;
      const parallelX = velocityDir.x * dot, parallelY = velocityDir.y * dot;
      const turnFactor = lerp(1, .42, clamp(speed / 470, 0, 1));
      const ax = parallelX + (input.x - parallelX) * turnFactor;
      const ay = parallelY + (input.y - parallelY) * turnFactor;
      const accelerationScale = activeModifierId() === 'overdrive' ? 1.28 : 1;
      const acceleration = (surface?.type === 'safe' ? 580 : 690) * accelerationScale;
      player.vx += ax * acceleration * dt; player.vy += ay * acceleration * dt;
    }

    for (const wind of winds) if (player.z < 35 && pointInRect(player.x, player.y, wind)) {
      const pulse = .78 + Math.sin(worldTime * 3.4 + wind.x * .01) * .22;
      player.vx += wind.dirX * wind.strength * pulse * dt;
      player.vy += wind.dirY * wind.strength * pulse * dt;
    }

    let friction = .2;
    if (surface?.type === 'safe') friction = 3.4;
    else if (surface?.type === 'slow') friction = 7.2;
    else if (surface?.type === 'black') friction = .07;
    if (player.brakeTimer > 0) friction = 8.8;
    const drag = Math.exp(-friction * dt);
    player.vx *= drag; player.vy *= drag;

    let maxSpeed = (surface?.type === 'safe' ? 390 : 490) * (activeModifierId() === 'overdrive' ? 1.22 : 1);
    if (player.boostCooldown > player.boostCooldownMax - .4) maxSpeed = 680;
    const newSpeed = Math.hypot(player.vx, player.vy);
    if (newSpeed > maxSpeed) {
      const excessDrag = 1 - Math.min(.8, dt * 1.7);
      const target = maxSpeed + (newSpeed - maxSpeed) * excessDrag;
      player.vx *= target / newSpeed; player.vy *= target / newSpeed;
    }

    if (surface?.type === 'boost' && player.padCooldown <= 0 && player.z < 20) {
      player.vx += surface.pad.dirX * 240; player.vy += surface.pad.dirY * 240;
      player.padCooldown = .65; sound.boost();
      spawnParticles(player.x, player.y, '#ffd85a', 15, 130);
    }

    player.x += player.vx * dt; player.y += player.vy * dt;
    updateSkillGate(player, input);
    if (surfaceAt(player.x, player.y) && player.z <= 4) {
      player.lastGroundX = player.x; player.lastGroundY = player.y;
    } else if (!surfaceAt(player.x, player.y) && player.z <= 0) {
      if (player.reviveGrace > 0) {
        const safe = findSafeRevivePosition({ x: player.lastGroundX, y: player.lastGroundY });
        player.x = safe.x; player.y = safe.y; player.vx = player.vy = 0;
        player.lastGroundX = safe.x; player.lastGroundY = safe.y;
        return;
      }
      downPlayer(player, '경계 이탈');
      return;
    }

    for (const pillar of pillars) collideCircle(player, pillar, 12, 170);
    for (const bumper of bumpers) collideCircle(player, bumper, 10 + selectedMap, 470 + selectedMap * 35);
    for (const mover of movers) resolveCircleRect(player, mover, 27, 280);
    for (const gate of gates) if (!gate.open) resolveCircleRect(player, gate, 22, 250);
    for (const rotor of rotors) collideRotor(player, rotor);
    for (const laser of lasers) collideLaser(player, laser);
    for (const emitter of shockwaves) collideShockwave(player, emitter);
    for (const shot of projectiles) collideCircle(player, shot, 32, 260);
    for (const enemy of enemies) collideCircle(player, enemy, 24, 290);
    for (const gate of coopGates) if (!gate.open) resolveCircleRect(player, gate, 0, 0);
    for (const gate of skillGates) if (!gate.open) resolveCircleRect(player, gate, 0, 0);

    if (player.downed) return;
    for (const core of runCollectibles) {
      if (core.collected || dist(player.x, player.y, core.x, core.y) >= player.r + 34) continue;
      core.collected = true; collectedCores++;
      EngagementStore.recordEvent('collectible');
      addTeamCombo('SLIP CORE 획득');
      spawnParticles(core.x, core.y, '#ffd45d', 24, 150);
      sound.tone(620, .12, 'triangle', .025, 980);
    }
    for (const target of players) {
      if (target.disconnected || !target.downed) continue;
      const rescueRadius = selectedMode === 'extreme' ? 34 : 41;
      if (dist(player.x, player.y, target.coreX, target.coreY) < player.r + rescueRadius) beginReviveChoice(target, player);
    }

    for (let i = 1; i < checkpoints.length; i++) {
      if (dist(player.x, player.y, checkpoints[i].x, checkpoints[i].y) < 155) setCheckpoint(i);
    }

    player.zone = getZone(player.x);
    const inExit = dist(player.x, player.y, exit.x, exit.y) < exit.r - 12;
    if (inExit && !exitActive) {
      exitActive = true; exitTimer = exitDuration();
      sound.checkpoint();
      showCenter('EXIT SYNC', `장치 위에서 ${exitDuration()}초 유지하세요`, 1.4, '#a6ff68');
    }
    if (inExit && exitActive) {
      player.exitHold += dt;
      exitTimer = Math.max(0, exitDuration() - player.exitHold);
      if (player.exitHold >= exitDuration()) escapePlayer(player);
    } else player.exitHold = 0;

    player.trail.push({ x: player.x, y: player.y, life: 1, z: player.z });
    if (player.trail.length > 24) player.trail.shift();
  }

  function escapePlayer(player) {
    if (player.disconnected || player.escaped) return;
    player.escaped = true; player.vx = player.vy = 0;
    player.finishPlace = escapeOrder.length + 1;
    player.finishTime = runTime;
    escapeOrder.push(player.id);
    spawnParticles(exit.x, exit.y, player.color, 45, 260);
    sound.rescue();
    showToast(`P${player.id + 1} · ${player.finishPlace}위 탈출`);
    const unresolved = players.filter(p => !p.disconnected && !p.escaped);
    if (!unresolved.length) finishRun(true);
    else if (!unresolved.some(p => !p.downed)) finishRun(true);
  }

  function getZone(x) {
    if (selectedCustomMap) {
      const startX = selectedCustomMap.layout.spawn.x;
      const endX = selectedCustomMap.layout.exit.x;
      return clamp(Math.floor(((x - startX) / Math.max(1, endX - startX)) * 5), 0, 4);
    }
    if (x < 2450) return 0;
    if (x < 4200) return 1;
    if (x < 5750) return 2;
    if (x < 7270) return 3;
    return 4;
  }

  function updateObstacles(dt) {
    const pace = hazardPace();
    for (const mover of movers) {
      const offset = Math.sin(worldTime * mover.speed * pace + mover.phase) * mover.amp;
      mover.x = mover.baseX + (mover.axis === 'x' ? offset : 0);
      mover.y = mover.baseY + (mover.axis === 'y' ? offset : 0);
    }
    for (const gate of gates) {
      const adjustedPeriod = gate.period / pace;
      const adjustedOpenFor = gate.openFor / pace;
      const cycle = (worldTime + gate.phase) % adjustedPeriod;
      gate.open = cycle < adjustedOpenFor;
      gate.warning = !gate.open && cycle > adjustedPeriod - .55;
    }
    for (const laser of lasers) {
      const adjustedPeriod = laser.period / pace;
      const adjustedOnFor = laser.onFor / pace;
      const cycle = (worldTime + laser.phase) % adjustedPeriod;
      laser.active = cycle < adjustedOnFor;
      laser.warning = !laser.active && cycle > adjustedPeriod - .34;
    }
    for (const launcher of launchers) {
      const speedScale = pace;
      if (worldTime - launcher.last >= launcher.period / speedScale) {
        launcher.last = worldTime;
        const speed = 300 * speedScale;
        projectiles.push({ x: launcher.x, y: launcher.y, vx: launcher.dirX * speed, vy: launcher.dirY * speed, r: 14, life: 5 });
        sound.tone(95, .08, 'square', .012, 70);
      }
    }
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const shot = projectiles[i];
      shot.x += shot.vx * dt; shot.y += shot.vy * dt; shot.life -= dt;
      if (shot.life <= 0 || !surfaceAt(shot.x, shot.y)) projectiles.splice(i, 1);
    }
    for (const enemy of enemies) {
      let target = null, best = 520;
      for (const player of players) {
        if (player.disconnected || player.downed || player.escaped || isCheckpointSafe(player.x, player.y)) continue;
        const d = dist(enemy.x, enemy.y, player.x, player.y);
        if (d < best) { best = d; target = player; }
      }
      const goalX = target ? target.x : enemy.homeX;
      const goalY = target ? target.y : enemy.homeY;
      const dir = normalize(goalX - enemy.x, goalY - enemy.y);
      const aggression = pace;
      enemy.vx += dir.x * 260 * aggression * dt; enemy.vy += dir.y * 260 * aggression * dt;
      const max = (target ? 235 : 115) * aggression;
      const speed = Math.hypot(enemy.vx, enemy.vy);
      if (speed > max) { enemy.vx *= max / speed; enemy.vy *= max / speed; }
      enemy.vx *= Math.exp(-1.4 * dt); enemy.vy *= Math.exp(-1.4 * dt);
      enemy.x += enemy.vx * dt; enemy.y += enemy.vy * dt;
      if (!surfaceAt(enemy.x, enemy.y) || isCheckpointSafe(enemy.x, enemy.y)) {
        enemy.x = enemy.homeX; enemy.y = enemy.homeY; enemy.vx = enemy.vy = 0;
      }
    }
    for (const tile of collapseTiles) {
      if (tile.state === 'idle') {
        for (const p of players) if (!p.disconnected && !p.downed && !p.escaped && p.z < 10 && pointInRect(p.x, p.y, tile)) {
          tile.state = 'warning'; tile.timer = .72 / pace; break;
        }
      } else {
        tile.timer -= dt;
        if (tile.state === 'warning' && tile.timer <= 0) { tile.state = 'gone'; tile.timer = 2.4; sound.noise(.22, .025); }
        else if (tile.state === 'gone' && tile.timer <= 0) { tile.state = 'idle'; tile.timer = 0; }
      }
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-2.3 * dt); p.vy *= Math.exp(-2.3 * dt);
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (const p of players) for (const t of p.trail) t.life -= dt * 1.65;
  }

  function updateGame(dt) {
    worldTime += dt;
    updateObstacles(dt);
    updateCoopGates(dt);
    updateParticles(dt);
    shake *= Math.exp(-7 * dt);
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) ui.toast.classList.remove('show');
    }
    if (startCountdown > 0) {
      const before = Math.ceil(startCountdown);
      startCountdown -= dt;
      const after = Math.ceil(startCountdown);
      if (after !== before) {
        if (after > 0) { showCenter(String(after), '관성을 느낄 준비를 하세요', .72); sound.tone(320 + after * 50, .08, 'square', .018); }
        else { showCenter('SLIP!', '끝까지 함께 탈출하세요', .9, '#54f5ff'); sound.tone(650, .2, 'sawtooth', .03, 980); }
      }
      updateCamera(dt);
      return;
    }
    runTime += dt;
    const localSlot = window.OnlineSession?.isOnlineRun() ? window.OnlineSession.localSlot() : 0;
    EngagementStore.sample(runTime, players[localSlot] || players[0]);
    if (teamComboTimer > 0) {
      teamComboTimer = Math.max(0, teamComboTimer - dt);
      if (teamComboTimer <= 0) teamCombo = 1;
    }
    teamPings.forEach(ping => { ping.life -= dt; ping.y -= dt * 8; });
    teamPings = teamPings.filter(ping => ping.life > 0);
    for (const player of [...pendingRevivePlayers()]) {
      player.reviveChoiceRemaining = Math.max(0, player.reviveChoiceRemaining - dt);
      if (player.reviveChoiceRemaining <= 0) {
        const rescuer = players.find(candidate => candidate.id === player.reviveRescuerId);
        showToast(`P${player.id + 1} 선택 시간 종료 · 최신 체크포인트에서 부활`);
        revivePlayer(player, rescuer, 'checkpoint');
      }
    }
    updateReviveChoiceUi();
    if (wipeTimer > 0) {
      wipeTimer -= dt;
      if (wipeTimer <= 0) restartFromCheckpoint();
      updateCamera(dt); updateHud(dt); return;
    }
    for (const player of players) updatePlayer(player, dt);
    updateTether(dt);
    updateCamera(dt);
    updateHud(dt);
  }

  function updateCamera(dt) {
    const localSlot = window.OnlineSession?.isOnlineRun() ? window.OnlineSession.localSlot() : 0;
    const localPlayer = players[localSlot];
    const autoSpectator = localPlayer?.escaped ? players.find(player => player.id !== localSlot && !player.disconnected && !player.escaped) : null;
    const focusSlot = teammateViewSlot == null ? (autoSpectator?.id ?? localSlot) : teammateViewSlot;
    const focusPlayer = players[focusSlot] || players[localSlot] || players.find(player => !player.disconnected);
    const target = !focusPlayer
      ? { x: exit.x, y: exit.y }
      : focusPlayer.downed
        ? { x: focusPlayer.coreX, y: focusPlayer.coreY }
        : focusPlayer.escaped
          ? { x: exit.x, y: exit.y }
          : { x: focusPlayer.x, y: focusPlayer.y };
    const desiredZoom = 1.02;
    const follow = 1 - Math.exp(-3.4 * dt);
    camera.x = lerp(camera.x, target.x + 100, follow);
    camera.y = lerp(camera.y, target.y, follow);
    camera.zoom = lerp(camera.zoom, desiredZoom, 1 - Math.exp(-2.2 * dt));
    const halfW = cssWidth / camera.zoom / 2, halfH = cssHeight / camera.zoom / 2;
    camera.x = clamp(camera.x, halfW - 70, WORLD.width - halfW + 70);
    camera.y = clamp(camera.y, halfH - 80, WORLD.height - halfH + 80);
  }

  function updateHud(dt) {
    hudTimer -= dt;
    if (hudTimer > 0) return;
    hudTimer = .08;
    updateTeammateViewVisibility();
    const localSlot = window.OnlineSession?.isOnlineRun() ? window.OnlineSession.localSlot() : 0;
    const leader = players[localSlot] && !players[localSlot].disconnected ? players[localSlot] : players.find(p => !p.disconnected && !p.downed && !p.escaped);
    const tutorialStep = tutorialSession.active ? Object.values(tutorialSession.progress).filter(Boolean).length : null;
    const zone = tutorialSession.active ? clamp(tutorialStep, 0, 4) : leader ? getZone(leader.x) : 4;
    ui.zone.textContent = `${String(zone + 1).padStart(2, '0')} / 05`;
    ui.mapValue.textContent = selectedCustomMap ? 'CM' : String(selectedMap + 1).padStart(2, '0');
    ui.time.textContent = formatTime(runTime);
    ui.mode.textContent = selectedMode === 'extreme' ? 'EXTREME' : selectedMode === 'party' ? `PARTY ${partyTrapRound + 1}` : 'NORMAL';
    const modifierHud = $('activeMutatorHud');
    if (modifierHud) modifierHud.textContent = activeRunContext?.modifier?.name || '기본 규칙';
    if ($('collectibleHud')) $('collectibleHud').textContent = `CORE ${collectedCores} / ${runCollectibles.length}`;
    if ($('teamComboHud')) $('teamComboHud').textContent = `TEAM ×${teamCombo}`;
    if ($('splitDeltaHud') && runTime >= splitDeltaUntil) $('splitDeltaHud').classList.add('is-hidden');
    const syncingPlayer = players.find(player => !player.disconnected && !player.downed && !player.escaped && player.exitHold > 0);
    const nearbyCoopGate = leader && coopGates.find(gate => !gate.open && Math.abs(leader.x - gate.x) < 850);
    const nearbySkillGate = leader && skillGates.find(gate => !gate.open && Math.abs(leader.x - gate.terminalX) < 520);
    const objectiveText = syncingPlayer
      ? `P${syncingPlayer.id + 1} 탈출 동기화 ${Math.max(0, exitDuration() - syncingPlayer.exitHold).toFixed(1)}초`
      : nearbySkillGate
        ? `${nearbySkillGate.label} 단말 위에서 ${nearbySkillGate.action === 'jump' ? '점프' : nearbySkillGate.action === 'boost' ? '부스터' : '브레이크'}를 사용하세요`
      : nearbyCoopGate
        ? `두 명이 SYNC 1·2 스위치를 동시에 1초간 밟으세요 · ${Math.round(nearbyCoopGate.progress * 100)}%`
        : exitActive ? `최종 장치 위에서 ${exitDuration()}초 유지하세요` : currentCourse.objectives[zone];
    ui.objective.querySelector('b').textContent = objectiveText;
    players.filter(p => !p.disconnected).forEach(p => {
      const chip = $(`playerChip${p.id}`);
      if (!chip) return;
      chip.querySelectorAll('.hp i').forEach((segment, index) => {
        const fill = clamp((p.hp - index * 20) / 20, 0, 1);
        segment.classList.toggle('on', fill >= .999);
        segment.classList.toggle('partial', fill > 0 && fill < .999);
        segment.style.setProperty('--fill', `${fill * 100}%`);
      });
      const stateLabel = p.escaped ? `#${p.finishPlace} FINISH` : p.awaitingReviveChoice ? `CHOOSE ${Math.max(0, p.reviveChoiceRemaining).toFixed(1)}s` : p.downed ? 'SIGNAL LOST' : p.invulnerable > 0 ? 'SYNCING' : 'ACTIVE';
      chip.querySelector('.chip-state').textContent = stateLabel;
      chip.classList.toggle('revive-contact', p.awaitingReviveChoice);
      const chargeEls = chip.querySelectorAll('.charges i');
      chargeEls.forEach((el, i) => el.classList.toggle('on', i < p.brakeCharges));
      const rechargeLabel = chip.querySelector('.brake-recharge');
      if (rechargeLabel) rechargeLabel.textContent = selectedMode === 'extreme'
        ? 'BRAKE OFF'
        : p.brakeCharges >= maxBrakeCharges()
          ? 'BRAKE READY'
          : `+1 ${(BRAKE_RECHARGE_SECONDS - p.brakeRegen).toFixed(1)}s`;
      const cooldowns = [
        [chip.querySelector('.jump-cd'), p.jumpCooldown, p.jumpCooldownMax],
        [chip.querySelector('.boost-cd'), p.boostCooldown, p.boostCooldownMax]
      ];
      cooldowns.forEach(([element, remaining, maximum]) => {
        const ready = remaining <= .01;
        element.style.setProperty('--ready', `${(1 - remaining / maximum) * 100}%`);
        element.classList.toggle('ready', ready);
        element.querySelector('em').textContent = ready ? 'READY' : remaining.toFixed(1);
      });
      chip.style.opacity = p.escaped ? '.45' : '1';
    });
    const p1 = players[window.OnlineSession?.isGuestPlaying() ? window.OnlineSession.localSlot() : 0];
    if (p1) {
      const mobileCooldowns = [
        [$('mobileJump'), p1.jumpCooldown, p1.jumpCooldownMax],
        [$('mobileBoost'), p1.boostCooldown, p1.boostCooldownMax]
      ];
      mobileCooldowns.forEach(([button, remaining, maximum]) => {
        button.style.setProperty('--cooldown', `${clamp(remaining / maximum, 0, 1) * 100}%`);
        button.classList.toggle('disabled', remaining > .01);
        button.querySelector('small').textContent = remaining > .01 ? `${remaining.toFixed(1)}초` : button === $('mobileJump') ? '점프' : '부스터';
      });
      $('mobileBrake').classList.toggle('disabled', selectedMode === 'extreme' || p1.brakeCharges <= 0);
      $('mobileBrake').querySelector('small').textContent = selectedMode === 'extreme'
        ? '사용 불가'
        : p1.brakeCharges >= maxBrakeCharges()
          ? `${maxBrakeCharges()}/${maxBrakeCharges()}`
          : `${p1.brakeCharges}/${maxBrakeCharges()} · ${(BRAKE_RECHARGE_SECONDS - p1.brakeRegen).toFixed(1)}초`;
    }
  }

  function formatTime(value) {
    const minutes = Math.floor(value / 60);
    const seconds = Math.floor(value % 60);
    const hundredths = Math.floor((value % 1) * 100);
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
  }

  function finishRun(success) {
    if (state !== 'playing') return;
    if (tutorialSession.active) return;
    state = 'results';
    clearToast();
    const participants = players.filter(p => !p.disconnected);
    const escaped = participants.filter(p => p.escaped).length;
    const full = participants.length > 0 && escaped === participants.length;
    const base = Math.max(1000, 100000 - Math.floor(runTime * 85) - deaths * 1200 + rescues * 1800 + (full ? 15000 : 0) + comboScore);
    const score = base;
    const key = `slip-out-best-${selectedMap}-${selectedMode}-${selectedPlayers}`;
    const oldBest = Number(localStorage.getItem(key)) || 0;
    const isRecord = score > oldBest;
    if (isRecord) localStorage.setItem(key, String(score));
    resultData = { success, escaped, full, score, time: runTime, deaths, rescues, comboScore, collectedCores, runId: activeRunId, runStartCheckpointIndex, mapIndex: selectedMap, mode: selectedMode, secretTrack: !!currentCourse.secretTrack, tethered: !!currentCourse.tethered };
    lastEngagementResult = EngagementStore.finishRun(resultData);
    lastMetagameResult = MetagameStore.rewardRun(resultData, { brakesUsed: lastEngagementResult?.brakesUsed || 0, secretTrack: !!currentCourse.secretTrack, mode: selectedMode, partyRound: partyTrapRound });
    const playlistProgress = selectedCustomMap ? MetagameStore.playlistAdvance(full) : { active: false, next: null };
    resultData.playlistNext = playlistProgress.next || null;
    ui.resultEyebrow.textContent = full ? 'PERFECT EXTRACTION' : 'RUN COMPLETE';
    ui.resultTitle.textContent = full ? '전원 탈출' : '탈출 성공';
    ui.resultSummary.textContent = full ? '누구도 버리지 않았습니다. 완벽한 팀 런입니다.' : `${participants.length}명 중 ${escaped}명이 탈출했습니다. 다음에는 모두 함께 나가세요.`;
    ui.score.textContent = score.toLocaleString('ko-KR');
    ui.resultTime.textContent = formatTime(runTime);
    ui.resultDeaths.textContent = String(deaths);
    ui.resultRescues.textContent = String(rescues);
    const ranked = [...participants].sort((a, b) => (a.finishPlace ?? 99) - (b.finishPlace ?? 99) || a.id - b.id);
    ui.rankings.innerHTML = ranked.map(player => `
      <div class="rank-row" style="--rank-color:${player.finishPlace ? '#dfff73' : '#718899'};--player-color:${player.color}">
        <span class="place">${player.finishPlace ? `#${player.finishPlace}` : '—'}</span>
        <span class="racer">P${player.id + 1}</span>
        <span class="rank-deaths">사망 ${player.deathCount}회</span>
        <span>${player.finishTime == null ? '미도착' : formatTime(player.finishTime)}</span>
      </div>`).join('');
    const medalText = lastEngagementResult?.medal ? ` · ${lastEngagementResult.medal}` : '';
    const ghostText = lastEngagementResult?.newGhost ? ' · NEW GHOST' : '';
    ui.record.textContent = `${isRecord ? 'NEW TEAM RECORD' : `BEST ${oldBest.toLocaleString('ko-KR')}`}${medalText}${ghostText}`;
    const engagementResult = $('engagementResult');
    if (engagementResult && lastEngagementResult) {
      engagementResult.classList.remove('is-hidden');
      $('resultMedal').textContent = lastEngagementResult.medal || (full ? 'CLEAR' : 'RETRY');
      $('resultXp').textContent = `+${lastEngagementResult.xpEarned} XP`;
      const completed = EngagementStore.weeklyMissions().filter(item => item.complete).length;
      $('resultMissionProgress').textContent = `주간 미션 ${completed} / 4 · SLIP CORE ${collectedCores}개 · 콤보 보너스 ${comboScore.toLocaleString('ko-KR')}`;
    }
    const metagameResult = $('metagameResult');
    if (metagameResult && lastMetagameResult) {
      metagameResult.classList.remove('is-hidden');
      $('resultTokens').textContent = `+${lastMetagameResult.tokensEarned} ◆`;
      const unlocked = [...(lastMetagameResult.achievements || []), ...(playlistProgress.unlocked || [])];
      $('resultAchievements').textContent = unlocked.length ? `업적 해금 · ${unlocked.map(item => item.name).join(' · ')}` : `보유 ${lastMetagameResult.totalTokens} 토큰 · 시즌 XP ${lastMetagameResult.seasonXp}`;
    }
    $('finishReplayButton')?.classList.toggle('is-hidden', !EngagementStore.hasReplay());
    ui.hud.classList.remove('is-visible');
    ui.results.classList.add('is-visible');
    updateMobileVisibility();
    sound.win();
    if (full && !selectedCustomMap) window.OnlineSession?.recordFullClear(activeRunId);
    window.OnlineSession?.onRunFinished(resultData);
    window.refreshMetagameUi?.();
  }

  async function shareFinishHighlight() {
    if (state !== 'results' || !EngagementStore.hasReplay()) { showToast('공유할 피니시 리플레이가 없습니다.'); return false; }
    lastHighlightCode ||= MetagameStore.createHighlight({ map: currentCourse.name, time: resultData?.time || 0 }, EngagementStore.replayData());
    try { await navigator.clipboard.writeText(lastHighlightCode); showToast('하이라이트 코드를 복사했습니다.', 2.4); }
    catch { showToast(`하이라이트 코드 · ${lastHighlightCode.slice(0, 18)}…`, 3); }
    return true;
  }

  function beginFinishReplay() {
    if (state !== 'results' || !EngagementStore.startReplay()) return false;
    state = 'replay';
    ui.results.classList.remove('is-visible');
    showCenter('FINISH REPLAY', '마지막 8초 하이라이트', .8, '#ffd45d');
    return true;
  }

  function updateFinishReplay(dt) {
    const playback = EngagementStore.tickReplay(dt);
    if (playback.frame) {
      const follow = 1 - Math.exp(-5 * dt);
      camera.x = lerp(camera.x, playback.frame.x, follow);
      camera.y = lerp(camera.y, playback.frame.y, follow);
    }
    if (!playback.finished) return;
    state = 'results';
    ui.results.classList.add('is-visible');
  }

  function reviveDebugSnapshot() {
    return {
      checkpointIndex,
      pendingOrder: pendingRevivePlayers().map(player => player.id),
      players: players.map(player => ({
        playerId: player.id,
        awaitingChoice: player.awaitingReviveChoice,
        rescuerId: player.reviveRescuerId,
        queuedAt: player.reviveQueuedAt,
        remaining: player.reviveChoiceRemaining,
        choice: player.reviveChoice,
        deathPosition: { x: player.coreX, y: player.coreY }
      }))
    };
  }

  // main.js installs the base diagnostic object later in the same page load.
  setTimeout(() => {
    const debug = window.__SLIP_OUT_DEBUG__;
    if (!debug?.snapshot || debug.reviveChoiceWrapped) return;
    const baseSnapshot = debug.snapshot;
    debug.snapshot = () => ({ ...baseSnapshot(), reviveChoices: reviveDebugSnapshot() });
    debug.reviveChoiceWrapped = true;
  }, 0);
