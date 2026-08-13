'use strict';

// SLIP OUT: core layer
const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const $ = (id) => document.getElementById(id);
  const ui = {
    menu: $('menu'), hud: $('hud'), playerHud: $('playerHud'), zone: $('zoneValue'),
    time: $('timeValue'), mode: $('modeValue'), objective: $('objective'),
    center: $('centerMessage'), toast: $('toast'), pause: $('pauseScreen'),
    results: $('resultScreen'), resultEyebrow: $('resultEyebrow'), resultTitle: $('resultTitle'),
    resultSummary: $('resultSummary'), score: $('scoreValue'), resultTime: $('resultTime'),
    resultDeaths: $('resultDeaths'), resultRescues: $('resultRescues'),
    record: $('recordMessage'), sound: $('soundButton'),
    settings: $('settingsScreen'), keyBindings: $('keyBindings'), bindingHint: $('bindingHint'),
    rankings: $('rankings'), mobileControls: $('mobileControls'), joystick: $('joystick'),
    joystickKnob: $('joystickKnob'), rotateHint: document.querySelector('.rotate-hint'),
    reviveChoice: $('reviveChoiceOverlay'), reviveChoicePlayer: $('reviveChoicePlayer'),
    reviveChoiceCountdown: $('reviveChoiceCountdown'),
    mapValue: $('mapValue'), mapDifficulty: $('mapDifficulty'), mapDescription: $('mapDescription'),
    mapBriefName: $('mapBriefName'), mapBriefDescription: $('mapBriefDescription'),
    tutorial: $('tutorialScreen'), tutorialCoach: $('tutorialCoach'),
    extremeRules: $('extremeRulesScreen'), confirmExtremeRules: $('confirmExtremeRulesButton'),
    cancelExtremeRules: $('cancelExtremeRulesButton'), viewTeammate: $('viewTeammateButton')
  };

  const TAU = Math.PI * 2;
  const WORLD = { width: 8600, height: 1600 };
  const PLAYER_COLORS = ['#58f7ff', '#ff5c8d', '#b4ff62', '#bc78ff'];
  const BASE_ZONE_NAMES = ['관성 입문', '타이밍 격벽', '구조 분기', '과속 커브', '붕괴 탈출'];
  const BASE_ZONE_OBJECTIVES = [
    '가속과 선회를 익혀 첫 안전 구역에 도달하세요',
    '회전봉과 개폐 주기를 읽고 통과하세요',
    '위험한 지름길과 안전한 우회로를 선택하세요',
    '가속 장판의 속도를 버리며 급커브를 통과하세요',
    '붕괴 지대를 건너 최종 탈출 장치를 활성화하세요'
  ];
  const DEFAULT_CONTROL_MAPS = [
    { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', boost: 'ShiftLeft', brake: 'KeyE' },
    { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', jump: 'Enter', boost: 'ShiftRight', brake: 'Slash' },
    { up: 'KeyI', down: 'KeyK', left: 'KeyJ', right: 'KeyL', jump: 'KeyU', boost: 'KeyO', brake: 'KeyP' },
    { up: 'Numpad8', down: 'Numpad5', left: 'Numpad4', right: 'Numpad6', jump: 'Numpad7', boost: 'Numpad9', brake: 'Numpad0' }
  ];
  const CONTROL_ACTIONS = ['up', 'down', 'left', 'right', 'jump', 'boost', 'brake'];
  const ACTION_LABELS = { up: '위 / 가속', down: '아래 / 감속', left: '왼쪽 조향', right: '오른쪽 조향', jump: '점프', boost: '부스터', brake: '브레이크' };
  function cloneDefaultControls() { return DEFAULT_CONTROL_MAPS.map(map => ({ ...map })); }
  function loadControlMaps() {
    try {
      const saved = JSON.parse(localStorage.getItem('slip-out-controls-v1'));
      if (!Array.isArray(saved) || saved.length !== 4) return cloneDefaultControls();
      return DEFAULT_CONTROL_MAPS.map((defaults, index) => {
        const candidate = saved[index] || {};
        return Object.fromEntries(CONTROL_ACTIONS.map(action => [action, typeof candidate[action] === 'string' ? candidate[action] : defaults[action]]));
      });
    } catch { return cloneDefaultControls(); }
  }
  let controlMaps = loadControlMaps();
  const isGameplayKey = (code) => code === 'Escape' || controlMaps.some(map => Object.values(map).includes(code));
  const exitDuration = () => 2;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const length = (x, y) => Math.hypot(x, y);
  const normalize = (x, y) => {
    const n = Math.hypot(x, y);
    return n > 0.0001 ? { x: x / n, y: y / n } : { x: 0, y: 0 };
  };
  const pointInRect = (x, y, r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const roundedRect = (x, y, w, h, radius = 16) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(radius, w / 2, h / 2));
  };
  const rgba = (hex, alpha) => {
    const value = hex.replace('#', '');
    const n = parseInt(value.length === 3 ? value.split('').map(c => c + c).join('') : value, 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
  };

  let cssWidth = innerWidth;
  let cssHeight = innerHeight;
  let dpr = 1;
  function resize() {
    cssWidth = innerWidth;
    cssHeight = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
  }
  addEventListener('resize', resize);
  resize();

  class SoundEngine {
    constructor() {
      this.context = null;
      this.enabled = true;
      this.master = null;
      this.sfxBus = null;
      this.musicBus = null;
      this.movementBus = null;
      this.slideFilter = null;
      this.slideGain = null;
      this.engineOsc = null;
      this.engineGain = null;
      this.nextBeat = 0;
      this.beat = 0;
      this.scene = 'silent';
      this.movementTarget = 0;
    }
    init() {
      if (!this.context) {
        this.context = new (window.AudioContext || window.webkitAudioContext)();
        const now = this.context.currentTime;
        this.master = this.context.createGain();
        this.sfxBus = this.context.createGain();
        this.musicBus = this.context.createGain();
        this.movementBus = this.context.createGain();
        const limiter = this.context.createDynamicsCompressor();
        limiter.threshold.value = -18; limiter.knee.value = 12; limiter.ratio.value = 5; limiter.attack.value = .004; limiter.release.value = .18;
        this.master.gain.setValueAtTime(.82, now);
        this.sfxBus.gain.setValueAtTime(1, now);
        this.musicBus.gain.setValueAtTime(0, now);
        this.movementBus.gain.setValueAtTime(0, now);
        this.sfxBus.connect(this.master); this.musicBus.connect(this.master); this.movementBus.connect(this.master);
        this.master.connect(limiter).connect(this.context.destination);
        this.startMovementLayer();
      }
      if (this.context.state === 'suspended') this.context.resume();
    }
    startMovementLayer() {
      const sampleRate = this.context.sampleRate;
      const buffer = this.context.createBuffer(1, sampleRate * 2, sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let index = 0; index < data.length; index++) {
        const white = Math.random() * 2 - 1;
        last = last * .86 + white * .14;
        data[index] = last;
      }
      const slide = this.context.createBufferSource();
      this.slideFilter = this.context.createBiquadFilter();
      this.slideGain = this.context.createGain();
      this.slideFilter.type = 'bandpass'; this.slideFilter.frequency.value = 520; this.slideFilter.Q.value = .75;
      this.slideGain.gain.value = 0;
      slide.buffer = buffer; slide.loop = true;
      slide.connect(this.slideFilter).connect(this.slideGain).connect(this.movementBus); slide.start();
      this.engineOsc = this.context.createOscillator();
      this.engineGain = this.context.createGain();
      this.engineOsc.type = 'triangle'; this.engineOsc.frequency.value = 42; this.engineGain.gain.value = 0;
      this.engineOsc.connect(this.engineGain).connect(this.movementBus); this.engineOsc.start();
    }
    setEnabled(value) {
      this.enabled = value === true;
      if (this.enabled) this.init();
      if (!this.context) return;
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.enabled ? .82 : .0001, now, .04);
    }
    tone(freq, duration = .1, type = 'sine', volume = .035, endFreq = freq) {
      if (!this.enabled) return;
      this.init();
      const now = this.context.currentTime;
      const osc = this.context.createOscillator();
      const gain = this.context.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
      osc.connect(gain).connect(this.sfxBus);
      osc.start(now); osc.stop(now + duration);
    }
    musicTone(freq, when, duration = .22, volume = .018, type = 'triangle') {
      if (!this.enabled || !this.context) return;
      const osc = this.context.createOscillator();
      const gain = this.context.createGain();
      const filter = this.context.createBiquadFilter();
      osc.type = type; osc.frequency.setValueAtTime(Math.max(24, freq), when);
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(this.scene === 'playing' ? 1800 : 950, when);
      gain.gain.setValueAtTime(.0001, when);
      gain.gain.exponentialRampToValueAtTime(volume, when + .025);
      gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
      osc.connect(filter).connect(gain).connect(this.musicBus);
      osc.start(when); osc.stop(when + duration + .03);
    }
    noise(duration = .08, volume = .025) {
      if (!this.enabled) return;
      this.init();
      const count = Math.ceil(this.context.sampleRate * duration);
      const buffer = this.context.createBuffer(1, count, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < count; i++) data[i] = Math.random() * 2 - 1;
      const source = this.context.createBufferSource();
      const filter = this.context.createBiquadFilter();
      const gain = this.context.createGain();
      filter.type = 'highpass'; filter.frequency.value = 500;
      gain.gain.setValueAtTime(volume, this.context.currentTime);
      gain.gain.exponentialRampToValueAtTime(.0001, this.context.currentTime + duration);
      source.buffer = buffer; source.connect(filter).connect(gain).connect(this.sfxBus); source.start();
    }
    update(dt, telemetry = {}) {
      if (!this.context) return;
      const now = this.context.currentTime;
      const scene = telemetry.scene || 'menu';
      const playing = scene === 'playing' && Number(telemetry.countdown || 0) <= 0 && !telemetry.downed;
      const speed = playing ? Math.max(0, Number(telemetry.speed) || 0) : 0;
      const speedRatio = clamp(speed / 760, 0, 1);
      this.movementTarget = speedRatio;
      this.scene = scene;
      const movementLevel = this.enabled && playing ? .18 + speedRatio * .82 : 0;
      const musicLevel = this.enabled ? (scene === 'playing' ? .72 : scene === 'menu' ? .48 : scene === 'results' || scene === 'replay' ? .58 : .24) : 0;
      this.movementBus.gain.setTargetAtTime(movementLevel, now, .08);
      this.musicBus.gain.setTargetAtTime(musicLevel, now, .22);
      this.slideGain.gain.setTargetAtTime(speedRatio * (telemetry.onIce ? .032 : .019), now, .045);
      this.slideFilter.frequency.setTargetAtTime(340 + speedRatio * 2100 + (telemetry.onIce ? 260 : 0), now, .05);
      this.engineGain.gain.setTargetAtTime(speedRatio * .012, now, .06);
      this.engineOsc.frequency.setTargetAtTime(34 + speedRatio * 68, now, .06);
      if (!this.enabled) return;
      const tempo = scene === 'playing' ? (telemetry.mode === 'extreme' ? 138 : telemetry.mode === 'party' ? 124 : 108) : scene === 'results' ? 76 : 68;
      const interval = 60 / tempo / 2;
      if (!this.nextBeat || this.nextBeat < now - 1) this.nextBeat = now + .04;
      const roots = scene === 'playing' ? [55, 65.41, 73.42, 49] : [55, 61.74, 46.25, 51.91];
      while (this.nextBeat < now + .12) {
        const step = this.beat % 16;
        const root = roots[Math.floor(this.beat / 8) % roots.length];
        if (step % 4 === 0) this.musicTone(root, this.nextBeat, interval * 3.2, scene === 'playing' ? .026 : .018, 'sine');
        const scale = telemetry.mode === 'extreme' ? [1, 1.059, 1.189, 1.414, 1.587] : [1, 1.189, 1.335, 1.498, 1.782];
        const note = root * 4 * scale[(step + Math.floor(this.beat / 16)) % scale.length];
        if (scene === 'playing' || step % 2 === 0) this.musicTone(note, this.nextBeat, interval * .82, scene === 'playing' ? .012 + speedRatio * .007 : .009, step % 4 === 0 ? 'triangle' : 'sine');
        if (telemetry.mode === 'party' && scene === 'playing' && step % 4 === 2) this.musicTone(note * 2, this.nextBeat, interval * .35, .008, 'square');
        this.beat += 1; this.nextBeat += interval;
      }
    }
    debug() {
      return { enabled: this.enabled, initialized: !!this.context, scene: this.scene, movementTarget: this.movementTarget, beat: this.beat };
    }
    boost() { this.tone(180, .22, 'sawtooth', .035, 620); }
    jump() { this.tone(380, .1, 'sine', .025, 680); }
    brake() { this.noise(.18, .02); this.tone(150, .15, 'triangle', .018, 80); }
    hit() { this.noise(.1, .045); this.tone(100, .12, 'square', .025, 55); }
    down() { this.tone(280, .32, 'sawtooth', .035, 55); }
    rescue() { this.tone(350, .15, 'sine', .04, 820); setTimeout(() => this.tone(700, .16, 'sine', .03, 980), 70); }
    checkpoint() { [440, 600, 820].forEach((f, i) => setTimeout(() => this.tone(f, .2, 'sine', .025, f * 1.1), i * 80)); }
    win() { [330, 440, 550, 880].forEach((f, i) => setTimeout(() => this.tone(f, .35, 'triangle', .035, f * 1.06), i * 105)); }
  }
  const sound = new SoundEngine();
