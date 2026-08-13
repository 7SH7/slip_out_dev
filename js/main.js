'use strict';

// SLIP OUT: main layer
function loop(timestamp) {
    const dt = Math.min(.033, Math.max(0, (timestamp - lastTimestamp) / 1000));
    lastTimestamp = timestamp;
    if (state === 'playing' && !OnlineSession.isGuestPlaying()) updateGame(dt);
    else if (state === 'replay') updateFinishReplay(dt);
    else if (state === 'menu') {
      worldTime += dt * .28;
      updateObstacles(dt * .28);
      updateParticles(dt);
    }
    OnlineSession.tick(dt);
    const soundSlot = OnlineSession.isOnlineRun() ? OnlineSession.localSlot() : 0;
    const soundPlayer = players[soundSlot] || players.find(player => !player.disconnected);
    sound.update(dt, {
      scene: state,
      mode: selectedMode,
      countdown: startCountdown,
      speed: soundPlayer ? Math.hypot(soundPlayer.vx || 0, soundPlayer.vy || 0) : 0,
      downed: !!soundPlayer?.downed,
      onIce: !!soundPlayer && surfaceAt(soundPlayer.x, soundPlayer.y)?.type === 'ice'
    });
    render();
    requestAnimationFrame(loop);
  }

  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
    selectedMode = button.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('selected', b === button));
    sound.tone(selectedMode === 'extreme' ? 140 : selectedMode === 'party' ? 430 : 520, .12, 'triangle', .018, selectedMode === 'extreme' ? 75 : selectedMode === 'party' ? 760 : 680);
  }));
  document.querySelectorAll('[data-map]').forEach(button => button.addEventListener('click', () => {
    configureCourse(Number(button.dataset.map));
    document.querySelectorAll('[data-map]').forEach(item => item.classList.toggle('selected', item === button));
    resetDynamics();
    camera.x = 950; camera.y = 800; camera.zoom = .82;
    sound.tone(360 + selectedMap * 85, .1, 'triangle', .018, 500 + selectedMap * 90);
  }));
  $('startButton').addEventListener('click', requestSinglePlayerStart);
  $('tutorialButton').addEventListener('click', showTutorialIntro);
  $('dailyChallengeButton').addEventListener('click', () => {
    if (!tutorialCompleted()) { showTutorialIntro(); showToast('튜토리얼을 마치면 오늘의 챌린지를 시작할 수 있습니다.'); return; }
    const daily = EngagementStore.dailyChallenge();
    selectedMode = 'normal';
    document.querySelectorAll('[data-mode]').forEach(button => button.classList.toggle('selected', button.dataset.mode === 'normal'));
    configureCourse(daily.mapIndex);
    document.querySelectorAll('[data-map]').forEach(button => button.classList.toggle('selected', Number(button.dataset.map) === daily.mapIndex));
    startGame({ daily: true });
  });
  $('mutatorToggleButton').addEventListener('click', () => {
    randomMutatorEnabled = !randomMutatorEnabled;
    $('mutatorToggleButton').setAttribute('aria-pressed', String(randomMutatorEnabled));
    $('mutatorToggleButton').querySelector('b').textContent = randomMutatorEnabled ? '랜덤 변칙 ON' : '변칙 규칙 OFF';
    $('mutatorDescription').textContent = randomMutatorEnabled ? '시작할 때 변칙 하나를 공개합니다' : '정규 규칙으로 진행합니다';
  });
  $('cosmeticButton').addEventListener('click', () => {
    const profile = MetagameStore.profile();
    const owned = MetagameStore.SKINS.filter(item => profile.ownedSkins.includes(item.id));
    const current = owned.findIndex(item => item.id === profile.selectedSkin.id);
    const next = owned[(current + 1) % owned.length];
    MetagameStore.selectSkin(next.id);
    refreshMetagameUi();
    showToast(`외형 변경 · ${next.name}`);
  });
  $('startTutorialButton').addEventListener('click', beginTutorial);
  $('skipTutorialButton').addEventListener('click', skipTutorial);
  ui.confirmExtremeRules.addEventListener('click', confirmExtremeRules);
  ui.cancelExtremeRules.addEventListener('click', cancelExtremeRules);
  $('resumeButton').addEventListener('click', togglePause);
  $('restartButton').addEventListener('click', () => OnlineSession.isOnlineRun() ? showToast('온라인 런은 방장이 로비에서 다시 시작할 수 있습니다.') : startGame());
  $('menuButton').addEventListener('click', () => OnlineSession.isOnlineRun() ? OnlineSession.handleMenu() : returnToMenu());
  $('againButton').addEventListener('click', () => OnlineSession.isOnlineRun() ? OnlineSession.handleAgain() : startGame());
  $('finishReplayButton').addEventListener('click', beginFinishReplay);
  $('shareHighlightButton').addEventListener('click', shareFinishHighlight);
  $('nextCustomMapButton').addEventListener('click', () => OnlineSession.playNextCustom());
  $('resultMenuButton').addEventListener('click', () => OnlineSession.isOnlineRun() ? OnlineSession.handleMenu() : returnToMenu());
  $('settingsButton').addEventListener('click', openSettings);
  $('pauseSettingsButton').addEventListener('click', openSettings);
  $('closeSettingsButton').addEventListener('click', closeSettings);
  [['reducedMotionSetting','reducedMotion'],['reducedEffectsSetting','reducedEffects'],['highContrastSetting','highContrast']].forEach(([id, setting]) => {
    $(id).checked = EngagementStore.settings()[setting];
    $(id).addEventListener('change', () => EngagementStore.setSetting(setting, $(id).checked));
  });
  document.querySelectorAll('[data-team-ping]').forEach(button => button.addEventListener('click', () => sendTeamPing(button.dataset.teamPing)));
  $('resetKeysButton').addEventListener('click', () => {
    keySettingsPlayer = 0;
    controlMaps[0] = { ...DEFAULT_CONTROL_MAPS[0] };
    remapTarget = null;
    saveControlMaps();
    refreshControlLabels();
    renderKeyBindings();
    showToast('P1 키 설정을 초기화했습니다.');
  });
  ui.sound.addEventListener('click', () => {
    sound.setEnabled(!sound.enabled);
    ui.sound.textContent = sound.enabled ? 'SOUND ON' : 'SOUND OFF';
    if (sound.enabled) sound.tone(600, .08, 'sine', .02, 800);
  });

  let metagameReturnState = 'menu';
  function openMetagameScreen(id) {
    if (!['menu', 'results'].includes(state)) return;
    metagameReturnState = state; state = id === 'shopScreen' ? 'shop' : 'achievements';
    $(id).classList.add('is-visible'); refreshMetagameUi();
  }
  function closeMetagameScreen(id) {
    $(id).classList.remove('is-visible'); state = metagameReturnState;
  }
  $('shopButton').addEventListener('click', () => openMetagameScreen('shopScreen'));
  $('closeShopButton').addEventListener('click', () => closeMetagameScreen('shopScreen'));
  $('achievementButton').addEventListener('click', () => openMetagameScreen('achievementScreen'));
  $('closeAchievementButton').addEventListener('click', () => closeMetagameScreen('achievementScreen'));
  $('openCapsuleButton').addEventListener('click', () => {
    const result = MetagameStore.openCapsule();
    const panel = $('capsuleResult'); panel.classList.remove('is-hidden');
    panel.innerHTML = result.ok
      ? result.type === 'skin' ? `<small>${result.rarity.toUpperCase()}</small><b>${result.skin.name} 획득</b><span>새 스킨을 바로 착용했습니다.</span>` : `<small>${result.rarity.toUpperCase()}</small><b>${result.tokens} 토큰 환급</b><span>해당 등급을 모두 보유하고 있습니다.</span>`
      : `<b>캡슐을 열 수 없습니다</b><span>${result.error}</span>`;
    refreshMetagameUi();
  });
  $('rewardedAdButton').addEventListener('click', async () => {
    const result = await CommerceBridge.showRewardedAd();
    showToast(result.ok ? `광고 보상 +${result.tokens} 토큰` : result.error); refreshMetagameUi();
  });
  addEventListener('keydown', event => {
    if (event.code !== 'Escape') return;
    if (state === 'shop') closeMetagameScreen('shopScreen');
    else if (state === 'achievements') closeMetagameScreen('achievementScreen');
  });

  // Read-only diagnostics used by the included browser smoke test.
  Object.defineProperty(window, '__SLIP_OUT_DEBUG__', {
    value: {
      snapshot: () => ({
        state, selectedPlayers, selectedMode, selectedMap, courseName: currentCourse.name,
        runTime, checkpointIndex, exitActive, exitTimer,
        obstacleCounts: {
          floors: floors.length, holes: holes.length, pillars: pillars.length, rotors: rotors.length,
          movers: movers.length, gates: gates.length, launchers: launchers.length, collapse: collapseTiles.length,
          enemies: enemies.length, winds: winds.length, shockwaves: shockwaves.length, lasers: lasers.length, bumpers: bumpers.length,
          coopGates: coopGates.length, skillGates: skillGates.length
        },
        courseValidation: {
          checkpoints: checkpoints.map(point => !!surfaceAt(point.x, point.y)),
          exit: !!surfaceAt(exit.x, exit.y)
        },
        mobileInput: { ...mobileInput },
        escapeOrder: [...escapeOrder], controls: controlMaps.map(map => ({ ...map })),
        online: OnlineSession.debug(), customMaps: CustomMapStore.getStatus(),
        tutorial: { active: tutorialSession.active, finishing: tutorialSession.finishing, completed: tutorialCompleted(), progress: { ...tutorialSession.progress } },
        extremeRulesSeen: extremeRulesSeen(), camera: { ...camera, localSlot: OnlineSession.isOnlineRun() ? OnlineSession.localSlot() : 0, teammateViewSlot },
        engagement: { context: activeRunContext, collectedCores, collectibleCount: runCollectibles.length, teamCombo, comboScore, partyTrapRound, randomMutatorEnabled, pings: teamPings.map(ping => ({ ...ping })), profile: EngagementStore.profile(), lastResult: lastEngagementResult },
        metagame: { profile: MetagameStore.profile(), lastResult: lastMetagameResult, skillGates: skillGates.map(gate => ({ id: gate.id, open: gate.open, openedBy: gate.openedBy })), secretTrack: !!currentCourse.secretTrack, tethered: !!currentCourse.tethered },
        audio: sound.debug(),
        players: players.map(p => ({
          id: p.id, x: p.x, y: p.y, vx: p.vx, vy: p.vy, hp: p.hp,
          jumpCooldown: p.jumpCooldown, jumpCooldownMax: p.jumpCooldownMax,
          boostCooldown: p.boostCooldown, boostCooldownMax: p.boostCooldownMax,
          downed: p.downed, escaped: p.escaped, disconnected: !!p.disconnected, finishPlace: p.finishPlace, finishTime: p.finishTime,
          deathCount: p.deathCount, awaitingReviveChoice: p.awaitingReviveChoice,
          brakeCharges: p.brakeCharges, brakeRegen: p.brakeRegen, reviveGrace: p.reviveGrace,
          reviveChoiceRemaining: p.reviveChoiceRemaining, reviveChoice: p.reviveChoice
        }))
      })
    },
    enumerable: false
  });

  refreshControlLabels();
  bindMobileControls();
  bindTeammateView();
  updateMobileVisibility();
  configureCourse(0);
  resetDynamics();
  refreshEngagementMenu();
  refreshMetagameUi();
  initializeTutorial();
  const staticPreview = ['127.0.0.1', 'localhost'].includes(location.hostname) && location.port === '8000';
  if (!staticPreview && new URLSearchParams(location.search).get('admin') === 'custom') OnlineSession.refreshAdminAccess();
  requestAnimationFrame(loop);

  function refreshEngagementMenu() {
    const daily = EngagementStore.dailyChallenge();
    const profile = EngagementStore.profile();
    const metagame = MetagameStore.profile();
    $('dailyChallengeTitle').textContent = `${String(daily.mapIndex + 1).padStart(2, '0')} · ${COURSE_PRESETS[daily.mapIndex].name}`;
    const best = daily.result?.bestTime ? ` · BEST ${formatTime(daily.result.bestTime)}` : '';
    $('dailyChallengeMeta').textContent = `${daily.modifierName} · GOLD ${formatTime(daily.medalTimes.gold)}${best}`;
    $('profileXp').textContent = `${profile.xp.toLocaleString('ko-KR')} XP · ${metagame.selectedSkin.name}`;
    $('profileXp').style.color = metagame.selectedSkin.color;
    $('weeklyMissionList').innerHTML = profile.weekly.map(item => `<div class="weekly-mission${item.complete ? ' is-complete' : ''}">${item.complete ? '✓' : '○'} ${item.label}<b>${Math.min(item.value, item.target)}/${item.target}</b></div>`).join('');
  }

  function refreshMetagameUi() {
    const profile = MetagameStore.profile();
    $('topbarTokens').textContent = profile.tokens.toLocaleString('ko-KR');
    $('shopTokens').textContent = `${profile.tokens.toLocaleString('ko-KR')} ◆`;
    $('skinCollectionCount').textContent = `${profile.ownedSkins.length} / ${MetagameStore.SKINS.length}`;
    $('skinShopList').innerHTML = MetagameStore.SKINS.map(skin => {
      const owned = profile.ownedSkins.includes(skin.id), selected = profile.selectedSkin.id === skin.id;
      const action = selected ? '<button disabled>착용 중</button>' : owned ? `<button data-equip-skin="${skin.id}">착용</button>` : skin.source === 'shop' ? `<button data-buy-skin="${skin.id}">${skin.price} ◆</button>` : `<button disabled>${skin.source === 'capsule' ? '캡슐 전용' : skin.source === 'product' ? '무료 상품 체험' : '기본 지급'}</button>`;
      return `<article class="skin-card rarity-${skin.rarity}${selected ? ' is-selected' : ''}"><i style="--skin:${skin.color};--trail:${skin.trail}"></i><div><small>${skin.rarity.toUpperCase()}</small><b>${skin.name}</b><span>${skin.source === 'shop' ? '토큰 직접 교환' : skin.source === 'capsule' ? '무료 재화 캡슐' : skin.source === 'product' ? '미래 상품 구성' : '기본 스킨'}</span></div>${action}</article>`;
    }).join('');
    $('skinShopList').querySelectorAll('[data-equip-skin]').forEach(button => button.addEventListener('click', () => { MetagameStore.selectSkin(button.dataset.equipSkin); refreshMetagameUi(); }));
    $('skinShopList').querySelectorAll('[data-buy-skin]').forEach(button => button.addEventListener('click', () => { const result = MetagameStore.buySkin(button.dataset.buySkin); showToast(result.ok ? `${result.skin.name} 획득` : result.error); refreshMetagameUi(); }));
    $('previewProductList').innerHTML = CommerceBridge.products().map(product => `<article><div><small>향후 ${product.priceLabel} 검토</small><b>${product.name}</b><span>${product.description}</span></div><button data-preview-product="${product.id}" ${profile.claimedProducts.includes(product.id) ? 'disabled' : ''}>${profile.claimedProducts.includes(product.id) ? '체험 완료' : '현재 무료 받기'}</button></article>`).join('');
    $('previewProductList').querySelectorAll('[data-preview-product]').forEach(button => button.addEventListener('click', () => { const result = MetagameStore.claimPreviewProduct(button.dataset.previewProduct); showToast(result.ok ? `${result.product.name} 무료 체험 적용` : result.error); refreshMetagameUi(); }));
    $('openCapsuleButton').disabled = profile.tokens < MetagameStore.CAPSULE_COST;
    $('openCapsuleButton').title = `EPIC 이상 확정까지 ${profile.pityRemaining}회`;
    $('rewardedAdButton').disabled = !CommerceBridge.adsConfigured();
    const unlocked = profile.achievements.filter(item => item.unlocked).length;
    $('achievementSummary').textContent = `${unlocked} / ${profile.achievements.length} 완료 · 업적 보상은 모두 무료 SLIP TOKEN입니다.`;
    $('achievementList').innerHTML = profile.achievements.map(item => `<article class="${item.unlocked ? 'is-unlocked' : ''}"><span>${item.unlocked ? '✓' : '◇'}</span><div><b>${item.name}</b><small>${item.description}</small></div><em>+${item.reward} ◆</em></article>`).join('');
    refreshEngagementMenu();
  }
  window.refreshMetagameUi = refreshMetagameUi;
