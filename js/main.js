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
    const profile = EngagementStore.profile();
    const current = profile.cosmetics.findIndex(item => item.id === profile.selectedCosmetic.id);
    const next = profile.cosmetics[(current + 1) % profile.cosmetics.length];
    EngagementStore.selectCosmetic(next.id);
    refreshEngagementMenu();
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
          coopGates: coopGates.length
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
  initializeTutorial();
  const staticPreview = ['127.0.0.1', 'localhost'].includes(location.hostname) && location.port === '8000';
  if (!staticPreview) OnlineSession.refreshAdminAccess();
  requestAnimationFrame(loop);

  function refreshEngagementMenu() {
    const daily = EngagementStore.dailyChallenge();
    const profile = EngagementStore.profile();
    $('dailyChallengeTitle').textContent = `${String(daily.mapIndex + 1).padStart(2, '0')} · ${COURSE_PRESETS[daily.mapIndex].name}`;
    const best = daily.result?.bestTime ? ` · BEST ${formatTime(daily.result.bestTime)}` : '';
    $('dailyChallengeMeta').textContent = `${daily.modifierName} · GOLD ${formatTime(daily.medalTimes.gold)}${best}`;
    $('profileXp').textContent = `${profile.xp.toLocaleString('ko-KR')} XP · ${profile.selectedCosmetic.name}`;
    $('profileXp').style.color = profile.selectedCosmetic.color;
    $('weeklyMissionList').innerHTML = profile.weekly.map(item => `<div class="weekly-mission${item.complete ? ' is-complete' : ''}">${item.complete ? '✓' : '○'} ${item.label}<b>${Math.min(item.value, item.target)}/${item.target}</b></div>`).join('');
  }
