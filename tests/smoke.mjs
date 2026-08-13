const endpoint = 'http://127.0.0.1:9223';
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function waitForPage() {
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const pages = await fetch(`${endpoint}/json`).then(response => response.json());
      const page = pages.find(item => item.type === 'page' && item.url.includes('index.html'));
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error('Edge DevTools endpoint did not become ready.');
}

const page = await waitForPage();
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();
const runtimeErrors = [];
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
  }
  if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text);
  if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') runtimeErrors.push(message.params.entry.text);
});
socket.addEventListener('close', () => {
  for (const { reject } of pending.values()) reject(new Error('DevTools socket closed.'));
  pending.clear();
});

function call(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`DevTools call timed out: ${method}`));
    }, 4000);
    pending.set(id, {
      resolve: value => { clearTimeout(timeout); resolve(value); },
      reject: error => { clearTimeout(timeout); reject(error); }
    });
  });
}

async function evaluate(expression) {
  const response = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  await call('Runtime.enable');
  await call('Log.enable');
  await evaluate(`new Promise(resolve => document.readyState === 'complete' ? resolve() : addEventListener('load', resolve, {once:true}))`);
  await evaluate(`(() => {
    const nativeFetch = window.fetch.bind(window);
    window.__communityRequests = [];
    window.__mockAdminAuthenticated = false;
    window.fetch = (resource, options = {}) => {
      const url = typeof resource === 'string' ? resource : resource?.url;
      if (url === '/api/admin?action=status') {
        const authenticated = window.__mockAdminAuthenticated === true;
        return Promise.resolve(new Response(JSON.stringify(authenticated ? { authenticated: true } : { error: 'unauthorized' }), { status: authenticated ? 200 : 401, headers: { 'Content-Type': 'application/json' } }));
      }
      if (url !== '/api/maps') return nativeFetch(resource, options);
      const body = options.body ? JSON.parse(options.body) : null;
      window.__communityRequests.push({ method: options.method || 'GET', body });
      const payload = body?.action === 'publish' ? { code: body.code } : body?.action === 'report' ? { counted: true } : body?.action === 'rate' ? { rating: body.rating } : { maps: [] };
      return Promise.resolve(new Response(JSON.stringify(payload), { status: body?.action === 'publish' ? 201 : 200, headers: { 'Content-Type': 'application/json' } }));
    };
  })()`);
  const debugReady = await evaluate(`typeof window.__SLIP_OUT_DEBUG__ === 'object'`);
  if (!debugReady) {
    const diagnostics = await evaluate(`({ readyState: document.readyState, online: typeof OnlineSession, custom: typeof CustomMapStore, gameState: typeof state, scripts: [...document.scripts].map(script => ({ src: script.src, loaded: script.readyState })) })`);
    throw new Error(`Debug snapshot API was not initialized: ${JSON.stringify(diagnostics)} | ${runtimeErrors.join(' | ')}`);
  }
  assert(await evaluate(`document.getElementById('menu').classList.contains('is-visible')`), 'Main menu is not visible.');
  assert(await evaluate(`JSON.stringify([...document.scripts].map(script => script.getAttribute('src')).filter(Boolean)) === JSON.stringify(['js/core.js','js/input.js','js/courses.js','js/custom-maps.js','js/engagement.js','js/metagame.js','js/engine.js','js/renderer.js','vendor/trystero-0.25.3.js','js/online.js','js/main.js'])`), 'Feature scripts were not loaded in the expected dependency order.');
  assert(await evaluate(`document.querySelectorAll('[data-map]').length === 7`), 'Seven-map selector was not rendered.');
  assert(await evaluate(`document.querySelectorAll('[data-key-player]').length === 0 && document.getElementById('keyPlayerTabs').textContent.trim() === 'P1'`), 'Key settings still expose P2-P4.');
  assert(await evaluate(`!document.body.textContent.includes('게임패드') && !document.documentElement.innerHTML.includes('getGamepads')`), 'Gamepad support content is still exposed.');
  assert(await evaluate(`document.querySelectorAll('[data-players]').length === 0 && !!document.getElementById('channelButton')`), 'Legacy multiplayer count selector was not replaced by the channel entry.');
  assert(await evaluate(`!!document.getElementById('publicRoomList') && !!document.getElementById('createRoomForm') && !!document.getElementById('findRoomForm')`), 'Online channel browser UI is incomplete.');
  assert(await evaluate(`!!document.getElementById('roomCourse')`), 'Room course selector is missing.');
  assert(await evaluate(`!!window.EngagementStore && document.querySelectorAll('[data-mode]').length === 3 && !!document.getElementById('dailyChallengeButton') && !!document.getElementById('mutatorToggleButton') && document.querySelectorAll('[data-team-ping]').length === 4`), 'Engagement loop UI or store is incomplete.');
  assert(await evaluate(`[...document.querySelectorAll('.mode-card')].every(card => card.scrollWidth <= card.clientWidth + 1 && card.scrollHeight <= card.clientHeight + 1)`), 'Run mode cards overflow or have mismatched dimensions.');
  assert(await evaluate(`(() => { const a=EngagementStore.dailyChallenge(new Date(2026,7,13)); const b=EngagementStore.dailyChallenge(new Date(2026,7,13)); return JSON.stringify(a)===JSON.stringify(b) && a.mapIndex>=0 && a.mapIndex<5 && a.modifier!=='none'; })()`), 'Daily challenge is not deterministic or valid.');
  await evaluate(`document.getElementById('reducedMotionSetting').checked=true; document.getElementById('reducedMotionSetting').dispatchEvent(new Event('change'))`);
  assert(await evaluate(`EngagementStore.settings().reducedMotion && document.body.classList.contains('reduce-motion')`), 'Reduced-motion accessibility setting was not applied.');
  await evaluate(`document.getElementById('reducedMotionSetting').checked=false; document.getElementById('reducedMotionSetting').dispatchEvent(new Event('change'))`);
  await evaluate(`window.__mockAdminAuthenticated=true; OnlineSession.refreshAdminAccess(false)`);
  const adminBypass = await evaluate(`({ status: CustomMapStore.getStatus(), unlocked: CustomMapStore.isUnlocked(), label: document.getElementById('customUnlockLabel').textContent })`);
  assert(adminBypass.status.adminAccess && adminBypass.unlocked && adminBypass.label.includes('ADMIN'), `Authenticated admin session did not bypass the three-clear custom-map lock (${JSON.stringify(adminBypass)}).`);
  await evaluate(`history.replaceState(null, '', '/index.html?admin=custom'); OnlineSession.refreshAdminAccess(true)`);
  assert(await evaluate(`state === 'custom' && document.getElementById('customMapsScreen').classList.contains('is-visible')`), 'Admin shortcut did not open the unlocked custom-map screen.');
  await evaluate(`OnlineSession.openCustomMaps(); document.getElementById('closeCustomMapsButton').click(); history.replaceState(null, '', '/index.html')`);
  await evaluate(`window.__mockAdminAuthenticated=false; OnlineSession.refreshAdminAccess(false)`);
  assert(!await evaluate(`CustomMapStore.getStatus().adminAccess`), 'Admin bypass remained after the authenticated session was removed.');
  await evaluate(`OnlineSession.openCreateForm(); document.getElementById('roomCourse').value='3'; document.getElementById('roomCourse').dispatchEvent(new Event('change'))`);
  assert(await evaluate(`document.getElementById('createMapLabel').textContent.includes('04') && document.getElementById('createMapLabel').textContent.includes('레이저')`), 'Room course selector did not update the round settings.');
  await evaluate(`document.querySelector('[data-channel-back]').click()`);

  await evaluate(`localStorage.removeItem('slip-out-tutorial-complete-v1'); initializeTutorial()`);
  assert(await evaluate(`document.getElementById('tutorialScreen').classList.contains('is-visible')`), 'First-run tutorial did not open.');
  await evaluate(`document.getElementById('startTutorialButton').click(); startCountdown=0; ['KeyD','Space','ShiftLeft','KeyE'].forEach(code => dispatchEvent(new KeyboardEvent('keydown',{code})))`);
  await sleep(180);
  await evaluate(`['KeyD','Space','ShiftLeft','KeyE'].forEach(code => dispatchEvent(new KeyboardEvent('keyup',{code})))`);
  assert(await evaluate(`Object.values(window.__SLIP_OUT_DEBUG__.snapshot().tutorial.progress).every(Boolean)`), 'Tutorial did not recognize all four controls.');
  assert(await evaluate(`document.querySelectorAll('#tutorialCoach [data-tutorial-step].is-done').length === 4`), 'Tutorial checklist did not complete.');
  await sleep(1350);
  assert(await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().tutorial.completed && !window.__SLIP_OUT_DEBUG__.snapshot().tutorial.active`), 'Tutorial completion was not saved.');
  assert(await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().state === 'menu' && document.getElementById('menu').classList.contains('is-visible')`), 'Tutorial completion did not return to the main screen.');

  const mapProfiles = [];
  for (let mapIndex = 0; mapIndex < 7; mapIndex++) {
    await evaluate(`document.querySelector('[data-map="${mapIndex}"]').click()`);
    const profile = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
    assert(profile.selectedMap === mapIndex, `Map ${mapIndex + 1} selection failed.`);
    assert(profile.courseValidation.checkpoints.every(Boolean) && profile.courseValidation.exit, `Map ${mapIndex + 1} has an invalid checkpoint or exit surface.`);
    mapProfiles.push(profile.obstacleCounts);
    await evaluate(`document.getElementById('startButton').click()`);
    await sleep(140);
    const initialized = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
    assert(initialized.state === 'playing' && initialized.players.length === 1, `Map ${mapIndex + 1} did not initialize a playable run.`);
    await evaluate(`dispatchEvent(new KeyboardEvent('keydown', {code:'Escape'})); dispatchEvent(new KeyboardEvent('keyup', {code:'Escape'})); document.getElementById('menuButton').click()`);
  }
  assert(mapProfiles[1].winds >= 5 && mapProfiles[1].bumpers >= 6, 'Wind-course obstacles are missing.');
  assert(mapProfiles[2].shockwaves >= 5, 'Pulse-course shockwaves are missing.');
  assert(mapProfiles[3].lasers >= 6, 'Laser-course hazards are missing.');
  assert(mapProfiles[4].winds > 0 && mapProfiles[4].shockwaves > 0 && mapProfiles[4].lasers > 0 && mapProfiles[4].bumpers > 0, 'Final course does not combine all new obstacle types.');
  assert(mapProfiles[0].rotors < mapProfiles[4].rotors && mapProfiles[0].movers < mapProfiles[4].movers && mapProfiles[0].launchers < mapProfiles[4].launchers, 'Shared obstacle density is not progressive across the five courses.');
  assert(mapProfiles[5].skillGates === 3, 'Secret track did not install all three mechanic gates.');
  await evaluate(`document.querySelector('[data-map="5"]').click(); startGame(); startCountdown=0; skillGates.forEach(gate=>{ const p=players[0]; p.x=gate.terminalX; p.y=gate.terminalY; updateSkillGate(p,{jumpPressed:gate.action==='jump',boostPressed:gate.action==='boost',brakePressed:gate.action==='brake'}); });`);
  assert(await evaluate(`skillGates.length === 3 && skillGates.every(gate=>gate.open)`), 'Secret-track mechanic inputs did not open their gates.');
  await evaluate(`returnToMenu(); document.querySelector('[data-map="6"]').click(); selectedPlayers=2; startGame(); startCountdown=0; players[0].x=600; players[1].x=1300; players[0].vx=players[1].vx=0; updateTether(.1);`);
  assert(await evaluate(`currentCourse.tethered && players[0].vx > 0 && players[1].vx < 0`), 'Tether course did not pull separated partners together.');
  await evaluate(`returnToMenu(); selectedPlayers=1`);
  await evaluate(`document.querySelector('[data-map="0"]').click()`);
  await evaluate(`EngagementStore.resetForTests(); selectedMode='normal'; startGame({daily:true}); startCountdown=0; for(let i=0;i<24;i++) updateGame(.1); players[0].x=exit.x; players[0].y=exit.y; escapePlayer(players[0])`);
  const dailyResult = await evaluate(`({ state, engagementVisible: !document.getElementById('engagementResult').classList.contains('is-hidden'), xp: document.getElementById('resultXp').textContent, replayVisible: !document.getElementById('finishReplayButton').classList.contains('is-hidden'), snapshot: window.__SLIP_OUT_DEBUG__.snapshot().engagement, hasReplay: EngagementStore.hasReplay() })`);
  assert(dailyResult.state === 'results' && dailyResult.engagementVisible && Number(dailyResult.xp.replace(/\D/g,'')) > 0 && dailyResult.replayVisible && dailyResult.snapshot.lastResult?.newGhost, `Daily challenge did not award XP, save a ghost, or expose the finish replay (${JSON.stringify(dailyResult)}).`);
  await evaluate(`beginFinishReplay(); for(let i=0;i<40;i++) updateFinishReplay(.2)`);
  assert(await evaluate(`state === 'results' && document.getElementById('resultScreen').classList.contains('is-visible')`), 'Finish replay did not return to the result screen.');
  await evaluate(`returnToMenu(); document.querySelector('[data-map="0"]').click()`);
  await evaluate(`selectedMode='normal'; startGame({modifier:'fragile'}); startCountdown=0`);
  assert(await evaluate(`players[0].hp === 60 && window.__SLIP_OUT_DEBUG__.snapshot().engagement.context.modifierId === 'fragile'`), 'Fragile run modifier did not reduce maximum health.');
  await evaluate(`returnToMenu(); selectedMode='party'; configureCourse(0); startGame({partyRound:2})`);
  assert(await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().engagement.partyTrapRound === 2 && (bumpers.length + rotors.length + shockwaves.length + lasers.length) > ${mapProfiles[0].bumpers + mapProfiles[0].rotors + mapProfiles[0].shockwaves + mapProfiles[0].lasers}`), 'Party mode did not add cumulative hazards.');
  await evaluate(`returnToMenu(); selectedMode='normal'; configureCourse(0)`);

  await evaluate(`document.getElementById('settingsButton').click()`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).state === 'settings', 'Key settings did not open.');
  await evaluate(`document.querySelector('[data-key-action="boost"]').click(); dispatchEvent(new KeyboardEvent('keydown', {code:'KeyR'}))`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).controls[0].boost === 'KeyR', 'Key remapping did not update the input map.');
  assert(await evaluate(`document.getElementById('guideBoost').textContent === 'R'`), 'Remapped control label did not refresh.');
  await evaluate(`document.getElementById('resetKeysButton').click(); document.getElementById('closeSettingsButton').click()`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).controls[0].boost === 'ShiftLeft', 'Default key reset failed.');

  await evaluate(`CustomMapStore.recordFullClear('smoke-clear-1'); CustomMapStore.recordFullClear('smoke-clear-2'); CustomMapStore.recordFullClear('smoke-clear-3'); OnlineSession.refreshCustomUi()`);
  assert((await evaluate(`CustomMapStore.getStatus()`)).unlocked, 'Custom maps did not unlock after three full clears.');
  assert(!await evaluate(`CustomMapStore.validateLayout({spawn:{x:400,y:800},exit:{x:8200,y:800,r:118},objects:[{type:'pillar',x:2000,y:500}]}).valid`), 'A newly authored map still receives an implicit base floor.');
  const mapCountBeforeTest = await evaluate(`CustomMapStore.list().length`);
  await evaluate(`document.getElementById('customMapsButton').click(); document.getElementById('showCustomCreatorButton').click()`);
  assert(await evaluate(`(() => { const boxes=[...document.querySelectorAll('input[name="customMapTag"]')]; boxes.forEach(box=>box.checked=false); boxes.slice(0,4).forEach(box=>{box.checked=true;box.dispatchEvent(new Event('change'));}); return boxes.filter(box=>box.checked).length===3; })()`), 'Custom-map tags were not capped at three selections.');
  await evaluate(`(() => {
    document.getElementById('customMapName').value='SMOKE LAB'; document.getElementById('customMapDifficulty').value='3';
    document.querySelector('input[name="customMapTag"][value="coop"]').checked=true;
    const canvas=document.getElementById('customMapEditor'); const rect=canvas.getBoundingClientRect();
    let pointerId=10;
    const point=(x,y)=>({clientX:rect.left+x/8600*rect.width,clientY:rect.top+y/1600*rect.height});
    const place=(tool,x,y)=>{ document.querySelector('[data-editor-tool="'+tool+'"]').click(); const id=pointerId++; const p=point(x,y); canvas.dispatchEvent(new PointerEvent('pointerdown',{...p,pointerId:id,button:0,buttons:1,bubbles:true})); canvas.dispatchEvent(new PointerEvent('pointerup',{...p,pointerId:id,button:0,buttons:0,bubbles:true})); };
    const dragFloor=(tool,x1,y1,x2,y2)=>{ document.querySelector('[data-editor-tool="'+tool+'"]').click(); const id=pointerId++; const a=point(x1,y1),b=point(x2,y2); canvas.dispatchEvent(new PointerEvent('pointerdown',{...a,pointerId:id,button:0,buttons:1,bubbles:true})); canvas.dispatchEvent(new PointerEvent('pointermove',{...b,pointerId:id,button:0,buttons:1,bubbles:true})); window.__floorCountDuringDrag=OnlineSession.debug().editor.floorCount; canvas.dispatchEvent(new PointerEvent('pointerup',{...b,pointerId:id,button:0,buttons:0,bubbles:true})); };
    dragFloor('floor-safe',100,560,1013,1037); dragFloor('floor-ice',7320,500,8520,1100);
    place('spawn',400,800); place('exit',8200,800); place('pillar',1800,500); place('rotor',3600,1000); place('laser',5900,800);
    document.getElementById('customMapForm').requestSubmit();
  })()`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).state === 'playing', 'Authored custom map did not enter creator test play.');
  assert(await evaluate(`CustomMapStore.list().length === ${mapCountBeforeTest}`), 'Uncleared custom map was registered before creator validation.');
  assert(await evaluate(`selectedCustomMap && selectedCustomMap.verified === false`), 'Creator test did not use an unverified draft.');
  assert(await evaluate(`window.__floorCountDuringDrag === 1 && selectedCustomMap.tags.includes('coop') && selectedCustomMap.layout.floors.length === 2 && selectedCustomMap.layout.floors[0].w === 913 && selectedCustomMap.layout.floors[0].h === 477 && selectedCustomMap.layout.floors[1].w === 1200 && selectedCustomMap.layout.floors[1].h === 600 && floors.length === 2 && surfaceAt(400,800).type === 'safe' && surfaceAt(8200,800).type === 'ice' && surfaceAt(4500,800) === null`), 'Custom floor drag preview/commit, tags, exact dimensions, or empty-space preservation failed.');
  await evaluate(`startCountdown=0; players[0].x=exit.x; players[0].y=exit.y; players[0].exitHold=exitDuration(); escapePlayer(players[0])`);
  assert(await evaluate(`CustomMapStore.list().length === ${mapCountBeforeTest}`), 'Creator-cleared custom map was registered before explicit publication.');
  assert(await evaluate(`!document.getElementById('customValidationActions').classList.contains('is-hidden') && !document.getElementById('publishCustomMapButton').disabled`), 'Edit/publish choices were not shown after creator validation.');
  assert(await evaluate(`document.getElementById('toast').textContent === '' && !document.getElementById('toast').classList.contains('show')`), 'Finish-place toast remained visible after the run ended.');
  const customValidation = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().courseValidation`);
  assert(customValidation.checkpoints.every(Boolean) && customValidation.exit, 'Authored custom map has an invalid checkpoint or exit surface.');
  await evaluate(`document.getElementById('editCustomMapButton').click()`);
  assert(await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().state === 'custom' && !document.getElementById('customMapForm').classList.contains('is-hidden') && document.getElementById('customMapName').value === 'SMOKE LAB'`), 'Returning from test play did not restore the creator form.');
  await evaluate(`document.getElementById('customMapForm').requestSubmit(); startCountdown=0; players[0].x=exit.x; players[0].y=exit.y; players[0].exitHold=exitDuration(); escapePlayer(players[0])`);
  await evaluate(`document.getElementById('publishCustomMapButton').click()`);
  await sleep(250);
  assert(await evaluate(`CustomMapStore.list().length === ${mapCountBeforeTest + 1} && window.__communityRequests.some(item => item.body?.action === 'publish')`), 'Explicit publication did not register and share the verified map.');
  await evaluate(`document.getElementById('againButton').click(); startCountdown=0; players[0].x=exit.x; players[0].y=exit.y; players[0].exitHold=exitDuration(); escapePlayer(players[0])`);
  assert(await evaluate(`!document.getElementById('customReviewForm').classList.contains('is-hidden')`), 'Custom-map review prompt was not shown after a verified run.');
  assert(await evaluate(`!document.getElementById('customReviewText')`), 'Written review field is still present.');
  await evaluate(`document.querySelector('[data-review-rating="5"]').click(); document.getElementById('customReviewForm').requestSubmit()`);
  await sleep(150);
  assert(await evaluate(`CustomMapStore.getRating(selectedCustomMap).average === 5 && CustomMapStore.getRating(selectedCustomMap).count >= 1`), 'Custom-map rating and review were not stored.');
  await evaluate(`document.getElementById('resultMenuButton').click(); document.getElementById('customMapsButton').click(); document.getElementById('customMapSearch').value='SMOKE'; document.getElementById('customMapSearch').dispatchEvent(new Event('input')); document.getElementById('customMapSort').value='rating'; document.getElementById('customMapSort').dispatchEvent(new Event('change'))`);
  assert(await evaluate(`document.querySelectorAll('#customMapList .custom-map-item').length === 1 && document.querySelector('#customMapList .custom-map-info b').textContent === 'SMOKE LAB'`), 'Custom-map name search or rating sort did not render the expected map.');
  await evaluate(`document.querySelector('[data-custom-favorite]').click(); document.getElementById('customMapTagFilter').value='coop'; document.getElementById('customMapTagFilter').dispatchEvent(new Event('change')); document.getElementById('customMapSort').value='favorites'; document.getElementById('customMapSort').dispatchEvent(new Event('change'))`);
  assert(await evaluate(`document.querySelectorAll('#customMapList .custom-map-item').length === 1 && document.querySelector('[data-custom-favorite]').classList.contains('is-favorite')`), 'Custom-map tag filter or favorite sorting failed.');
  await evaluate(`document.getElementById('closeCustomMapsButton').click(); document.querySelector('[data-map="0"]').click()`);

  await evaluate(`document.getElementById('startButton').click()`);
  await sleep(3650);
  const before = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
  assert(before.state === 'playing', 'Game did not enter playing state.');
  assert(before.players.length === 1, 'Default single-player run was not created.');
  assert(before.exitTimer === 2, 'Goal hold duration was not changed to 2 seconds.');
  assert(await evaluate(`document.querySelectorAll('#playerChip0 .hp i').length === 5`), 'Health HUD is not segmented into five stacks.');
  assert(await evaluate(`parseFloat(getComputedStyle(document.querySelector('#playerChip0 .hp')).height) >= 10`), 'Health gauge is too small to read.');
  assert(await evaluate(`parseFloat(getComputedStyle(document.querySelector('#playerChip0 .ability')).height) >= 24`), 'Ability gauge is too small to read.');
  assert(await evaluate(`document.getElementById('mobileControls').classList.contains('is-visible')`), 'Mobile control layer was not activated.');

  await call('Emulation.setDeviceMetricsOverride', { width: 780, height: 450, deviceScaleFactor: 1, mobile: true });
  await sleep(100);
  assert(await evaluate(`getComputedStyle(document.getElementById('mobileControls')).display === 'block'`), 'Responsive mobile controls are not visible.');
  assert(await evaluate(`document.getElementById('mobileJump').getBoundingClientRect().width >= 100 && document.getElementById('mobileBoost').getBoundingClientRect().width >= 88`), 'Mobile jump or boost gauge button is too small to read.');
  assert(await evaluate(`getComputedStyle(document.querySelector('#playerChip0 .ability-cooldowns')).display !== 'none'`), 'Mobile ability gauges are hidden.');
  const joystick = await evaluate(`(() => { const r = document.getElementById('joystick').getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2, radius:r.width*.25}; })()`);
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: joystick.x + joystick.radius, y: joystick.y, button: 'left', clickCount: 1 });
  await sleep(120);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).mobileInput.x > .4, 'Mobile joystick input was not registered.');
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: joystick.x + joystick.radius, y: joystick.y, button: 'left', clickCount: 1 });
  await call('Emulation.clearDeviceMetricsOverride');
  await sleep(100);

  await evaluate(`dispatchEvent(new KeyboardEvent('keydown', {code:'KeyD'}))`);
  await sleep(900);
  await evaluate(`dispatchEvent(new KeyboardEvent('keydown', {code:'Space'})); dispatchEvent(new KeyboardEvent('keydown', {code:'ShiftLeft'}))`);
  await sleep(350);
  await evaluate(`dispatchEvent(new KeyboardEvent('keyup', {code:'Space'})); dispatchEvent(new KeyboardEvent('keyup', {code:'ShiftLeft'})); dispatchEvent(new KeyboardEvent('keyup', {code:'KeyD'}))`);
  await sleep(150);
  const after = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
  assert(after.players[0].x > before.players[0].x + 40, 'Inertia movement did not advance the player.');
  assert(after.audio.initialized && after.audio.scene === 'playing' && after.audio.beat > 0 && after.audio.movementTarget > .05, `Adaptive music or movement audio did not react to play (${JSON.stringify(after.audio)}).`);
  assert(after.runTime > before.runTime, 'Run timer did not advance.');
  assert(after.players[0].jumpCooldown > 0, 'Jump cooldown did not activate.');
  assert(after.players[0].boostCooldown > 0, 'Boost cooldown did not activate.');
  assert(after.players[0].jumpCooldownMax === 2, 'Jump cooldown was not set to 2 seconds.');
  assert(after.players[0].boostCooldownMax === 5, 'Boost cooldown was not set to 5 seconds.');
  assert(after.players[0].hp > 0 && !after.players[0].downed, 'Player unexpectedly failed in the start area.');
  const resourceRecovery = await evaluate(`(() => {
    const p=players[0]; p.x=checkpoints[0].x; p.y=checkpoints[0].y; p.vx=p.vy=0; p.previousInput={};
    p.brakeCharges=1; p.brakeRegen=9.95; updatePlayer(p,.06);
    const charged={charges:p.brakeCharges,regen:p.brakeRegen};
    p.hp=20; p.jumpCooldown=1.5; p.boostCooldown=4; p.brakeCharges=0; p.brakeRegen=3; hudTimer=0; updateHud(.1);
    const timerLabel=document.querySelector('#playerChip0 .brake-recharge').textContent;
    setCheckpoint(1);
    return {charged,timerLabel,hp:p.hp,jump:p.jumpCooldown,boost:p.boostCooldown,brakes:p.brakeCharges,regen:p.brakeRegen,checkpointIndex};
  })()`);
  assert(resourceRecovery.charged.charges === 2 && resourceRecovery.charged.regen === 0, 'Brake did not restore exactly one charge after 10 seconds.');
  assert(resourceRecovery.timerLabel.includes('7.0s'), `Brake recharge timer is not visible (${resourceRecovery.timerLabel}).`);
  assert(resourceRecovery.checkpointIndex === 1 && resourceRecovery.hp === 100 && resourceRecovery.jump === 0 && resourceRecovery.boost === 0 && resourceRecovery.brakes === 2 && resourceRecovery.regen === 0, 'First checkpoint arrival did not restore all resources.');

  await evaluate(`dispatchEvent(new KeyboardEvent('keydown', {code:'Escape'}))`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).state === 'paused', 'Pause input failed.');
  await evaluate(`dispatchEvent(new KeyboardEvent('keydown', {code:'Escape'}))`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).state === 'playing', 'Resume input failed.');

  await evaluate(`dispatchEvent(new KeyboardEvent('keydown', {code:'Escape'})); document.getElementById('menuButton').click()`);
  assert((await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`)).state === 'menu', 'Return-to-menu action failed.');
  await evaluate(`localStorage.removeItem('slip-out-extreme-rules-seen-v1'); document.querySelector('[data-mode="extreme"]').click(); document.getElementById('startButton').click()`);
  assert(await evaluate(`document.getElementById('extremeRulesScreen').classList.contains('is-visible') && window.__SLIP_OUT_DEBUG__.snapshot().state === 'menu'`), 'First Extreme start did not stop on the rules notice.');
  await evaluate(`document.getElementById('confirmExtremeRulesButton').click()`);
  assert(await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().state === 'playing' && window.__SLIP_OUT_DEBUG__.snapshot().extremeRulesSeen`), 'Extreme rules confirmation did not start and persist.');
  await evaluate(`returnToMenu()`);
  await evaluate(`document.querySelector('[data-map="4"]').click(); document.querySelector('[data-mode="extreme"]').click(); selectedPlayers=4; startGame()`);
  await sleep(3450);
  const coopBefore = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
  assert(coopBefore.players.length === 4, 'Four-player run was not created.');
  assert(coopBefore.selectedMode === 'extreme', 'Extreme preset was not selected.');
  assert(coopBefore.selectedMap === 4, 'Final course was not selected for the hard-mode test.');
  assert(coopBefore.exitTimer === 2, 'Extreme goal hold duration was not fixed to 2 seconds.');
  await evaluate(`startCountdown=0; ['KeyD','ArrowRight','KeyL','Numpad6'].forEach(code => dispatchEvent(new KeyboardEvent('keydown', {code})))`);
  await sleep(500);
  await evaluate(`['KeyD','ArrowRight','KeyL','Numpad6'].forEach(code => dispatchEvent(new KeyboardEvent('keyup', {code})))`);
  const coopAfter = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
  coopAfter.players.forEach((player, index) => assert(player.x > coopBefore.players[index].x + 2, `P${index + 1} keyboard input failed (${coopBefore.players[index].x.toFixed(1)} -> ${player.x.toFixed(1)}).`));

  await evaluate(`returnToMenu(); selectedMode='normal'; selectedPlayers=2; configureCourse(0); startGame(); startCountdown=0; players[1].lastGroundX=1333; players[1].lastGroundY=777; downPlayer(players[1], 'smoke'); beginReviveChoice(players[1], players[0]); dispatchEvent(new KeyboardEvent('keydown', {code:'KeyI'})); dispatchEvent(new KeyboardEvent('keyup', {code:'KeyI'}))`);
  const checkpointRevive = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
  assert(!checkpointRevive.players[1].downed && checkpointRevive.players[1].reviveChoice === 'checkpoint', 'I checkpoint revive choice failed.');
  await evaluate(`selectedMode='normal'; players[1].lastGroundX=1210; players[1].lastGroundY=920; downPlayer(players[1], 'trap-smoke'); beginReviveChoice(players[1], players[0]); revivePlayer(players[1], players[0], 'core'); updatePlayer(players[1], .2)`);
  const safeCoreRevive = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot().players[1]`);
  assert(!safeCoreRevive.downed && safeCoreRevive.reviveChoice === 'core' && safeCoreRevive.reviveGrace > 2 && await evaluate(`!!surfaceAt(players[1].x, players[1].y)`), 'Core rescue did not relocate away from the trap or survive its protection window.');
  await evaluate(`selectedMode='extreme'; players[1].lastGroundX=1444; players[1].lastGroundY=666; downPlayer(players[1], 'smoke'); beginReviveChoice(players[1], players[0])`);
  const extremeRevive = await evaluate(`window.__SLIP_OUT_DEBUG__.snapshot()`);
  assert(!extremeRevive.players[1].downed && extremeRevive.players[1].reviveChoice === 'start', 'Extreme-mode revive was not fixed to the start point.');
  assert(extremeRevive.players[1].deathCount === 3, 'Per-player death counter did not track all deaths.');
  const healthSafety = await evaluate(`(() => {
    selectedMode='normal'; const p=players[0]; p.downed=false; p.escaped=false; p.hp=100; p.invulnerable=0;
    p.x=1000; p.y=800; damagePlayer(p, 37, 1, 0); const afterHit=p.hp;
    p.invulnerable=0; p.x=checkpoints[0].x; p.y=checkpoints[0].y; damagePlayer(p, 99, 1, 0);
    return {afterHit, afterSafeHit:p.hp, safe:isCheckpointSafe(p.x,p.y)};
  })()`);
  assert(healthSafety.afterHit === 80, 'Damage was not quantized to one 20 HP stack.');
  assert(healthSafety.safe && healthSafety.afterSafeHit === 80, 'Checkpoint safe zone did not block damage.');
  assert(await evaluate(`!document.getElementById('resultMultiplier') && !document.body.textContent.includes('배율') && !('multiplier' in (resultData || {}))`), 'Normal/Extreme score multiplier remains in UI or result data.');
  assert(runtimeErrors.length === 0, `Browser errors: ${runtimeErrors.join(' | ')}`);

  console.log(JSON.stringify({ ok: true, maps: 7, mapInitialization: '7/7', secretTrack: true, tetherCourse: true, customMaps: true, onlineChannelUi: true, adaptiveAudio: true, reviveChoices: ['checkpoint','core','extreme-start'], newHazards: ['wind','shockwave','laser','bumper'], soloMovement: Math.round(after.players[0].x - before.players[0].x), keyRemapping: true, healthStacks: 5, tripleCooldowns: true, mobileControls: true, localCoopPlayers: coopAfter.players.length, extremeMode: coopAfter.selectedMode, browserErrors: 0 }));
} finally {
  try { await call('Browser.close'); } catch {}
  socket.close();
}
