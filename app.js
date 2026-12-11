(() => {
  'use strict';

  const STORAGE_KEY = 'rosary54_state_v1';
  const WEEKDAYS_KO = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const MODE_3 = ['joyful', 'sorrowful', 'glorious'];
  const MODE_4 = ['joyful', 'sorrowful', 'glorious', 'luminous'];
  const BEAD_COOLDOWN_MS = 1800;

  let prayerData = null;
  let state = loadState();
  let currentTab = 'today';
  let activeDay = null; // null이면 현재 진행 일차 자동 선택
  let selectedProgressDay = null;
  let toastTimer = null;
  let reminderTimer = null;
  let beadCooldownUntil = 0;
  let beadCooldownTimer = null;
  let justSlidBeadNum = null;
  let audioCtx = null;
  let ambienceNodes = null;
  let ambiencePlaying = false;
  let prayerTimerInterval = null;

  function getMysteryImageUrl(mysteryKey, decadeNum) {
    return `./images/${mysteryKey}-${decadeNum}.jpg`;
  }

  function defaultState() {
    return {
      startDate: null,
      cycleStartedAt: null,
      currentCycle: 1,
      completedCycles: [],
      mysteryMode: '3',
      intentions: [],
      completedDays: {},
      customOfferings: {
        petitionOpening: '',
        petitionClosing: '',
        thanksgivingOpening: '',
        thanksgivingClosing: ''
      },
      fontSize: 'normal',
      beadSound: true,
      weatherMode: 'sunlight',
      preferredSound: 'cathedral',
      reminder: {
        enabled: false,
        time: '21:00',
        lastNotifiedDate: null
      },
      prayerSession: {
        day: 1,
        stepIndex: 0,
        beadCount: 0,
        elapsedSec: 0,
        startedAtMs: null,
        isPaused: false
      }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        currentCycle: typeof parsed.currentCycle === 'number' && parsed.currentCycle >= 1 ? parsed.currentCycle : 1,
        cycleStartedAt: parsed.cycleStartedAt || parsed.startDate || null,
        completedCycles: Array.isArray(parsed.completedCycles) ? parsed.completedCycles : [],
        beadSound: typeof parsed.beadSound === 'boolean' ? parsed.beadSound : true,
        weatherMode: parsed.weatherMode || 'sunlight',
        preferredSound: parsed.preferredSound || 'cathedral',
        customOfferings: { ...base.customOfferings, ...(parsed.customOfferings || {}) },
        reminder: { ...base.reminder, ...(parsed.reminder || {}) },
        prayerSession: { ...base.prayerSession, ...(parsed.prayerSession || {}) },
        completedDays: parsed.completedDays && typeof parsed.completedDays === 'object' ? parsed.completedDays : {},
        intentions: Array.isArray(parsed.intentions) ? parsed.intentions : []
      };
    } catch {
      return defaultState();
    }
  }

  function getAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  // 잔잔한 나무 묵주알 넘기는 소리 + 석조 성당의 은은한 잔향
  function playBeadClickSound() {
    if (!state.beadSound) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;

      const triggerHit = (delaySec, vol) => {
        const now = ctx.currentTime + delaySec;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(510, now);
        osc.frequency.exponentialRampToValueAtTime(205, now + 0.048);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(delaySec > 0 ? 640 : 920, now);

        gain.gain.setValueAtTime(0.0008, now);
        gain.gain.linearRampToValueAtTime(vol, now + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.062);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.068);
      };

      triggerHit(0, 0.11);
      triggerHit(0.095, 0.026);
    } catch {
      // 오디오 미지원 환경 무시
    }
  }

  // 파리 노트르담 대성당의 먼 청동 종소리 (기도 시작·마침 시 은은하게 울림)
  function playCathedralBell() {
    if (!state.beadSound) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const partials = [
        { freq: 196.0, gain: 0.065, decay: 3.8 },
        { freq: 392.0, gain: 0.032, decay: 2.9 },
        { freq: 466.16, gain: 0.018, decay: 2.2 },
        { freq: 587.33, gain: 0.014, decay: 1.9 }
      ];

      partials.forEach(({ freq, gain: peak, decay }) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.035);
        g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + decay + 0.05);
      });
    } catch {
      // 무시
    }
  }

  const WEATHER_OPTIONS = [
    { key: 'sunlight', label: '햇살' },
    { key: 'snow', label: '눈' },
    { key: 'rain', label: '비' },
    { key: 'starlight', label: '별빛' },
    { key: 'clear', label: '끄기' }
  ];

  const SOUND_OPTIONS = [
    { key: 'off', label: '끄기' },
    { key: 'cathedral', label: '성당 울림' },
    { key: 'ocean', label: '파도 소리' },
    { key: 'fireplace', label: '장작 소리' },
    { key: 'rain', label: '빗소리' },
    { key: 'forest', label: '고요한 바람' }
  ];

  let activeAmbientKey = 'off';
  let atmospherePanelOpen = false;

  function createNoiseBuffer(ctx, mode = 'pink') {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (mode === 'brown') {
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
    } else {
      // Pink noise (Voss-McCartney approximation)
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  function stopAmbientSound(silent = false) {
    if (!ambienceNodes) {
      activeAmbientKey = 'off';
      ambiencePlaying = false;
      return;
    }
    try {
      const ctx = getAudioContext();
      const nodes = ambienceNodes;
      ambienceNodes = null;
      ambiencePlaying = false;
      activeAmbientKey = 'off';

      if (nodes.crackleTimer) clearTimeout(nodes.crackleTimer);
      if (ctx && nodes.master) {
        const now = ctx.currentTime;
        nodes.master.gain.cancelScheduledValues(now);
        nodes.master.gain.setValueAtTime(Math.max(0.0001, nodes.master.gain.value), now);
        nodes.master.gain.linearRampToValueAtTime(0.0001, now + 0.65);
        setTimeout(() => {
          (nodes.stoppables || []).forEach((n) => {
            try { n.stop(); } catch {}
          });
        }, 720);
      }
    } catch {
      ambienceNodes = null;
      ambiencePlaying = false;
      activeAmbientKey = 'off';
    }
    if (!silent) {
      syncImmersiveButtons();
    }
  }

  function setAmbientSound(soundKey) {
    if (soundKey === 'off') {
      stopAmbientSound(false);
      showToast('배경 소리를 껐습니다.');
      render();
      return;
    }

    stopAmbientSound(true);
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.connect(ctx.destination);

      const stoppables = [];
      let crackleTimer = null;

      if (soundKey === 'cathedral') {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(420, now);

        const freqs = [130.81, 196.0, 261.63, 293.66];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(f, now);
          og.gain.setValueAtTime(idx < 2 ? 0.32 : 0.16, now);
          osc.connect(og);
          og.connect(filter);
          osc.start(now);
          stoppables.push(osc);
        });

        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.085, now);
        lfoGain.gain.setValueAtTime(95, now);
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start(now);
        stoppables.push(lfo);

        filter.connect(master);
        master.gain.linearRampToValueAtTime(0.038, now + 1.2);
      } else if (soundKey === 'ocean') {
        // 잔잔히 밀려왔다가 빠져나가는 파도 소리
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 'pink');
        src.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(420, now);
        lp.Q.setValueAtTime(0.7, now);

        const waveGain = ctx.createGain();
        waveGain.gain.setValueAtTime(0.55, now);

        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.13, now); // 약 7.7초 주기 파도

        const lfoAmp = ctx.createGain();
        lfoAmp.gain.setValueAtTime(0.38, now);
        lfo.connect(lfoAmp);
        lfoAmp.connect(waveGain.gain);

        const lfoFreq = ctx.createGain();
        lfoFreq.gain.setValueAtTime(260, now);
        lfo.connect(lfoFreq);
        lfoFreq.connect(lp.frequency);

        src.connect(lp);
        lp.connect(waveGain);
        waveGain.connect(master);

        src.start(now);
        lfo.start(now);
        stoppables.push(src, lfo);
        master.gain.linearRampToValueAtTime(0.16, now + 1.3);
      } else if (soundKey === 'fireplace') {
        // 따뜻한 벽난로 장작 타는 소리 (낮은 불길 울림 + 불규칙한 장작 탁탁 소리)
        const rumble = ctx.createBufferSource();
        rumble.buffer = createNoiseBuffer(ctx, 'brown');
        rumble.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(170, now);

        rumble.connect(lp);
        lp.connect(master);
        rumble.start(now);
        stoppables.push(rumble);

        const crackleBuf = createNoiseBuffer(ctx, 'pink');
        const scheduleCrackle = () => {
          if (activeAmbientKey !== 'fireplace') return;
          try {
            const cNow = ctx.currentTime;
            const pop = ctx.createBufferSource();
            pop.buffer = crackleBuf;
            const hp = ctx.createBiquadFilter();
            hp.type = 'bandpass';
            hp.frequency.setValueAtTime(1400 + Math.random() * 2200, cNow);
            hp.Q.setValueAtTime(2.5, cNow);

            const pg = ctx.createGain();
            const peak = 0.14 + Math.random() * 0.24;
            pg.gain.setValueAtTime(0.001, cNow);
            pg.gain.linearRampToValueAtTime(peak, cNow + 0.004);
            pg.gain.exponentialRampToValueAtTime(0.0008, cNow + 0.025 + Math.random() * 0.035);

            pop.connect(hp);
            hp.connect(pg);
            pg.connect(master);
            pop.start(cNow, Math.random() * 3.5, 0.07);
          } catch {}
          crackleTimer = setTimeout(scheduleCrackle, 140 + Math.random() * 560);
          if (ambienceNodes) ambienceNodes.crackleTimer = crackleTimer;
        };
        crackleTimer = setTimeout(scheduleCrackle, 250);
        master.gain.linearRampToValueAtTime(0.14, now + 1.1);
      } else if (soundKey === 'rain') {
        // 창밖으로 잔잔히 내리는 빗소리
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 'pink');
        src.loop = true;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1150, now);
        bp.Q.setValueAtTime(0.55, now);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2600, now);

        src.connect(bp);
        bp.connect(lp);
        lp.connect(master);
        src.start(now);
        stoppables.push(src);
        master.gain.linearRampToValueAtTime(0.13, now + 1.2);
      } else if (soundKey === 'forest') {
        // 고요한 바람 소리
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, 'pink');
        src.loop = true;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(480, now);
        bp.Q.setValueAtTime(1.6, now);

        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.09, now);
        const lfoGain = ctx.createGain();
        lfoGain.gain.setValueAtTime(210, now);
        lfo.connect(lfoGain);
        lfoGain.connect(bp.frequency);

        src.connect(bp);
        bp.connect(master);
        src.start(now);
        lfo.start(now);
        stoppables.push(src, lfo);
        master.gain.linearRampToValueAtTime(0.12, now + 1.3);
      }

      ambienceNodes = { master, stoppables, crackleTimer };
      ambiencePlaying = true;
      activeAmbientKey = soundKey;
      state.preferredSound = soundKey;
      saveState();

      const label = (SOUND_OPTIONS.find((s) => s.key === soundKey) || {}).label || '배경 소리';
      showToast(`${label}를 켰습니다.`);
      syncImmersiveButtons();
      render();
    } catch {
      showToast('이 기기에서는 배경 소리를 재생할 수 없습니다.');
    }
  }

  function toggleCathedralAmbience() {
    if (ambiencePlaying) {
      setAmbientSound('off');
    } else {
      setAmbientSound(state.preferredSound && state.preferredSound !== 'off' ? state.preferredSound : 'cathedral');
    }
  }

  function setWeatherMode(mode) {
    state.weatherMode = mode;
    saveState();
    const opt = WEATHER_OPTIONS.find((w) => w.key === mode);
    showToast(mode === 'clear' ? '날씨 효과를 껐습니다.' : `${opt ? opt.label : ''} 효과를 적용했습니다.`);
    render();
  }

  function detectLocalWeather() {
    if (!navigator.geolocation) {
      showToast('이 기기에서는 위치 확인을 지원하지 않습니다. 원하는 날씨를 직접 선택해 주세요.');
      return;
    }
    showToast('현재 위치의 날씨를 확인하고 있습니다...');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude.toFixed(3);
          const lon = pos.coords.longitude.toFixed(3);
          const res = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,is_day`,
            { cache: 'no-cache' }
          );
          if (!res.ok) throw new Error('응답 오류');
          const data = await res.json();
          const code = data && data.current ? Number(data.current.weather_code) : 0;
          const isDay = data && data.current ? Number(data.current.is_day) : 1;

          let nextMode = 'sunlight';
          let msg = '현재 날씨에 맞춰 햇살 효과를 적용했습니다.';
          if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
            nextMode = 'snow';
            msg = '현재 눈이 내려 눈 효과를 적용했습니다.';
          } else if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99)) {
            nextMode = 'rain';
            msg = '현재 비가 내려 비 효과를 적용했습니다.';
          } else if (isDay === 0) {
            nextMode = 'starlight';
            msg = '현재 밤 시간이라 별빛 효과를 적용했습니다.';
          }

          state.weatherMode = nextMode;
          saveState();
          showToast(msg);
          render();
        } catch {
          showToast('현재 날씨를 불러오지 못했습니다. 원하는 날씨를 직접 선택해 주세요.');
        }
      },
      () => {
        showToast('위치 권한이 없어 날씨를 확인하지 못했습니다. 직접 선택해 주세요.');
      },
      { timeout: 8000 }
    );
  }

  let cathedralSceneMode = 'nave'; // 'nave' | 'chapel'
  let isImmersiveMode = false;

  function applyCathedralScene() {
    const sceneEl = document.getElementById('cathedral-scene');
    if (!sceneEl) return;
    sceneEl.classList.toggle('scene-chapel', cathedralSceneMode === 'chapel');
  }

  function setImmersiveMode(enabled) {
    isImmersiveMode = enabled;
    document.body.classList.toggle('is-immersive', enabled);
    const bar = document.getElementById('immersive-bar');
    if (bar) bar.hidden = !enabled;
    syncImmersiveButtons();
  }

  function syncImmersiveButtons() {
    const immAmb = document.getElementById('btn-imm-ambience');
    if (immAmb) {
      const curLabel = (SOUND_OPTIONS.find((s) => s.key === activeAmbientKey) || {}).label || '배경 소리';
      immAmb.textContent = ambiencePlaying ? `${curLabel} 끄기` : '배경 소리 켜기';
      immAmb.classList.toggle('is-playing', ambiencePlaying);
    }
    const switchBtn = document.getElementById('btn-switch-scene');
    if (switchBtn) {
      switchBtn.textContent = cathedralSceneMode === 'nave' ? '본당 샹들리에 보기' : '제대 성소 보기';
    }
  }

  function toggleCathedralScene() {
    cathedralSceneMode = cathedralSceneMode === 'nave' ? 'chapel' : 'nave';
    applyCathedralScene();
    syncImmersiveButtons();
    showToast(cathedralSceneMode === 'nave' ? '제대 성소 시점으로 전환했습니다.' : '본당 샹들리에 시점으로 전환했습니다.');
  }

  // 30fps GPU 최적화 3D 시차 + 날씨 효과(햇살·눈·비·별빛) Canvas
  function initCathedralAtmosphere() {
    const sceneEl = document.getElementById('cathedral-scene');
    const canvas = document.getElementById('cathedral-canvas');
    if (!sceneEl || !canvas) return;

    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d');

    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;

    if (!reduceMotion) {
      window.addEventListener(
        'mousemove',
        (e) => {
          const nx = (e.clientX / window.innerWidth - 0.5) * 2;
          const ny = (e.clientY / window.innerHeight - 0.5) * 2;
          targetX = -nx * 14;
          targetY = -ny * 9;
        },
        { passive: true }
      );

      window.addEventListener(
        'deviceorientation',
        (e) => {
          if (typeof e.gamma === 'number' && typeof e.beta === 'number') {
            const gx = Math.max(-25, Math.min(25, e.gamma)) / 25;
            const gy = Math.max(-25, Math.min(25, e.beta - 45)) / 25;
            targetX = -gx * 12;
            targetY = -gy * 9;
          }
        },
        { passive: true }
      );
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const isMobile = window.innerWidth < 600;
    const moteCount = isMobile ? 22 : 38;
    const snowCount = isMobile ? 38 : 68;
    const rainCount = isMobile ? 42 : 76;

    const motes = Array.from({ length: moteCount }, (_, i) => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 0.9 + Math.random() * 2.0,
      depth: 0.35 + (i % 5) * 0.14,
      vx: (Math.random() - 0.5) * 0.16,
      vy: -(0.1 + Math.random() * 0.24),
      phase: Math.random() * Math.PI * 2,
      warm: i % 4 !== 0
    }));

    const flakes = Array.from({ length: snowCount }, (_, i) => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 1.4 + Math.random() * 2.8,
      vy: 0.55 + Math.random() * 1.1,
      drift: 0.35 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.42 + (i % 5) * 0.11
    }));

    const drops = Array.from({ length: rainCount }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      len: 14 + Math.random() * 18,
      vy: 7.5 + Math.random() * 5.5,
      vx: -1.4 - Math.random() * 0.8,
      alpha: 0.18 + Math.random() * 0.24
    }));

    let lastFrameTime = 0;

    const drawFrame = (ts) => {
      // 30fps 제한으로 모바일·맥 모두 부드럽고 배터리 절약
      if (ts - lastFrameTime >= 32) {
        lastFrameTime = ts;
        if (!document.hidden) {
          const t = ts * 0.00035;
          const idleX = reduceMotion ? 0 : Math.sin(t * 0.7) * 5;
          const idleY = reduceMotion ? 0 : Math.cos(t * 0.5) * 3.5;
          const scrollShift = Math.min(18, (window.scrollY || 0) * 0.025);

          curX += (targetX + idleX - curX) * 0.06;
          curY += (targetY + idleY - scrollShift - curY) * 0.06;
          sceneEl.style.setProperty('--px', `${curX.toFixed(1)}px`);
          sceneEl.style.setProperty('--py', `${curY.toFixed(1)}px`);

          if (ctx) {
            const w = window.innerWidth;
            const h = window.innerHeight;
            ctx.clearRect(0, 0, w, h);

            const mode = state.weatherMode || 'sunlight';
            if (mode === 'clear') {
              // 효과 끄기
            } else if (mode === 'sunlight') {
              const beams = [
                { x: w * 0.22 + Math.sin(t) * 20, width: w * 0.22, color: 'rgba(255, 226, 158, 0.11)' },
                { x: w * 0.54 + Math.cos(t * 0.8) * 24, width: w * 0.28, color: 'rgba(255, 236, 184, 0.12)' },
                { x: w * 0.8 + Math.sin(t * 1.1 + 1) * 18, width: w * 0.2, color: 'rgba(130, 174, 224, 0.07)' }
              ];

              beams.forEach((b) => {
                const grad = ctx.createLinearGradient(b.x, 0, b.x - w * 0.16, h * 0.9);
                grad.addColorStop(0, b.color);
                grad.addColorStop(0.65, b.color.replace(/0\.\d+\)/, '0.035)'));
                grad.addColorStop(1, 'rgba(255, 235, 190, 0)');
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(b.x - b.width * 0.35, 0);
                ctx.lineTo(b.x + b.width * 0.35, 0);
                ctx.lineTo(b.x - w * 0.16 + b.width * 0.85, h);
                ctx.lineTo(b.x - w * 0.16 - b.width * 0.65, h);
                ctx.closePath();
                ctx.fill();
              });

              if (!reduceMotion) {
                motes.forEach((m) => {
                  m.x += m.vx + Math.sin(t * 2 + m.phase) * 0.14;
                  m.y += m.vy;
                  if (m.y < -10) { m.y = h + 10; m.x = Math.random() * w; }
                  if (m.x < -10) m.x = w + 10;
                  if (m.x > w + 10) m.x = -10;

                  const shimmer = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t * 4.5 + m.phase));
                  ctx.beginPath();
                  ctx.arc(m.x + curX * m.depth * 0.5, m.y + curY * m.depth * 0.5, m.r, 0, Math.PI * 2);
                  ctx.fillStyle = m.warm
                    ? `rgba(255, 236, 180, ${(shimmer * 0.72).toFixed(2)})`
                    : `rgba(220, 236, 255, ${(shimmer * 0.5).toFixed(2)})`;
                  ctx.fill();
                });
              }
            } else if (mode === 'snow') {
              // 고요히 내리는 눈
              flakes.forEach((f) => {
                if (!reduceMotion) {
                  f.y += f.vy;
                  f.x += Math.sin(t * 3 + f.phase) * f.drift;
                  if (f.y > h + 10) { f.y = -10; f.x = Math.random() * w; }
                  if (f.x < -10) f.x = w + 10;
                  if (f.x > w + 10) f.x = -10;
                }
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                ctx.fillStyle = `rgba(255, 253, 248, ${f.alpha.toFixed(2)})`;
                ctx.fill();
              });
            } else if (mode === 'rain') {
              // 잔잔히 내리는 비
              ctx.lineWidth = 1.2;
              ctx.lineCap = 'round';
              drops.forEach((d) => {
                if (!reduceMotion) {
                  d.x += d.vx;
                  d.y += d.vy;
                  if (d.y > h + 20) { d.y = -20; d.x = Math.random() * (w + 80); }
                  if (d.x < -20) d.x = w + 20;
                }
                ctx.strokeStyle = `rgba(226, 238, 250, ${d.alpha.toFixed(2)})`;
                ctx.beginPath();
                ctx.moveTo(d.x, d.y);
                ctx.lineTo(d.x + d.vx * 2.2, d.y + d.len);
                ctx.stroke();
              });
            } else if (mode === 'starlight') {
              // 밤하늘의 고요한 별빛
              ctx.fillStyle = 'rgba(14, 24, 44, 0.22)';
              ctx.fillRect(0, 0, w, h);
              motes.forEach((m) => {
                const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 6 + m.phase));
                ctx.beginPath();
                ctx.arc(m.x, m.y, m.r * 1.15, 0, Math.PI * 2);
                ctx.fillStyle = m.warm
                  ? `rgba(255, 240, 194, ${(twinkle * 0.82).toFixed(2)})`
                  : `rgba(210, 228, 255, ${(twinkle * 0.78).toFixed(2)})`;
                ctx.fill();
              });
            }
          }
        }
      }
      requestAnimationFrame(drawFrame);
    };

    requestAnimationFrame(drawFrame);
  }

  function renderSanctuaryBanner(compact = false) {
    const candles = Array.from({ length: 5 }, () => `
      <span class="votive-candle" aria-hidden="true">
        <span class="candle-flame"></span>
        <span class="candle-wax"></span>
      </span>
    `).join('');

    const curWeatherLabel = (WEATHER_OPTIONS.find((w) => w.key === (state.weatherMode || 'sunlight')) || {}).label || '햇살';
    const curSoundLabel = (SOUND_OPTIONS.find((s) => s.key === activeAmbientKey) || {}).label || '끄기';
    const atmoSummary = activeAmbientKey !== 'off' ? `${curSoundLabel} · ${curWeatherLabel}` : `날씨 · 소리 (${curWeatherLabel})`;

    const weatherChips = WEATHER_OPTIONS.map(
      (w) =>
        `<button type="button" class="atmo-chip ${(state.weatherMode || 'sunlight') === w.key ? 'is-active' : ''}" data-weather="${w.key}">${w.label}</button>`
    ).join('');

    const soundChips = SOUND_OPTIONS.map(
      (s) =>
        `<button type="button" class="atmo-chip ${activeAmbientKey === s.key ? 'is-active' : ''}" data-sound="${s.key}">${s.label}</button>`
    ).join('');

    const panelHtml = atmospherePanelOpen
      ? `
        <section class="atmosphere-panel" aria-label="날씨와 배경 소리 설정">
          <div class="atmosphere-group">
            <div class="atmosphere-label">
              <span>날씨 효과</span>
              <button type="button" id="btn-auto-weather" class="atmo-chip" style="padding:3px 10px; font-size:0.74rem;">현재 날씨 자동</button>
            </div>
            <div class="atmosphere-chips">${weatherChips}</div>
          </div>
          <div class="atmosphere-group">
            <div class="atmosphere-label"><span>배경 소리</span></div>
            <div class="atmosphere-chips">${soundChips}</div>
          </div>
        </section>
      `
      : '';

    return `
      <section class="sanctuary-banner ${compact ? 'is-compact' : ''}">
        <img class="sanctuary-banner-img" src="./images/notre-dame-rose-arch.jpg" alt="파리 노트르담 대성당 내부와 봉헌 촛불" />
        <div class="sanctuary-banner-overlay">
          <div>
            <div class="sanctuary-caption">파리 노트르담 대성당 안에서</div>
            <div class="sanctuary-controls">
              <button type="button" id="btn-toggle-atmo-panel" class="ambience-pill ${atmospherePanelOpen || ambiencePlaying ? 'is-playing' : ''}">
                ${escapeHtml(atmoSummary)}
              </button>
              <button type="button" id="btn-enter-immersive" class="ambience-pill">
                성당 바라보기
              </button>
            </div>
          </div>
          <div class="candle-row" aria-label="봉헌 촛불">${candles}</div>
        </div>
      </section>
      ${panelHtml}
    `;
  }

  function bindSanctuaryControls(container) {
    const panelBtn = document.getElementById('btn-toggle-atmo-panel');
    if (panelBtn) {
      panelBtn.addEventListener('click', () => {
        atmospherePanelOpen = !atmospherePanelOpen;
        render();
      });
    }

    const immBtn = document.getElementById('btn-enter-immersive');
    if (immBtn) {
      immBtn.addEventListener('click', () => setImmersiveMode(true));
    }

    const autoWeatherBtn = document.getElementById('btn-auto-weather');
    if (autoWeatherBtn) {
      autoWeatherBtn.addEventListener('click', detectLocalWeather);
    }

    container.querySelectorAll('[data-weather]').forEach((btn) => {
      btn.addEventListener('click', () => setWeatherMode(btn.dataset.weather));
    });

    container.querySelectorAll('[data-sound]').forEach((btn) => {
      btn.addEventListener('click', () => setAmbientSound(btn.dataset.sound));
    });
  }

  // 기도 타이머 유틸리티 (화면 잠금·탭 전환 후에도 정확한 소요 시간 유지)
  function getSessionElapsedSec(session = state.prayerSession) {
    if (!session) return 0;
    const base = Math.max(0, Number(session.elapsedSec) || 0);
    if (session.startedAtMs && !session.isPaused) {
      const delta = Math.max(0, Math.floor((Date.now() - session.startedAtMs) / 1000));
      return base + delta;
    }
    return base;
  }

  function startPrayerTimer(dayNum) {
    ensurePrayerSession(dayNum);
    const s = state.prayerSession;
    if (!s.startedAtMs && !s.isPaused) {
      s.startedAtMs = Date.now();
      saveState();
    }
  }

  function togglePrayerTimerPause() {
    const s = state.prayerSession;
    if (!s) return;
    if (s.isPaused || !s.startedAtMs) {
      s.startedAtMs = Date.now();
      s.isPaused = false;
      saveState();
      showToast('기도 시간 측정을 이어서 진행합니다.');
    } else {
      s.elapsedSec = getSessionElapsedSec(s);
      s.startedAtMs = null;
      s.isPaused = true;
      saveState();
      showToast('기도 시간을 잠시 멈추었습니다.');
    }
    render();
  }

  function formatClockMMSS(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatKoreanDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec || 0));
    if (sec <= 0) return '';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
    }
    if (m > 0) {
      return s > 0 ? `${m}분 ${s}초` : `${m}분`;
    }
    return `${s}초`;
  }

  function syncLiveTimerDisplay() {
    const el = document.getElementById('prayer-timer-value');
    if (el && currentTab === 'pray') {
      el.textContent = formatClockMMSS(getSessionElapsedSec());
    }
  }

  function startLiveTimerTicker() {
    if (prayerTimerInterval) clearInterval(prayerTimerInterval);
    prayerTimerInterval = setInterval(syncLiveTimerDisplay, 1000);
  }

  function startNextCycle() {
    const finishedCycleNum = state.currentCycle || 1;
    const cycleDurationSec = getCurrentCycleDurationSec();
    const record = {
      cycleNumber: finishedCycleNum,
      startedAt: state.cycleStartedAt || state.startDate || getTodayString(),
      completedAt: new Date().toISOString(),
      totalDays: 54,
      totalDurationSec: cycleDurationSec,
      mysteryMode: state.mysteryMode,
      intentions: state.intentions.map((s) => s.trim()).filter(Boolean)
    };
    state.completedCycles = [record, ...(state.completedCycles || [])];
    state.currentCycle = finishedCycleNum + 1;
    state.cycleStartedAt = getTodayString();
    state.startDate = getTodayString();
    state.completedDays = {};
    state.prayerSession = { day: 1, stepIndex: 0, beadCount: 0, elapsedSec: 0, startedAtMs: null, isPaused: false };
    activeDay = null;
    selectedProgressDay = 1;
    saveState();
    showToast(`제${state.currentCycle}차 54일 묵주기도를 시작합니다.`);
    render();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      showToast('저장 공간이 부족하여 변경 사항을 저장하지 못했습니다.');
    }
  }

  // 날짜 유틸리티 (로컬 자정 기준, 시간대 오차 방지)
  function getTodayString() {
    const now = new Date();
    return formatYMD(now);
  }

  function formatYMD(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseYMD(ymd) {
    if (!ymd || typeof ymd !== 'string') return null;
    const parts = ymd.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDays(ymd, offset) {
    const d = parseYMD(ymd);
    if (!d) return null;
    d.setDate(d.getDate() + offset);
    return d;
  }

  function diffDays(ymdA, ymdB) {
    const a = parseYMD(ymdA);
    const b = parseYMD(ymdB);
    if (!a || !b) return 0;
    const msPerDay = 24 * 60 * 60 * 1000;
    return Math.round((a.getTime() - b.getTime()) / msPerDay);
  }

  function formatKoreanDate(date) {
    if (!date) return '';
    return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일 ${WEEKDAYS_KO[date.getDay()]}`;
  }

  function formatKoreanTime(date) {
    if (!date) return '';
    const h = date.getHours();
    const m = String(date.getMinutes()).padStart(2, '0');
    const period = h < 12 ? '오전' : '오후';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${period} ${h12}시 ${m}분`;
  }

  function formatKoreanDateTime(date) {
    if (!date) return '';
    return `${formatKoreanDate(date)} ${formatKoreanTime(date)}`;
  }

  function formatShortKoreanDate(date) {
    if (!date) return '';
    return `${date.getMonth() + 1}월 ${date.getDate()}일 (${WEEKDAYS_KO[date.getDay()][0]})`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // 54일 진행 계산 (시간·자정 기준이 아닌 완료 기록 기준)
  function getNextUncompletedDay() {
    for (let d = 1; d <= 54; d++) {
      if (!isDayCompleted(d)) return d;
    }
    return 54;
  }

  function isAllCompleted() {
    for (let d = 1; d <= 54; d++) {
      if (!isDayCompleted(d)) return false;
    }
    return true;
  }

  function getViewingDay() {
    if (activeDay !== null && activeDay >= 1 && activeDay <= 54) {
      return activeDay;
    }
    return getNextUncompletedDay();
  }

  function getDayRecord(dayNum) {
    const val = state.completedDays[String(dayNum)];
    if (!val) return null;
    if (typeof val === 'string') {
      const d = new Date(val);
      return {
        completedAt: Number.isNaN(d.getTime()) ? null : d,
        durationSec: null
      };
    }
    if (typeof val === 'object') {
      const d = val.completedAt ? new Date(val.completedAt) : null;
      return {
        completedAt: d && !Number.isNaN(d.getTime()) ? d : null,
        durationSec: typeof val.durationSec === 'number' && val.durationSec > 0 ? val.durationSec : null
      };
    }
    return null;
  }

  function getCompletedDate(dayNum) {
    const rec = getDayRecord(dayNum);
    return rec ? rec.completedAt : null;
  }

  function getCompletedDurationSec(dayNum) {
    const rec = getDayRecord(dayNum);
    return rec ? rec.durationSec : null;
  }

  function getCurrentCycleDurationSec() {
    let total = 0;
    for (let d = 1; d <= 54; d++) {
      const sec = getCompletedDurationSec(d);
      if (sec) total += sec;
    }
    return total;
  }

  function getLifetimeDurationSec() {
    const past = (state.completedCycles || []).reduce((acc, c) => acc + (Number(c.totalDurationSec) || 0), 0);
    return past + getCurrentCycleDurationSec();
  }

  function getDayInfo(dayNum) {
    const clamped = Math.max(1, Math.min(54, dayNum));
    const isPetition = clamped <= 27;
    const phase = isPetition ? 'petition' : 'thanksgiving';
    const phaseLabel = isPetition ? '청원기도' : '감사기도';
    const dayInPhase = isPetition ? clamped : clamped - 27;
    const novenaInPhase = Math.floor((dayInPhase - 1) / 9) + 1;
    const dayInNovena = ((dayInPhase - 1) % 9) + 1;
    const overallNovena = Math.floor((clamped - 1) / 9) + 1;

    const seq = state.mysteryMode === '4' ? MODE_4 : MODE_3;
    const mysteryKey = seq[(clamped - 1) % seq.length];
    const mystery = prayerData.mysteries[mysteryKey];
    const dateObj = state.startDate ? addDays(state.startDate, clamped - 1) : null;
    const completedDate = getCompletedDate(clamped);
    const durationSec = getCompletedDurationSec(clamped);

    return {
      day: clamped,
      phase,
      phaseLabel,
      dayInPhase,
      novenaInPhase,
      dayInNovena,
      overallNovena,
      mysteryKey,
      mystery,
      dateObj,
      completedDate,
      durationSec
    };
  }

  function formatIntentionsText() {
    const list = state.intentions.map((s) => s.trim()).filter(Boolean);
    if (list.length === 0) {
      return '마음속에 품은 지향';
    }
    if (list.length === 1) {
      return `· ${list[0]}`;
    }
    return list.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
  }

  function getOfferingText(phase, kind, mysteryName) {
    const customKey =
      phase === 'petition'
        ? kind === 'opening'
          ? 'petitionOpening'
          : 'petitionClosing'
        : kind === 'opening'
          ? 'thanksgivingOpening'
          : 'thanksgivingClosing';

    const custom = (state.customOfferings[customKey] || '').trim();
    const template = custom || prayerData.offeringTemplates[phase][kind];

    return template
      .replace(/\{지향\}/g, formatIntentionsText())
      .replace(/\{신비\}/g, mysteryName);
  }

  function isDayCompleted(dayNum) {
    return Boolean(state.completedDays[String(dayNum)]);
  }

  function toggleDayCompleted(dayNum, forceValue = null, durationSec = null) {
    const key = String(dayNum);
    const nextVal = forceValue !== null ? forceValue : !isDayCompleted(dayNum);
    if (nextVal) {
      const cleanSec = typeof durationSec === 'number' && durationSec > 0 ? Math.floor(durationSec) : null;
      state.completedDays[key] = {
        completedAt: new Date().toISOString(),
        durationSec: cleanSec
      };
    } else {
      delete state.completedDays[key];
    }
    saveState();
  }

  function getCompletionCounts() {
    let petition = 0;
    let thanks = 0;
    for (let d = 1; d <= 54; d++) {
      if (isDayCompleted(d)) {
        if (d <= 27) petition++;
        else thanks++;
      }
    }
    return { petition, thanks, total: petition + thanks };
  }

  function applyFontSize() {
    document.documentElement.setAttribute('data-font-size', state.fontSize || 'normal');
  }

  function showToast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  // 기도 단계 생성
  function buildPrayerSteps(dayNum) {
    const info = getDayInfo(dayNum);
    const p = prayerData.prayers;
    const isPetition = info.phase === 'petition';
    const steps = [];

    steps.push({
      group: 'intro',
      groupLabel: '시작',
      meta: `${info.day}일차 · ${info.phaseLabel} · 시작 기도`,
      title: p.signOfCross.title,
      body: p.signOfCross.text,
      nextLabel: '봉헌 기도로'
    });

    steps.push({
      group: 'intro',
      groupLabel: '시작',
      meta: `${info.day}일차 · ${info.phaseLabel}`,
      title: prayerData.offeringTemplates[info.phase].openingTitle,
      body: getOfferingText(info.phase, 'opening', info.mystery.name),
      isOffering: true,
      nextLabel: '사도신경으로'
    });

    steps.push({
      group: 'intro',
      groupLabel: '시작',
      meta: '시작 기도',
      title: p.apostlesCreed.title,
      body: p.apostlesCreed.text,
      nextLabel: '주님의 기도로'
    });

    steps.push({
      group: 'intro',
      groupLabel: '시작',
      meta: '시작 기도',
      title: p.lordsPrayer.title,
      body: p.lordsPrayer.text,
      nextLabel: '성모송 3번으로'
    });

    steps.push({
      group: 'intro',
      groupLabel: '시작',
      meta: '시작 기도 · 믿음과 희망과 사랑의 덕을 구하며',
      title: `${p.hailMary.title} (3번)`,
      body: p.hailMary.text,
      beads: 3,
      nextLabel: '영광송으로'
    });

    steps.push({
      group: 'intro',
      groupLabel: '시작',
      meta: '시작 기도',
      title: p.gloryBe.title,
      body: p.gloryBe.text,
      nextLabel: '제1단으로'
    });

    for (let i = 0; i < 5; i++) {
      const decadeNum = i + 1;
      const decadeText = info.mystery.decades[i];
      const banner = `${info.mystery.name} 제${decadeNum}단\n${decadeText}`;

      steps.push({
        group: `d${decadeNum}`,
        groupLabel: `${decadeNum}단`,
        decadeNum,
        decadeBanner: banner,
        meta: `${info.mystery.name} · 제${decadeNum}단`,
        title: p.lordsPrayer.title,
        body: p.lordsPrayer.text,
        nextLabel: '성모송 10번으로'
      });

      steps.push({
        group: `d${decadeNum}`,
        groupLabel: `${decadeNum}단`,
        decadeNum,
        decadeBanner: banner,
        meta: `${info.mystery.name} · 제${decadeNum}단`,
        title: `${p.hailMary.title} (10번)`,
        body: p.hailMary.text,
        beads: 10,
        nextLabel: '영광송과 구원의 기도로'
      });

      steps.push({
        group: `d${decadeNum}`,
        groupLabel: `${decadeNum}단`,
        decadeNum,
        decadeBanner: banner,
        meta: `${info.mystery.name} · 제${decadeNum}단 마침`,
        title: `${p.gloryBe.title} · ${p.fatimaPrayer.title}`,
        body: p.gloryBe.text,
        secondTitle: p.fatimaPrayer.title,
        secondBody: p.fatimaPrayer.text,
        nextLabel: decadeNum < 5 ? `제${decadeNum + 1}단으로` : '마침 기도로'
      });
    }

    steps.push({
      group: 'closing',
      groupLabel: '마침',
      meta: '마침 기도',
      title: p.hailHolyQueen.title,
      body: p.hailHolyQueen.text,
      secondTitle: p.closingCollect.title,
      secondBody: p.closingCollect.text,
      nextLabel: '마침 봉헌 기도로'
    });

    steps.push({
      group: 'closing',
      groupLabel: '마침',
      meta: `${info.day}일차 · ${info.phaseLabel} 마침`,
      title: prayerData.offeringTemplates[info.phase].closingTitle,
      body: getOfferingText(info.phase, 'closing', info.mystery.name),
      secondTitle: p.signOfCross.title,
      secondBody: p.signOfCross.text,
      isOffering: true,
      isFinal: true
    });

    return { info, steps, isPetition };
  }

  function ensurePrayerSession(dayNum) {
    if (!state.prayerSession || state.prayerSession.day !== dayNum) {
      state.prayerSession = {
        day: dayNum,
        stepIndex: 0,
        beadCount: 0,
        elapsedSec: 0,
        startedAtMs: null,
        isPaused: false
      };
      saveState();
    }
  }

  // 렌더링
  function render() {
    const headerDate = document.getElementById('header-date');
    if (headerDate) {
      headerDate.textContent = formatKoreanDate(new Date());
    }

    const bottomNav = document.getElementById('bottom-nav');
    const main = document.getElementById('main-content');
    if (!main || !bottomNav) return;

    if (!state.startDate) {
      bottomNav.style.display = 'none';
      renderOnboarding(main);
      return;
    }

    bottomNav.style.display = 'grid';
    const viewingInfo = getDayInfo(getViewingDay());
    const phaseClass = viewingInfo.phase === 'thanksgiving' ? 'phase-thanks' : '';

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const active = btn.dataset.tab === currentTab;
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('phase-thanks', active && viewingInfo.phase === 'thanksgiving');
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });

    if (currentTab === 'today') {
      renderToday(main, phaseClass);
    } else if (currentTab === 'pray') {
      renderPray(main, phaseClass);
    } else if (currentTab === 'progress') {
      renderProgress(main);
    } else if (currentTab === 'settings') {
      renderSettings(main);
    }
  }

  // 최초 시작 설정 화면
  function renderOnboarding(container) {
    const todayStr = getTodayString();
    container.innerHTML = `
      <section class="card">
        <div class="welcome-hero">
          <div class="badge-row" style="justify-content:center;">
            <span class="badge badge-petition">청원기도 27일</span>
            <span class="badge badge-thanks">감사기도 27일</span>
          </div>
          <h1 class="welcome-title">54일 묵주기도</h1>
          <p class="welcome-desc">
            처음 27일은 간절한 마음으로 청원하며,<br />
            다음 27일은 베풀어 주실 은총에 감사하며<br />
            하루 한 번 차분히 묵주기도를 바치는 여정입니다.
          </p>
        </div>
      </section>

      <form id="onboarding-form" class="card">
        <h2 class="card-title">기도 시작 설정</h2>
        <p class="card-subtitle">모든 내용은 나중에 설정에서 언제든 바꿀 수 있습니다.</p>

        <div class="field">
          <label class="field-label" for="ob-start-date">시작일</label>
          <input id="ob-start-date" class="input" type="date" value="${todayStr}" required />
        </div>

        <div class="field">
          <label class="field-label">신비 순서</label>
          <div class="choice-group" id="ob-mode-group">
            <label class="choice-card is-selected">
              <input type="radio" name="ob-mode" value="3" checked />
              <span>
                <span class="choice-title">전통 3가지 신비 (기본)</span>
                <span class="choice-desc">환희의 신비 → 고통의 신비 → 영광의 신비</span>
              </span>
            </label>
            <label class="choice-card">
              <input type="radio" name="ob-mode" value="4" />
              <span>
                <span class="choice-title">4가지 신비</span>
                <span class="choice-desc">환희의 신비 → 고통의 신비 → 영광의 신비 → 빛의 신비</span>
              </span>
            </label>
          </div>
        </div>

        <div class="field">
          <label class="field-label">기도 지향</label>
          <div id="ob-intentions-wrap">
            <div class="intention-edit-row">
              <input type="text" class="input ob-intention-input" placeholder="예: 가족의 건강과 평화를 위하여" />
            </div>
          </div>
          <button type="button" id="ob-add-intention" class="btn btn-soft btn-small" style="margin-top:4px;">+ 지향 추가</button>
          <p class="field-help">여러 개의 지향을 입력할 수 있으며, 비워 두고 시작하셔도 됩니다.</p>
        </div>

        <button type="submit" class="btn btn-primary btn-full" style="margin-top:8px;">54일 묵주기도 시작하기</button>
      </form>
    `;

    const modeRadios = container.querySelectorAll('input[name="ob-mode"]');
    modeRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        container.querySelectorAll('#ob-mode-group .choice-card').forEach((card) => {
          card.classList.toggle('is-selected', card.querySelector('input').checked);
        });
      });
    });

    document.getElementById('ob-add-intention').addEventListener('click', () => {
      const wrap = document.getElementById('ob-intentions-wrap');
      const row = document.createElement('div');
      row.className = 'intention-edit-row';
      row.innerHTML = `
        <input type="text" class="input ob-intention-input" placeholder="기도 지향을 입력하세요" />
        <button type="button" class="icon-btn" aria-label="삭제">삭제</button>
      `;
      row.querySelector('button').addEventListener('click', () => row.remove());
      wrap.appendChild(row);
      row.querySelector('input').focus();
    });

    document.getElementById('onboarding-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const startDate = document.getElementById('ob-start-date').value;
      if (!startDate) return;
      const mode = container.querySelector('input[name="ob-mode"]:checked').value;
      const intentions = Array.from(container.querySelectorAll('.ob-intention-input'))
        .map((inp) => inp.value.trim())
        .filter(Boolean);

      state.startDate = startDate;
      state.cycleStartedAt = startDate;
      state.currentCycle = 1;
      state.completedCycles = [];
      state.mysteryMode = mode;
      state.intentions = intentions;
      state.completedDays = {};
      state.prayerSession = { day: 1, stepIndex: 0, beadCount: 0 };
      activeDay = null;
      saveState();
      currentTab = 'today';
      showToast('54일 묵주기도가 시작되었습니다.');
      render();
    });
  }

  // 오늘 화면 (시간·자정과 무관하게 완료 기록 기준으로 현재 일차를 표시)
  function renderToday(container, phaseClass) {
    const nextUncompleted = getNextUncompletedDay();
    const allDone = isAllCompleted();
    const viewingDay = getViewingDay();
    const isViewingOtherDay = activeDay !== null && activeDay !== nextUncompleted;
    const info = getDayInfo(viewingDay);
    const completed = isDayCompleted(viewingDay);
    const phaseBadgeClass = info.phase === 'petition' ? 'badge-petition' : 'badge-thanks';
    const counts = getCompletionCounts();
    const hasInProgress =
      state.prayerSession &&
      state.prayerSession.day === viewingDay &&
      (state.prayerSession.stepIndex > 0 || state.prayerSession.beadCount > 0);

    let statusBanner = '';
    if (isViewingOtherDay) {
      statusBanner = `
        <div class="banner">
          <span>${viewingDay}일차 기도를 보고 있습니다.</span>
          <button type="button" id="btn-back-today" class="btn btn-secondary btn-small">현재 일차로</button>
        </div>
      `;
    } else if (allDone) {
      statusBanner = `
        <div class="banner" style="flex-direction:column; align-items:stretch; gap:10px;">
          <span>제${state.currentCycle}차 54일 묵주기도를 모두 마치셨습니다. 새로운 순환을 이어서 시작해 보세요.</span>
          <button type="button" id="btn-today-next-cycle" class="btn btn-primary btn-small ${phaseClass}">제${state.currentCycle + 1}차 54일 기도 이어서 시작하기</button>
        </div>
      `;
    }

    const decadesHtml = info.mystery.decades
      .map(
        (text, idx) => `
          <li class="decade-item">
            <img class="decade-thumb" src="${getMysteryImageUrl(info.mysteryKey, idx + 1)}" alt="${escapeHtml(info.mystery.name)} 제${idx + 1}단" loading="lazy" />
            <div class="decade-content">
              <span class="decade-num">${idx + 1}단</span>
              <span class="decade-text">${escapeHtml(text)}</span>
            </div>
          </li>
        `
      )
      .join('');

    const intentions = state.intentions.map((s) => s.trim()).filter(Boolean);
    const intentionsHtml =
      intentions.length > 0
        ? `<ul class="intention-list">${intentions.map((t) => `<li class="intention-item">${escapeHtml(t)}</li>`).join('')}</ul>`
        : `<p class="card-subtitle" style="margin-bottom:0;">등록된 기도 지향이 없습니다. 설정에서 지향을 적어 둘 수 있습니다.</p>`;

    const startBtnText = completed
      ? '기도 다시 보기'
      : hasInProgress
        ? '이어서 기도하기'
        : '기도 시작하기';

    const completeBtnText = completed
      ? `${viewingDay}일차 완료됨 (눌러서 취소)`
      : `${viewingDay}일차 완료`;

    const durLabel = info.durationSec ? ` · ${formatKoreanDuration(info.durationSec)}` : '';
    const subText = info.completedDate
      ? `완료 시각: ${formatKoreanDateTime(info.completedDate)}${durLabel} · 전체 제${info.overallNovena}구일기도`
      : `완료한 기도 ${counts.total}일 · 전체 제${info.overallNovena}구일기도`;

    container.innerHTML = `
      ${renderSanctuaryBanner(false)}
      ${statusBanner}
      <section class="card">
        <div class="badge-row">
          <span class="badge badge-neutral">제${state.currentCycle}차 여정</span>
          <span class="badge ${phaseBadgeClass}">${info.phaseLabel}</span>
          <span class="badge badge-neutral">제${info.novenaInPhase}구일기도 · ${info.dayInNovena}일째</span>
          ${completed ? '<span class="badge badge-done">완료</span>' : ''}
        </div>
        <h1 class="day-hero">${info.day}일차 <span style="font-size:1rem; font-weight:600; color:var(--text-muted);">/ 54일</span></h1>
        <p class="day-hero-sub">${subText}</p>

        <div class="btn-group">
          <button type="button" id="btn-start-prayer" class="btn btn-primary btn-full ${phaseClass}">
            ${startBtnText}
          </button>
          <button type="button" id="btn-toggle-complete" class="btn ${completed ? 'btn-done' : 'btn-secondary'} btn-full">
            ${completeBtnText}
          </button>
        </div>
      </section>

      <section class="card">
        <div class="badge-row" style="margin-bottom:8px;">
          <span class="badge badge-neutral">${state.mysteryMode === '4' ? '4가지 신비 순서' : '전통 3가지 신비 순서'}</span>
        </div>
        <h2 class="mystery-heading">오늘의 신비: ${escapeHtml(info.mystery.name)}</h2>
        <ol class="decade-list">
          ${decadesHtml}
        </ol>
      </section>

      <section class="card">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:12px;">
          <h2 class="card-title" style="margin:0;">기도 지향</h2>
          <button type="button" id="btn-edit-intentions" class="btn btn-soft btn-small">수정</button>
        </div>
        ${intentionsHtml}
      </section>
    `;

    const backBtn = document.getElementById('btn-back-today');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        activeDay = null;
        render();
      });
    }

    const nextCycleBtn = document.getElementById('btn-today-next-cycle');
    if (nextCycleBtn) {
      nextCycleBtn.addEventListener('click', startNextCycle);
    }

    bindSanctuaryControls(container);

    document.getElementById('btn-start-prayer').addEventListener('click', () => {
      playCathedralBell();
      activeDay = viewingDay;
      startPrayerTimer(viewingDay);
      currentTab = 'pray';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.getElementById('btn-toggle-complete').addEventListener('click', () => {
      const next = !isDayCompleted(viewingDay);
      const elapsed =
        next && state.prayerSession && state.prayerSession.day === viewingDay
          ? getSessionElapsedSec(state.prayerSession)
          : null;
      toggleDayCompleted(viewingDay, next, elapsed);
      if (next) {
        activeDay = null;
        state.prayerSession = {
          day: getNextUncompletedDay(),
          stepIndex: 0,
          beadCount: 0,
          elapsedSec: 0,
          startedAtMs: null,
          isPaused: false
        };
        saveState();
      }
      const durToast = next && elapsed > 0 ? ` · ${formatKoreanDuration(elapsed)}` : '';
      showToast(
        next
          ? `${viewingDay}일차 기도를 완료로 기록했습니다 (${formatKoreanTime(new Date())}${durToast}).`
          : `${viewingDay}일차 완료 표시를 해제했습니다.`
      );
      render();
    });

    document.getElementById('btn-edit-intentions').addEventListener('click', () => {
      currentTab = 'settings';
      render();
    });
  }

  // 기도 안내 화면
  function renderPray(container, phaseClass) {
    const viewingDay = getViewingDay();
    startPrayerTimer(viewingDay);
    const { info, steps } = buildPrayerSteps(viewingDay);
    const session = state.prayerSession;

    if (session.stepIndex < 0) session.stepIndex = 0;
    if (session.stepIndex >= steps.length) session.stepIndex = steps.length - 1;

    const step = steps[session.stepIndex];
    const completed = isDayCompleted(viewingDay);
    const isViewingOtherDay = activeDay !== null && activeDay !== getNextUncompletedDay();

    // 빠른 이동 탭 (시작, 1단~5단, 마침)
    const groups = [
      { key: 'intro', label: '시작' },
      { key: 'd1', label: '1단' },
      { key: 'd2', label: '2단' },
      { key: 'd3', label: '3단' },
      { key: 'd4', label: '4단' },
      { key: 'd5', label: '5단' },
      { key: 'closing', label: '마침' }
    ];

    const groupFirstIdx = {};
    steps.forEach((s, idx) => {
      if (groupFirstIdx[s.group] === undefined) groupFirstIdx[s.group] = idx;
    });

    const pillsHtml = groups
      .map((g) => {
        const isCurrent = step.group === g.key;
        const isPassed = groupFirstIdx[g.key] < groupFirstIdx[step.group];
        return `<button type="button" class="step-pill ${isCurrent ? `is-current ${phaseClass}` : ''} ${isPassed ? 'is-passed' : ''}" data-group="${g.key}">${g.label}</button>`;
      })
      .join('');

    // 입체 묵주알 줄 & 연속 터치 방지 HTML
    let beadsHtml = '';
    if (step.beads) {
      const total = step.beads;
      const doneCount = Math.max(0, Math.min(total, session.beadCount || 0));
      const doneBeads = [];
      const todoBeads = [];

      for (let i = 1; i <= total; i++) {
        if (i <= doneCount) {
          const slidClass = i === justSlidBeadNum ? 'just-slid' : '';
          doneBeads.push(
            `<button type="button" class="rosary-bead is-done ${phaseClass} ${slidClass}" data-bead="${i}" aria-label="${i}번째 구슬 완료">${i}</button>`
          );
        } else {
          const isCurrent = i === doneCount + 1;
          todoBeads.push(
            `<button type="button" class="rosary-bead ${isCurrent ? 'is-current' : ''}" data-bead="${i}" aria-label="${i}번째 구슬">${i}</button>`
          );
        }
      }

      const nowMs = Date.now();
      const remainingCooldown = Math.max(0, beadCooldownUntil - nowMs);
      const isCooling = remainingCooldown > 0;
      const readyLabel =
        doneCount < total
          ? `성모송 ${doneCount + 1}번째 구슬 넘기기 (${doneCount} / ${total})`
          : `모두 바쳤습니다 · 다음으로`;

      beadsHtml = `
        <div class="bead-section">
          <div class="bead-count-label">묵주알 <strong>${doneCount} / ${total}</strong></div>
          <div class="rosary-strand" aria-label="묵주알 진행 상태">
            <div class="rosary-group rosary-group-done">${doneBeads.join('')}</div>
            <div class="rosary-gap" aria-hidden="true"></div>
            <div class="rosary-group rosary-group-todo">${todoBeads.join('')}</div>
          </div>
          <p class="field-help" style="margin:4px 0 14px;">한 번 바칠 때마다 구슬이나 아래 버튼을 눌러 묵주알을 넘기세요.</p>
          <button type="button" id="btn-bead-tap" class="btn btn-primary bead-tap-btn ${phaseClass} ${isCooling ? 'is-cooling' : ''}" style="--cooldown-ms:${remainingCooldown || BEAD_COOLDOWN_MS}ms;" data-ready-label="${escapeHtml(readyLabel)}">
            <span class="cooldown-fill" aria-hidden="true"></span>
            <span class="bead-tap-label">${isCooling ? '잠시 후 다음 구슬을 넘길 수 있습니다' : readyLabel}</span>
          </button>
          ${
            doneCount > 0
              ? '<div class="bead-sub-actions"><button type="button" id="btn-bead-undo" class="btn btn-soft btn-small">한 알 되돌리기</button></div>'
              : ''
          }
        </div>
      `;
    }

    const mysteryFigureHtml = step.decadeNum
      ? `
        <figure class="mystery-figure">
          <img class="mystery-img" src="${getMysteryImageUrl(info.mysteryKey, step.decadeNum)}" alt="${escapeHtml(info.mystery.name)} 제${step.decadeNum}단" />
        </figure>
      `
      : '';

    const secondPrayerHtml = step.secondBody
      ? `
        <hr class="prayer-divider" />
        <h3 class="prayer-title" style="font-size:1.15rem;">${escapeHtml(step.secondTitle)}</h3>
        <p class="prayer-body">${escapeHtml(step.secondBody)}</p>
      `
      : '';

    const offeringNoteHtml = step.isOffering
      ? `
        <div class="prayer-note">
          ${escapeHtml(prayerData.offeringTemplates.notice)}
          <div style="margin-top:8px;">
            <button type="button" id="btn-go-edit-offering" class="btn btn-secondary btn-small">봉헌 기도문 수정하기</button>
          </div>
        </div>
      `
      : '';

    const finalActionHtml = step.isFinal
      ? `
        <div class="btn-group" style="margin-top:16px;">
          <button type="button" id="btn-finish-day" class="btn btn-primary btn-full ${phaseClass}">
            ${completed ? (isViewingOtherDay ? `${viewingDay}일차 완료됨` : '오늘 완료됨') : isViewingOtherDay ? `${viewingDay}일차 완료` : '오늘 완료'}
          </button>
          <button type="button" id="btn-restart-prayer" class="btn btn-soft btn-full">처음부터 다시 기도하기</button>
        </div>
      `
      : '';

    const navControlsHtml = !step.isFinal
      ? `
        <div class="prayer-controls">
          <button type="button" id="btn-step-prev" class="btn btn-secondary btn-prev" ${session.stepIndex === 0 ? 'disabled' : ''}>이전</button>
          <button type="button" id="btn-step-next" class="btn ${step.beads ? 'btn-secondary' : `btn-primary ${phaseClass}`} btn-next">
            ${escapeHtml(step.nextLabel || '다음')}
          </button>
        </div>
      `
      : `
        <div class="prayer-controls">
          <button type="button" id="btn-step-prev" class="btn btn-secondary btn-full">이전 단계로</button>
        </div>
      `;

    const timerPaused = Boolean(session.isPaused);
    const timerFormatted = formatClockMMSS(getSessionElapsedSec(session));

    container.innerHTML = `
      ${renderSanctuaryBanner(true)}
      <div class="prayer-timer-bar" aria-label="기도 시간 타이머">
        <div class="prayer-timer-info">
          <span class="prayer-timer-dot ${timerPaused ? 'is-paused' : ''}" aria-hidden="true"></span>
          <span>기도 시간</span>
          <span id="prayer-timer-value" class="prayer-timer-value">${timerFormatted}</span>
        </div>
        <button type="button" id="btn-timer-toggle" class="btn btn-soft btn-small" style="min-height:34px; padding:5px 12px;">
          ${timerPaused ? '계속' : '일시 정지'}
        </button>
      </div>
      ${
        isViewingOtherDay
          ? `<div class="banner"><span>${viewingDay}일차 기도를 바치고 있습니다.</span><button type="button" id="btn-pray-back-today" class="btn btn-secondary btn-small">오늘로</button></div>`
          : ''
      }
      <div class="step-pills" role="tablist" aria-label="기도 구간">${pillsHtml}</div>

      <article class="card prayer-card">
        <div class="prayer-meta">${escapeHtml(step.meta)}</div>
        ${mysteryFigureHtml}
        ${
          step.decadeBanner
            ? `<div class="prayer-decade-banner ${phaseClass}">${escapeHtml(step.decadeBanner).replace(/\n/g, '<br />')}</div>`
            : ''
        }
        <h2 class="prayer-title">${escapeHtml(step.title)}</h2>
        ${offeringNoteHtml}
        <p class="prayer-body">${escapeHtml(step.body)}</p>
        ${secondPrayerHtml}
        ${beadsHtml}
        ${finalActionHtml}
        ${navControlsHtml}
      </article>
    `;

    // 이벤트 연결
    bindSanctuaryControls(container);

    const timerToggleBtn = document.getElementById('btn-timer-toggle');
    if (timerToggleBtn) {
      timerToggleBtn.addEventListener('click', togglePrayerTimerPause);
    }

    const backBtn = document.getElementById('btn-pray-back-today');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        activeDay = null;
        render();
      });
    }

    container.querySelectorAll('.step-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const targetIdx = groupFirstIdx[pill.dataset.group];
        if (targetIdx !== undefined) {
          state.prayerSession.stepIndex = targetIdx;
          state.prayerSession.beadCount = 0;
          saveState();
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });

    const editOfferingBtn = document.getElementById('btn-go-edit-offering');
    if (editOfferingBtn) {
      editOfferingBtn.addEventListener('click', () => {
        currentTab = 'settings';
        render();
        setTimeout(() => {
          const acc = document.getElementById('offering-accordion');
          if (acc) {
            acc.open = true;
            acc.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 60);
      });
    }

    const advanceStep = () => {
      if (state.prayerSession.stepIndex < steps.length - 1) {
        state.prayerSession.stepIndex += 1;
        state.prayerSession.beadCount = 0;
        saveState();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };

    const triggerBeadAdvance = () => {
      if (!step.beads) return;
      const nowMs = Date.now();
      if (nowMs < beadCooldownUntil) {
        showToast('실수 방지를 위해 잠시 후 눌러 주세요.');
        return;
      }

      playBeadClickSound();
      if (navigator.vibrate) {
        try {
          navigator.vibrate(18);
        } catch {
          // 무시
        }
      }

      const current = state.prayerSession.beadCount || 0;
      if (current + 1 < step.beads) {
        justSlidBeadNum = current + 1;
        state.prayerSession.beadCount = current + 1;
        beadCooldownUntil = Date.now() + BEAD_COOLDOWN_MS;
        saveState();
        render();
      } else {
        // 마지막 구슬을 넘기면 자동으로 다음 단계로 이동
        justSlidBeadNum = null;
        beadCooldownUntil = 0;
        state.prayerSession.beadCount = step.beads;
        advanceStep();
      }
    };

    const beadTapBtn = document.getElementById('btn-bead-tap');
    if (beadTapBtn && step.beads) {
      beadTapBtn.addEventListener('click', triggerBeadAdvance);

      clearTimeout(beadCooldownTimer);
      const rem = beadCooldownUntil - Date.now();
      if (rem > 0) {
        beadCooldownTimer = setTimeout(() => {
          const btn = document.getElementById('btn-bead-tap');
          if (btn) {
            btn.classList.remove('is-cooling');
            const lbl = btn.querySelector('.bead-tap-label');
            if (lbl) lbl.textContent = btn.dataset.readyLabel || '';
          }
        }, rem);
      }
    }

    const beadUndoBtn = document.getElementById('btn-bead-undo');
    if (beadUndoBtn) {
      beadUndoBtn.addEventListener('click', () => {
        const cur = state.prayerSession.beadCount || 0;
        if (cur > 0) {
          justSlidBeadNum = null;
          beadCooldownUntil = 0;
          state.prayerSession.beadCount = cur - 1;
          saveState();
          render();
        }
      });
    }

    container.querySelectorAll('.rosary-bead').forEach((b) => {
      b.addEventListener('click', () => {
        const n = Number(b.dataset.bead);
        const cur = state.prayerSession.beadCount || 0;
        if (n === cur + 1) {
          triggerBeadAdvance();
        } else {
          justSlidBeadNum = null;
          beadCooldownUntil = 0;
          state.prayerSession.beadCount = n;
          saveState();
          render();
        }
      });
    });

    justSlidBeadNum = null;

    const prevBtn = document.getElementById('btn-step-prev');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (state.prayerSession.stepIndex > 0) {
          state.prayerSession.stepIndex -= 1;
          state.prayerSession.beadCount = 0;
          saveState();
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }

    const nextBtn = document.getElementById('btn-step-next');
    if (nextBtn) {
      nextBtn.addEventListener('click', advanceStep);
    }

    const finishBtn = document.getElementById('btn-finish-day');
    if (finishBtn) {
      finishBtn.addEventListener('click', () => {
        playCathedralBell();
        const elapsedSec = getSessionElapsedSec(state.prayerSession);
        toggleDayCompleted(viewingDay, true, elapsedSec);
        activeDay = null;
        state.prayerSession = {
          day: getNextUncompletedDay(),
          stepIndex: 0,
          beadCount: 0,
          elapsedSec: 0,
          startedAtMs: null,
          isPaused: false
        };
        saveState();
        const durStr = elapsedSec > 0 ? ` · ${formatKoreanDuration(elapsedSec)}` : '';
        showToast(`${viewingDay}일차 묵주기도를 완료했습니다 (${formatKoreanTime(new Date())}${durStr}).`);
        currentTab = 'progress';
        selectedProgressDay = viewingDay;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    const restartBtn = document.getElementById('btn-restart-prayer');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        state.prayerSession = {
          day: viewingDay,
          stepIndex: 0,
          beadCount: 0,
          elapsedSec: 0,
          startedAtMs: Date.now(),
          isPaused: false
        };
        saveState();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
  }

  // 54일 기록 화면
  function renderProgress(container) {
    const counts = getCompletionCounts();
    const nextDay = getNextUncompletedDay();
    const allDone = isAllCompleted();
    const defaultSel = selectedProgressDay || nextDay;

    const buildPhaseRows = (startDay, phaseKey) => {
      let html = '';
      for (let n = 0; n < 3; n++) {
        const rowStart = startDay + n * 9;
        const cells = [];
        for (let offset = 0; offset < 9; offset++) {
          const d = rowStart + offset;
          const done = isDayCompleted(d);
          const isCurrentNext = !allDone && d === nextDay;
          const isSelected = d === defaultSel;

          const classes = ['day-cell', phaseKey];
          if (done) classes.push('is-completed');
          else classes.push('is-no-record');

          if (isCurrentNext) classes.push('is-today');
          if (isSelected) classes.push('is-selected');

          cells.push(
            `<button type="button" class="${classes.join(' ')}" data-day="${d}" aria-label="${d}일차 ${done ? '완료' : '기록 없음'}">${d}</button>`
          );
        }
        html += `
          <div class="novena-row-wrap">
            <div class="novena-row-label">제${n + 1}구일기도 (${rowStart}일 ~ ${rowStart + 8}일)</div>
            <div class="days-row">${cells.join('')}</div>
          </div>
        `;
      }
      return html;
    };

    const selInfo = getDayInfo(defaultSel);
    const selDone = isDayCompleted(defaultSel);
    const selIsCurrentNext = !allDone && defaultSel === nextDay;

    let selStatusText = '기록 없음';
    if (selDone) selStatusText = '완료';
    else if (selIsCurrentNext) selStatusText = '다음 기도';

    const selDurText = selInfo.durationSec ? ` · 소요 시간: ${formatKoreanDuration(selInfo.durationSec)}` : '';
    const selSubtitle = selDone && selInfo.completedDate
      ? `기도 시각: ${formatKoreanDateTime(selInfo.completedDate)}${selDurText}`
      : '기도를 마친 뒤 날짜, 시각, 소요 시간이 함께 기록됩니다.';

    const completedCyclesList = state.completedCycles || [];
    const lifetimeDays = completedCyclesList.length * 54 + counts.total;
    const lifetimeDurationSec = getLifetimeDurationSec();
    const lifetimeDurationText = lifetimeDurationSec > 0 ? formatKoreanDuration(lifetimeDurationSec) : '0분';

    const cycleHistoryHtml =
      completedCyclesList.length > 0
        ? `<ul class="cycle-history-list">${completedCyclesList
            .map((c) => {
              const startObj = parseYMD(c.startedAt);
              const endObj = c.completedAt ? new Date(c.completedAt) : null;
              const dateRange = `${startObj ? formatKoreanDate(startObj) : c.startedAt} ~ ${endObj && !Number.isNaN(endObj.getTime()) ? formatKoreanDate(endObj) : ''}`;
              const durBadge = c.totalDurationSec > 0 ? ` · 총 ${formatKoreanDuration(c.totalDurationSec)}` : '';
              const intText = Array.isArray(c.intentions) && c.intentions.length > 0
                ? `<div class="cycle-history-intentions">지향: ${escapeHtml(c.intentions.join(' · '))}</div>`
                : '';
              return `
                <li class="cycle-history-item">
                  <div class="cycle-history-top">
                    <span class="cycle-history-title">제${c.cycleNumber}차 54일 묵주기도</span>
                    <span class="badge badge-done">54일 완료</span>
                  </div>
                  <div class="cycle-history-dates">${escapeHtml(dateRange)}${escapeHtml(durBadge)}</div>
                  ${intText}
                </li>
              `;
            })
            .join('')}</ul>`
        : `<p class="card-subtitle" style="margin-bottom:0;">54일을 모두 마치면 이곳에 완료한 순환 여정이 차곡차곡 기록됩니다.</p>`;

    container.innerHTML = `
      <section class="card">
        <h2 class="card-title">누적 순환 기록</h2>
        <div class="summary-grid" style="margin-bottom:10px;">
          <div class="summary-box">
            <div class="summary-label">현재 여정</div>
            <div class="summary-value">제${state.currentCycle}차</div>
          </div>
          <div class="summary-box">
            <div class="summary-label">완료한 순환</div>
            <div class="summary-value" style="color:var(--gold);">${completedCyclesList.length}회</div>
          </div>
          <div class="summary-box">
            <div class="summary-label">누적 기도</div>
            <div class="summary-value">${lifetimeDays}일</div>
          </div>
        </div>
        <div class="summary-box" style="margin-bottom:0;">
          <div class="summary-label">누적 기도 시간</div>
          <div class="summary-value">${escapeHtml(lifetimeDurationText)}</div>
        </div>
        ${
          allDone
            ? `<button type="button" id="btn-progress-next-cycle" class="btn btn-primary btn-full phase-thanks" style="margin-top:14px;">제${state.currentCycle + 1}차 54일 기도 이어서 시작하기</button>`
            : ''
        }
      </section>

      <section class="card">
        <h2 class="card-title">제${state.currentCycle}차 · 54일 진행 현황</h2>
        <div class="summary-grid">
          <div class="summary-box">
            <div class="summary-label">이번 순환</div>
            <div class="summary-value">${counts.total} / 54</div>
          </div>
          <div class="summary-box">
            <div class="summary-label">청원기도</div>
            <div class="summary-value" style="color:var(--petition-dark);">${counts.petition} / 27</div>
          </div>
          <div class="summary-box">
            <div class="summary-label">감사기도</div>
            <div class="summary-value" style="color:var(--thanks-dark);">${counts.thanks} / 27</div>
          </div>
        </div>

        <div class="phase-section-header">
          <h3 class="phase-section-title petition">청원기도 (1일 ~ 27일)</h3>
        </div>
        ${buildPhaseRows(1, 'petition')}

        <div class="phase-section-header" style="margin-top:22px;">
          <h3 class="phase-section-title thanks">감사기도 (28일 ~ 54일)</h3>
        </div>
        ${buildPhaseRows(28, 'thanks')}

        <div class="legend-row">
          <span class="legend-item"><span class="legend-dot petition"></span>청원 완료</span>
          <span class="legend-item"><span class="legend-dot thanks"></span>감사 완료</span>
          <span class="legend-item"><span class="legend-dot no-record"></span>기록 없음</span>
          <span class="legend-item"><span class="legend-dot today"></span>다음 기도</span>
        </div>
      </section>

      <section class="card" id="day-detail-card">
        <div class="badge-row">
          <span class="badge ${selInfo.phase === 'petition' ? 'badge-petition' : 'badge-thanks'}">${selInfo.phaseLabel}</span>
          <span class="badge badge-neutral">제${selInfo.novenaInPhase}구일기도 · ${selInfo.dayInNovena}일째</span>
          <span class="badge ${selDone ? 'badge-done' : 'badge-neutral'}">${selStatusText}</span>
        </div>
        <h3 class="card-title" style="margin-bottom:4px;">${selInfo.day}일차 · ${escapeHtml(selInfo.mystery.name)}</h3>
        <p class="card-subtitle">${selSubtitle}</p>
        <div class="btn-row">
          <button type="button" id="btn-detail-toggle" class="btn ${selDone ? 'btn-done' : 'btn-primary'} ${selInfo.phase === 'thanksgiving' && !selDone ? 'phase-thanks' : ''}" style="flex:1;">
            ${selDone ? '완료 표시 해제' : '완료로 표시'}
          </button>
          <button type="button" id="btn-detail-pray" class="btn btn-secondary" style="flex:1;">
            이 날의 기도 하기
          </button>
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">완료한 54일 여정 기록</h2>
        ${cycleHistoryHtml}
      </section>
    `;

    const progressNextCycleBtn = document.getElementById('btn-progress-next-cycle');
    if (progressNextCycleBtn) {
      progressNextCycleBtn.addEventListener('click', startNextCycle);
    }

    container.querySelectorAll('.day-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        selectedProgressDay = Number(cell.dataset.day);
        render();
      });
    });

    document.getElementById('btn-detail-toggle').addEventListener('click', () => {
      const next = !isDayCompleted(defaultSel);
      toggleDayCompleted(defaultSel, next);
      showToast(
        next
          ? `${defaultSel}일차를 완료로 기록했습니다 (${formatKoreanTime(new Date())}).`
          : `${defaultSel}일차 기록을 해제했습니다.`
      );
      render();
    });

    document.getElementById('btn-detail-pray').addEventListener('click', () => {
      activeDay = defaultSel;
      ensurePrayerSession(defaultSel);
      currentTab = 'pray';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // 설정 화면
  function renderSettings(container) {
    const notifSupported = typeof window !== 'undefined' && 'Notification' in window;
    const notifPerm = notifSupported ? Notification.permission : 'unsupported';

    let notifHint = '';
    if (!notifSupported) {
      notifHint = '이 기기나 브라우저에서는 알림 기능을 지원하지 않습니다. 아래 달력 파일 내보내기를 이용해 주세요.';
    } else if (notifPerm === 'denied') {
      notifHint = '브라우저에서 알림 권한이 차단되어 있습니다. 기기 설정에서 허용하거나 달력 파일 내보내기를 이용해 주세요.';
    } else {
      notifHint = '브라우저 알림은 앱이 열려 있을 때 동작합니다. 아이폰·아이패드·맥에서 확실히 알림을 받으려면 아래 달력 파일 내보내기를 함께 추천합니다.';
    }

    const intentions = state.intentions.length > 0 ? state.intentions : [''];
    const intentionsRowsHtml = intentions
      .map(
        (val, idx) => `
        <div class="intention-edit-row" data-index="${idx}">
          <input type="text" class="input setting-intention-input" value="${escapeHtml(val)}" placeholder="기도 지향을 입력하세요" />
          <button type="button" class="icon-btn btn-remove-intention" aria-label="삭제">삭제</button>
        </div>
      `
      )
      .join('');

    const tpl = prayerData.offeringTemplates;
    const valPetOpen = state.customOfferings.petitionOpening || tpl.petition.opening;
    const valPetClose = state.customOfferings.petitionClosing || tpl.petition.closing;
    const valThkOpen = state.customOfferings.thanksgivingOpening || tpl.thanksgiving.opening;
    const valThkClose = state.customOfferings.thanksgivingClosing || tpl.thanksgiving.closing;

    container.innerHTML = `
      <section class="card">
        <h2 class="card-title">기도 기본 설정</h2>

        <div class="field">
          <label class="field-label" for="set-start-date">시작일</label>
          <input id="set-start-date" class="input" type="date" value="${escapeHtml(state.startDate || getTodayString())}" />
        </div>

        <div class="field">
          <label class="field-label">신비 순서</label>
          <div class="choice-group" id="set-mode-group">
            <label class="choice-card ${state.mysteryMode === '3' ? 'is-selected' : ''}">
              <input type="radio" name="set-mode" value="3" ${state.mysteryMode === '3' ? 'checked' : ''} />
              <span>
                <span class="choice-title">전통 3가지 신비 (기본)</span>
                <span class="choice-desc">환희의 신비 → 고통의 신비 → 영광의 신비</span>
              </span>
            </label>
            <label class="choice-card ${state.mysteryMode === '4' ? 'is-selected' : ''}">
              <input type="radio" name="set-mode" value="4" ${state.mysteryMode === '4' ? 'checked' : ''} />
              <span>
                <span class="choice-title">4가지 신비</span>
                <span class="choice-desc">환희의 신비 → 고통의 신비 → 영광의 신비 → 빛의 신비</span>
              </span>
            </label>
          </div>
        </div>

        <div class="field">
          <label class="field-label">글자 크기</label>
          <div class="segment-group">
            <button type="button" class="segment-btn ${state.fontSize === 'normal' ? 'is-active' : ''}" data-fontsize="normal">보통</button>
            <button type="button" class="segment-btn ${state.fontSize === 'large' ? 'is-active' : ''}" data-fontsize="large">크게</button>
            <button type="button" class="segment-btn ${state.fontSize === 'xlarge' ? 'is-active' : ''}" data-fontsize="xlarge">아주 크게</button>
          </div>
        </div>

        <div class="toggle-row" style="margin-top:8px;">
          <div>
            <div style="font-weight:700; font-size:0.94rem;">묵주알 소리</div>
            <div class="field-help" style="margin-top:2px;">묵주알을 넘길 때 잔잔한 나무 구슬 소리를 들려줍니다.</div>
          </div>
          <label class="switch" aria-label="묵주알 소리">
            <input id="set-bead-sound" type="checkbox" ${state.beadSound ? 'checked' : ''} />
            <span class="slider"></span>
          </label>
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">기도 지향</h2>
        <p class="card-subtitle">입력한 지향은 매일의 봉헌 기도문에 자동으로 들어갑니다.</p>
        <div id="set-intentions-wrap">${intentionsRowsHtml}</div>
        <div class="btn-row" style="margin-top:10px;">
          <button type="button" id="set-add-intention" class="btn btn-soft btn-small">+ 지향 추가</button>
          <button type="button" id="set-save-intentions" class="btn btn-primary btn-small">지향 저장</button>
        </div>
      </section>

      <section class="card">
        <details id="offering-accordion" class="accordion">
          <summary>봉헌 기도문 편집</summary>
          <div class="accordion-body">
            <p class="prayer-note" style="margin-top:0;">
              ${escapeHtml(tpl.notice)}<br />
              문장 안에 <strong>{지향}</strong>과 <strong>{신비}</strong>를 넣으면 기도 지향과 오늘의 신비가 자동으로 채워집니다.
            </p>
            <div class="field">
              <label class="field-label" for="off-pet-open">청원기도 시작 봉헌 기도</label>
              <textarea id="off-pet-open" class="textarea">${escapeHtml(valPetOpen)}</textarea>
            </div>
            <div class="field">
              <label class="field-label" for="off-pet-close">청원기도 마침 봉헌 기도</label>
              <textarea id="off-pet-close" class="textarea">${escapeHtml(valPetClose)}</textarea>
            </div>
            <div class="field">
              <label class="field-label" for="off-thk-open">감사기도 시작 봉헌 기도</label>
              <textarea id="off-thk-open" class="textarea">${escapeHtml(valThkOpen)}</textarea>
            </div>
            <div class="field">
              <label class="field-label" for="off-thk-close">감사기도 마침 봉헌 기도</label>
              <textarea id="off-thk-close" class="textarea">${escapeHtml(valThkClose)}</textarea>
            </div>
            <div class="btn-row">
              <button type="button" id="btn-save-offerings" class="btn btn-primary btn-small" style="flex:1;">기도문 저장</button>
              <button type="button" id="btn-reset-offerings" class="btn btn-secondary btn-small">기본 본보기로 되돌리기</button>
            </div>
          </div>
        </details>
      </section>

      <section class="card">
        <h2 class="card-title">매일 알림</h2>
        <div class="field">
          <label class="field-label">알림 시간</label>
          <div class="time-select-row">
            <select id="set-reminder-hour" class="input" aria-label="알림 시">
              ${Array.from({ length: 24 }, (_, h) => {
                const hh = String(h).padStart(2, '0');
                const curH = (state.reminder.time || '21:00').split(':')[0];
                const period = h < 12 ? '오전' : '오후';
                const h12 = h % 12 === 0 ? 12 : h % 12;
                return `<option value="${hh}" ${hh === curH ? 'selected' : ''}>${period} ${h12}시 (${hh}시)</option>`;
              }).join('')}
            </select>
            <select id="set-reminder-min" class="input" aria-label="알림 분">
              ${Array.from({ length: 12 }, (_, idx) => {
                const mm = String(idx * 5).padStart(2, '0');
                const curM = (state.reminder.time || '21:00').split(':')[1] || '00';
                return `<option value="${mm}" ${mm === curM ? 'selected' : ''}>${mm}분</option>`;
              }).join('')}
            </select>
          </div>
        </div>

        <div class="toggle-row">
          <div>
            <div style="font-weight:700; font-size:0.94rem;">브라우저 알림 사용</div>
            <div class="field-help" style="margin-top:2px;">${notifHint}</div>
          </div>
          <label class="switch" aria-label="브라우저 알림 사용">
            <input id="set-reminder-toggle" type="checkbox" ${state.reminder.enabled ? 'checked' : ''} ${!notifSupported ? 'disabled' : ''} />
            <span class="slider"></span>
          </label>
        </div>

        <div class="btn-group" style="margin-top:12px;">
          ${
            notifSupported && notifPerm === 'granted'
              ? '<button type="button" id="btn-test-notif" class="btn btn-soft btn-full">알림 시험해 보기</button>'
              : ''
          }
          <button type="button" id="btn-export-ics" class="btn btn-secondary btn-full">
            54일 달력 파일(.ics) 내보내기
          </button>
        </div>
        <p class="field-help">내보낸 파일을 열면 아이폰·아이패드·맥 캘린더에 54일간의 매일 기도 일정이 한 번에 등록됩니다.</p>
      </section>

      <section class="card">
        <h2 class="card-title">자료 백업 및 복원</h2>
        <p class="card-subtitle">모든 기록은 외부 서버가 아닌 이 기기에만 저장됩니다. 기기를 바꾸거나 브라우저를 정리하기 전에 백업 파일을 저장해 두세요.</p>
        <div class="btn-group">
          <button type="button" id="btn-export-backup" class="btn btn-secondary btn-full">백업 파일 내보내기</button>
          <button type="button" id="btn-import-backup" class="btn btn-soft btn-full">백업 파일 가져오기</button>
          <input id="file-import-backup" type="file" accept="application/json,.json" class="sr-only" />
        </div>
        <hr class="prayer-divider" />
        <button type="button" id="btn-reset-all" class="btn btn-danger-soft btn-full">새 54일 기도 시작하기 (기록 초기화)</button>
      </section>

      <section class="card card-soft">
        <p class="field-help" style="margin:0;">
          기도문 출처: ${escapeHtml(prayerData.meta.source)}<br />
          ${escapeHtml(prayerData.meta.note)}
        </p>
      </section>
    `;

    // 이벤트 연결
    document.getElementById('set-start-date').addEventListener('change', (e) => {
      if (!e.target.value) return;
      state.startDate = e.target.value;
      activeDay = null;
      saveState();
      showToast('시작일을 변경했습니다.');
    });

    container.querySelectorAll('input[name="set-mode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        state.mysteryMode = radio.value;
        saveState();
        showToast('신비 순서를 변경했습니다.');
        render();
      });
    });

    container.querySelectorAll('.segment-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fontSize = btn.dataset.fontsize;
        applyFontSize();
        saveState();
        render();
      });
    });

    const beadSoundEl = document.getElementById('set-bead-sound');
    if (beadSoundEl) {
      beadSoundEl.addEventListener('change', () => {
        state.beadSound = beadSoundEl.checked;
        saveState();
        if (state.beadSound) playBeadClickSound();
        showToast(state.beadSound ? '묵주알 소리를 켰습니다.' : '묵주알 소리를 껐습니다.');
      });
    }

    const bindRemoveButtons = () => {
      container.querySelectorAll('.btn-remove-intention').forEach((btn) => {
        btn.onclick = () => {
          const rows = container.querySelectorAll('.intention-edit-row');
          if (rows.length <= 1) {
            rows[0].querySelector('input').value = '';
          } else {
            btn.closest('.intention-edit-row').remove();
          }
        };
      });
    };
    bindRemoveButtons();

    document.getElementById('set-add-intention').addEventListener('click', () => {
      const wrap = document.getElementById('set-intentions-wrap');
      const row = document.createElement('div');
      row.className = 'intention-edit-row';
      row.innerHTML = `
        <input type="text" class="input setting-intention-input" placeholder="기도 지향을 입력하세요" />
        <button type="button" class="icon-btn btn-remove-intention" aria-label="삭제">삭제</button>
      `;
      wrap.appendChild(row);
      bindRemoveButtons();
      row.querySelector('input').focus();
    });

    document.getElementById('set-save-intentions').addEventListener('click', () => {
      state.intentions = Array.from(container.querySelectorAll('.setting-intention-input'))
        .map((inp) => inp.value.trim())
        .filter(Boolean);
      saveState();
      showToast('기도 지향을 저장했습니다.');
      render();
    });

    document.getElementById('btn-save-offerings').addEventListener('click', () => {
      state.customOfferings = {
        petitionOpening: document.getElementById('off-pet-open').value.trim(),
        petitionClosing: document.getElementById('off-pet-close').value.trim(),
        thanksgivingOpening: document.getElementById('off-thk-open').value.trim(),
        thanksgivingClosing: document.getElementById('off-thk-close').value.trim()
      };
      saveState();
      showToast('봉헌 기도문을 저장했습니다.');
    });

    document.getElementById('btn-reset-offerings').addEventListener('click', () => {
      state.customOfferings = {
        petitionOpening: '',
        petitionClosing: '',
        thanksgivingOpening: '',
        thanksgivingClosing: ''
      };
      saveState();
      showToast('기본 본보기 기도문으로 되돌렸습니다.');
      render();
    });

    const updateReminderTime = () => {
      const hh = document.getElementById('set-reminder-hour').value || '21';
      const mm = document.getElementById('set-reminder-min').value || '00';
      state.reminder.time = `${hh}:${mm}`;
      state.reminder.lastNotifiedDate = null;
      saveState();
      showToast('알림 시간을 저장했습니다.');
    };
    document.getElementById('set-reminder-hour').addEventListener('change', updateReminderTime);
    document.getElementById('set-reminder-min').addEventListener('change', updateReminderTime);

    const toggleEl = document.getElementById('set-reminder-toggle');
    if (toggleEl) {
      toggleEl.addEventListener('change', async () => {
        if (toggleEl.checked) {
          if (!('Notification' in window)) {
            toggleEl.checked = false;
            showToast('이 브라우저에서는 알림을 지원하지 않습니다.');
            return;
          }
          let perm = Notification.permission;
          if (perm === 'default') {
            try {
              perm = await Notification.requestPermission();
            } catch {
              perm = 'denied';
            }
          }
          if (perm === 'granted') {
            state.reminder.enabled = true;
            saveState();
            showToast('매일 알림을 켰습니다.');
            render();
          } else {
            toggleEl.checked = false;
            state.reminder.enabled = false;
            saveState();
            showToast('알림 권한이 허용되지 않았습니다. 달력 파일 내보내기를 이용해 주세요.');
          }
        } else {
          state.reminder.enabled = false;
          saveState();
          showToast('브라우저 알림을 껐습니다.');
        }
      });
    }

    const testNotifBtn = document.getElementById('btn-test-notif');
    if (testNotifBtn) {
      testNotifBtn.addEventListener('click', () => {
        fireReminderNotification(true);
      });
    }

    document.getElementById('btn-export-ics').addEventListener('click', exportIcsCalendar);
    document.getElementById('btn-export-backup').addEventListener('click', exportBackupFile);

    const fileInput = document.getElementById('file-import-backup');
    document.getElementById('btn-import-backup').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      importBackupFile(file);
      fileInput.value = '';
    });

    document.getElementById('btn-reset-all').addEventListener('click', () => {
      const ok = window.confirm('지금까지의 완료 기록을 지우고 새로운 54일 묵주기도를 시작하시겠습니까?\n필요하다면 먼저 백업 파일을 내보내 두세요.');
      if (!ok) return;
      const keepFont = state.fontSize;
      const keepOfferings = state.customOfferings;
      state = defaultState();
      state.fontSize = keepFont;
      state.customOfferings = keepOfferings;
      activeDay = null;
      selectedProgressDay = null;
      saveState();
      showToast('새 54일 기도를 시작할 수 있도록 초기화했습니다.');
      render();
    });
  }

  // .ics 달력 파일 생성 (54일 전체)
  function escapeIcsText(str) {
    return String(str)
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function formatIcsLocalDateTime(date, hh, mm) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}${m}${d}T${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}00`;
  }

  function exportIcsCalendar() {
    if (!state.startDate) return;
    const [hhStr, mmStr] = (state.reminder.time || '21:00').split(':');
    const hh = Number(hhStr) || 21;
    const mm = Number(mmStr) || 0;

    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//54일 묵주기도//KO',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:54일 묵주기도'
    ];

    const intentionsSummary = formatIntentionsText();

    for (let d = 1; d <= 54; d++) {
      const info = getDayInfo(d);
      const dtStart = formatIcsLocalDateTime(info.dateObj, hh, mm);
      const endDate = new Date(info.dateObj.getTime());
      endDate.setHours(hh, mm + 20, 0, 0);
      const dtEnd = formatIcsLocalDateTime(endDate, endDate.getHours(), endDate.getMinutes());

      const summary = `54일 묵주기도 ${d}일차 (${info.phaseLabel} · ${info.mystery.name})`;
      const decadesJoined = info.mystery.decades.map((t, i) => `${i + 1}단: ${t}`).join('\n');
      const desc = `${info.phaseLabel} 제${info.novenaInPhase}구일기도 ${info.dayInNovena}일째\n오늘의 신비: ${info.mystery.name}\n\n${decadesJoined}\n\n기도 지향:\n${intentionsSummary}`;

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:rosary54-${state.startDate}-day-${d}@local`);
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART:${dtStart}`);
      lines.push(`DTEND:${dtEnd}`);
      lines.push(`SUMMARY:${escapeIcsText(summary)}`);
      lines.push(`DESCRIPTION:${escapeIcsText(desc)}`);
      lines.push('BEGIN:VALARM');
      lines.push('TRIGGER:PT0M');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(summary)}`);
      lines.push('END:VALARM');
      lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    downloadBlob(blob, '54일_묵주기도_일정.ics');
    showToast('54일 달력 파일(.ics)을 내보냈습니다.');
  }

  // 백업 내보내기 / 가져오기
  function exportBackupFile() {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      data: state
    };
    const stamp = getTodayString().replace(/-/g, '');
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `54일_묵주기도_백업_${stamp}.json`);
    showToast('백업 파일을 저장했습니다.');
  }

  function importBackupFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const incoming = parsed && parsed.data ? parsed.data : parsed;
        if (!incoming || typeof incoming !== 'object' || !('startDate' in incoming)) {
          throw new Error('형식 오류');
        }
        const base = defaultState();
        state = {
          ...base,
          ...incoming,
          customOfferings: { ...base.customOfferings, ...(incoming.customOfferings || {}) },
          reminder: { ...base.reminder, ...(incoming.reminder || {}) },
          prayerSession: { ...base.prayerSession, ...(incoming.prayerSession || {}) },
          completedDays: incoming.completedDays && typeof incoming.completedDays === 'object' ? incoming.completedDays : {},
          intentions: Array.isArray(incoming.intentions) ? incoming.intentions : []
        };
        activeDay = null;
        selectedProgressDay = null;
        applyFontSize();
        saveState();
        showToast('백업 자료를 성공적으로 복원했습니다.');
        render();
      } catch {
        showToast('올바른 백업 파일이 아닙니다.');
      }
    };
    reader.readAsText(file);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // 브라우저 알림 점검
  function fireReminderNotification(isTest = false) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const nextNum = getNextUncompletedDay();
    const info = getDayInfo(nextNum);
    const title = isTest ? '54일 묵주기도 알림 시험' : '54일 묵주기도 시간입니다';
    const body = `${info.day}일차 · ${info.phaseLabel} (${info.mystery.name})`;
    try {
      new Notification(title, {
        body,
        icon: './icons/icon-192.png'
      });
    } catch {
      // 일부 모바일 브라우저에서 직접 생성 제한 시 무시
    }
  }

  function startReminderWatcher() {
    if (reminderTimer) clearInterval(reminderTimer);
    reminderTimer = setInterval(() => {
      if (!state.startDate || !state.reminder.enabled) return;
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      if (isAllCompleted()) return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const todayStr = getTodayString();
      if (hhmm === state.reminder.time && state.reminder.lastNotifiedDate !== todayStr) {
        state.reminder.lastNotifiedDate = todayStr;
        saveState();
        fireReminderNotification(false);
      }
    }, 30000);
  }

  // 기도 데이터 로드 (prayers.json 우선, 로컬 파일 열기 시 fallback 사용)
  async function loadPrayers() {
    try {
      const res = await fetch('./prayers.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('응답 오류');
      return await res.json();
    } catch {
      if (window.__PRAYERS_FALLBACK__) {
        return window.__PRAYERS_FALLBACK__;
      }
      throw new Error('기도문을 불러올 수 없습니다.');
    }
  }

  // 초기화
  async function init() {
    applyFontSize();
    initCathedralAtmosphere();

    const exitImmBtn = document.getElementById('btn-exit-immersive');
    if (exitImmBtn) exitImmBtn.addEventListener('click', () => setImmersiveMode(false));

    const switchSceneBtn = document.getElementById('btn-switch-scene');
    if (switchSceneBtn) switchSceneBtn.addEventListener('click', toggleCathedralScene);

    const immAmbBtn = document.getElementById('btn-imm-ambience');
    if (immAmbBtn) {
      immAmbBtn.addEventListener('click', () => {
        toggleCathedralAmbience();
        syncImmersiveButtons();
      });
    }

    // 하단 내비게이션 이벤트
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentTab = btn.dataset.tab;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    try {
      prayerData = await loadPrayers();
      render();
      startReminderWatcher();
      startLiveTimerTicker();
    } catch {
      const main = document.getElementById('main-content');
      if (main) {
        main.innerHTML = `
          <section class="card">
            <h2 class="card-title">기도문을 불러오지 못했습니다</h2>
            <p class="card-subtitle">잠시 후 페이지를 다시 열어 주세요.</p>
          </section>
        `;
      }
    }

    // 오프라인 지원 서비스 워커 등록
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
