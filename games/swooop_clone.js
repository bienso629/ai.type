/**
 * SWOOOP 3D — PlayCanvas Clone cho Canvas Script cua AI.Type
 * Cach dung: Bam nut "+" (Chay script JavaScript tren canvas) tren panel CANVAS va chon file nay.
 * Dieu khien:
 *   - Giu Chuot Trai / Phim Space / W / Mui ten Len (hoac cham man hinh) de bay len & nhao lon 360 do.
 *   - Tha ra de bo nhao lay da, an Ngoc + Binh Xang + Vong Vang, tranh May Set va mat bien.
 *   - Phim M: Bat/Tat am thanh | Phim R: Choi lai | Phim ESC: Thoat ve phong 3D.
 */
(function startSwooopPlayCanvasClone(app, root, pc, service) {
  if (!app || !root || !pc) {
    throw new Error('Thieu ngu canh PlayCanvas (app, root, pc).');
  }

  // Don sach phien game cu neu nguoi dung import lai file .js
  if (typeof window.__SWOOOP_GAME_CLEANUP__ === 'function') {
    try { window.__SWOOOP_GAME_CLEANUP__(); } catch (_) {}
  }

  // =========================================================================
  // 1. LUU TRANG THAI PHONG STUDIO & CO LAP CANVAS SACH SE
  // =========================================================================
  const canvas = app.graphicsDevice && app.graphicsDevice.canvas;
  const hostEl = (canvas && canvas.parentElement) || document.body;
  const prevHostPosition = hostEl.style.position;
  if (hostEl !== document.body && getComputedStyle(hostEl).position === 'static') {
    hostEl.style.position = 'relative';
  }

  const prevChildrenState = [];
  for (let i = 0; i < root.children.length; i++) {
    const ch = root.children[i];
    prevChildrenState.push({ entity: ch, enabled: ch.enabled });
    ch.enabled = false;
  }

  const prevZoomLocked = service ? !!service.cameraZoomLocked : false;
  const prevRotateLocked = service ? !!service.cameraRotateLocked : false;
  if (service && typeof service.setCameraZoomLocked === 'function') service.setCameraZoomLocked(true);
  if (service && typeof service.setCameraRotateLocked === 'function') service.setCameraRotateLocked(true);

  const scene = app.scene;
  const prevSceneState = {
    ambient: scene.ambientLight ? scene.ambientLight.clone() : null,
    exposure: scene.exposure,
    skyboxIntensity: scene.skyboxIntensity,
    fogType: scene.fog && typeof scene.fog === 'object' ? scene.fog.type : null,
    fogColor: scene.fog && scene.fog.color ? scene.fog.color.clone() : null,
    fogStart: scene.fog && typeof scene.fog === 'object' ? scene.fog.start : null,
    fogEnd: scene.fog && typeof scene.fog === 'object' ? scene.fog.end : null
  };

  if (scene.ambientLight) scene.ambientLight = new pc.Color(0.55, 0.64, 0.72);
  if (typeof scene.exposure === 'number') scene.exposure = 1.15;
  if (typeof scene.skyboxIntensity === 'number') scene.skyboxIntensity = 0.35;
  if (scene.fog && typeof scene.fog === 'object') {
    scene.fog.type = pc.FOG_LINEAR;
    scene.fog.color = new pc.Color(0.54, 0.84, 0.98);
    scene.fog.start = 85;
    scene.fog.end = 260;
  }

  // =========================================================================
  // 2. HANG SO & TRANG THAI TRO CHOI
  // =========================================================================
  const ORBIT_RADIUS = 38.0;
  const MIN_ALT = 1.25;
  const MAX_ALT = 30.0;
  const BASE_SPEED = 20.5;
  const BEST_KEY = 'aitype_swooop_best_score_v1';

  let bestScore = 0;
  try { bestScore = Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch (_) {}

  const state = {
    phase: 'title', // 'title' | 'playing' | 'gameover'
    theta: 0,
    altitude: 14.0,
    pitchDeg: 0,
    bankDeg: 0,
    speed: BASE_SPEED,
    holding: false,
    fuel: 100,
    score: 0,
    gems: 0,
    loops: 0,
    combo: 1,
    comboTimer: 0,
    loopAccumDeg: 0,
    boostTimer: 0,
    shakeTime: 0,
    shakeIntensity: 0,
    invulnTimer: 0,
    lowFuelBeepTimer: 0,
    elapsed: 0,
    muted: false,
    destroyed: false,
    crashReason: ''
  };

  // =========================================================================
  // 3. AM THANH ARCADE TONG HOP (WEB AUDIO API — 100% OFFLINE)
  // =========================================================================
  let audioCtx = null;
  let engineOsc = null;
  let engineGain = null;

  function ensureAudio() {
    if (state.muted) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      if (!engineOsc && audioCtx) {
        engineOsc = audioCtx.createOscillator();
        const filt = audioCtx.createBiquadFilter();
        engineGain = audioCtx.createGain();
        engineOsc.type = 'sawtooth';
        engineOsc.frequency.value = 62;
        filt.type = 'lowpass';
        filt.frequency.value = 210;
        engineGain.gain.value = 0.0;
        engineOsc.connect(filt);
        filt.connect(engineGain);
        engineGain.connect(audioCtx.destination);
        engineOsc.start();
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playTone(freqStart, freqEnd, duration, type, vol) {
    if (state.muted) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(vol || 0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch (_) {}
  }

  function sfxGem(combo) {
    const base = 520 + Math.min(combo, 6) * 95;
    playTone(base, base * 1.45, 0.14, 'triangle', 0.14);
  }
  function sfxFuel() {
    playTone(340, 680, 0.12, 'sine', 0.14);
    setTimeout(function () { playTone(510, 920, 0.16, 'triangle', 0.14); }, 85);
  }
  function sfxRing() {
    playTone(587, 880, 0.14, 'triangle', 0.16);
    setTimeout(function () { playTone(880, 1175, 0.22, 'sine', 0.16); }, 95);
  }
  function sfxStorm() {
    playTone(170, 52, 0.34, 'sawtooth', 0.2);
  }
  function sfxCrash() {
    playTone(220, 38, 0.55, 'sawtooth', 0.22);
    setTimeout(function () { playTone(120, 30, 0.42, 'square', 0.14); }, 80);
  }
  function sfxLowFuel() {
    playTone(760, 640, 0.09, 'square', 0.07);
  }

  // =========================================================================
  // 4. TIEN ICH TAO VAT LIEU & KHOI HINH PLAYCANVAS 2.x
  // =========================================================================
  const createdMaterials = [];
  const createdMeshes = [];

  function makeMat(r, g, b, opts) {
    const o = opts || {};
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(r, g, b);
    m.useMetalness = true;
    m.metalness = o.metalness !== undefined ? o.metalness : 0.05;
    m.gloss = o.gloss !== undefined ? o.gloss : 0.38;
    if (o.emissive) {
      m.emissive = new pc.Color(o.emissive[0], o.emissive[1], o.emissive[2]);
      m.emissiveIntensity = o.emissiveIntensity !== undefined ? o.emissiveIntensity : 1.0;
    }
    if (o.opacity !== undefined && o.opacity < 0.999) {
      m.opacity = o.opacity;
      m.blendType = pc.BLEND_NORMAL;
      m.depthWrite = o.depthWrite !== undefined ? o.depthWrite : false;
    }
    if (o.doubleSided) m.cull = pc.CULLFACE_NONE;
    if (o.unlit) {
      m.useLighting = false;
      m.emissive = new pc.Color(r, g, b);
      m.diffuse = new pc.Color(0, 0, 0);
    }
    m.update();
    createdMaterials.push(m);
    return m;
  }

  function addPrim(parent, name, type, mat, pos, scale, rot) {
    const e = new pc.Entity(name);
    e.addComponent('render', { type: type, material: mat, castShadows: false, receiveShadows: false });
    if (pos) e.setLocalPosition(pos[0], pos[1], pos[2]);
    if (scale) e.setLocalScale(scale[0], scale[1], scale[2]);
    if (rot) e.setLocalEulerAngles(rot[0], rot[1], rot[2]);
    parent.addChild(e);
    return e;
  }

  function makeTorusMesh(ringRadius, tubeRadius, segments, sides) {
    const mesh = pc.Mesh.fromGeometry(
      app.graphicsDevice,
      new pc.TorusGeometry({
        ringRadius: ringRadius,
        tubeRadius: tubeRadius,
        segments: segments || 28,
        sides: sides || 14
      })
    );
    createdMeshes.push(mesh);
    return mesh;
  }

  // Bang mau tuoi sang phong cach SWOOOP
  const mats = {
    ocean: makeMat(0.06, 0.56, 0.80, { gloss: 0.72, metalness: 0.12 }),
    foam: makeMat(0.86, 0.96, 1.0, { opacity: 0.55, unlit: true }),
    sand: makeMat(0.95, 0.84, 0.56, { gloss: 0.18 }),
    grass: makeMat(0.24, 0.72, 0.30, { gloss: 0.22 }),
    grassDark: makeMat(0.16, 0.56, 0.24, { gloss: 0.2 }),
    rock: makeMat(0.58, 0.46, 0.38, { gloss: 0.15 }),
    rockDark: makeMat(0.42, 0.34, 0.30, { gloss: 0.14 }),
    trunk: makeMat(0.46, 0.29, 0.16, { gloss: 0.12 }),
    leaf: makeMat(0.18, 0.68, 0.26, { gloss: 0.25 }),
    white: makeMat(0.96, 0.97, 0.99, { gloss: 0.35 }),
    red: makeMat(0.92, 0.18, 0.16, { gloss: 0.55 }),
    cream: makeMat(0.98, 0.93, 0.76, { gloss: 0.45 }),
    darkMetal: makeMat(0.18, 0.21, 0.26, { metalness: 0.65, gloss: 0.6 }),
    gold: makeMat(1.0, 0.80, 0.16, { metalness: 0.45, gloss: 0.75, emissive: [0.65, 0.42, 0.04], emissiveIntensity: 0.85 }),
    roofBlue: makeMat(0.18, 0.42, 0.78, { gloss: 0.45 }),
    castleWall: makeMat(0.88, 0.84, 0.74, { gloss: 0.2 }),
    waterFall: makeMat(0.55, 0.92, 1.0, { opacity: 0.78, unlit: true }),
    beacon: makeMat(1.0, 0.95, 0.55, { opacity: 0.32, unlit: true, doubleSided: true }),
    sun: makeMat(1.0, 0.94, 0.65, { unlit: true }),
    cloudWhite: makeMat(0.97, 0.98, 1.0, { gloss: 0.1, emissive: [0.22, 0.26, 0.32], emissiveIntensity: 0.6 }),
    stormCloud: makeMat(0.24, 0.27, 0.35, { gloss: 0.1, emissive: [0.06, 0.07, 0.11], emissiveIntensity: 0.8 }),
    lightning: makeMat(1.0, 0.92, 0.35, { unlit: true }),
    glass: makeMat(0.52, 0.85, 1.0, { opacity: 0.72, gloss: 0.9, metalness: 0.15 }),
    propBlur: makeMat(0.95, 0.97, 1.0, { opacity: 0.34, unlit: true, doubleSided: true }),
    trail: makeMat(0.98, 0.99, 1.0, { opacity: 0.62, unlit: true }),
    skin: makeMat(0.94, 0.76, 0.62, { gloss: 0.22 }),
    goggles: makeMat(0.15, 0.17, 0.22, { gloss: 0.8 }),
    gemCyan: makeMat(0.12, 0.92, 1.0, { gloss: 0.92, metalness: 0.2, emissive: [0.05, 0.65, 0.85], emissiveIntensity: 0.95 }),
    gemGreen: makeMat(0.16, 0.94, 0.46, { gloss: 0.92, metalness: 0.2, emissive: [0.08, 0.68, 0.28], emissiveIntensity: 0.95 }),
    gemGold: makeMat(1.0, 0.84, 0.14, { gloss: 0.95, metalness: 0.35, emissive: [0.85, 0.55, 0.05], emissiveIntensity: 1.05 }),
    gemRuby: makeMat(1.0, 0.22, 0.54, { gloss: 0.95, metalness: 0.25, emissive: [0.85, 0.12, 0.38], emissiveIntensity: 1.15 }),
    fuelRed: makeMat(0.95, 0.16, 0.14, { gloss: 0.65, emissive: [0.45, 0.04, 0.04], emissiveIntensity: 0.6 }),
    fuelYellow: makeMat(1.0, 0.85, 0.15, { gloss: 0.7, emissive: [0.55, 0.42, 0.04], emissiveIntensity: 0.75 })
  };

  // =========================================================================
  // 5. DUNG THE GIOI 3D: HON DAO KY DIEU, BIEN XANH & MAY BAY
  // =========================================================================
  const gameRoot = new pc.Entity('SwooopGameRoot');
  root.addChild(gameRoot);

  // Camera rieng cua game
  const gameCamera = new pc.Entity('SwooopCamera');
  gameCamera.addComponent('camera', {
    clearColor: new pc.Color(0.45, 0.79, 0.98),
    nearClip: 0.5,
    farClip: 420,
    fov: 52,
    priority: 10
  });
  gameRoot.addChild(gameCamera);

  // Anh sang mat troi nhiet doi + den phu
  const sunLight = new pc.Entity('SwooopSunLight');
  sunLight.addComponent('light', {
    type: 'directional',
    color: new pc.Color(1.0, 0.96, 0.86),
    intensity: 1.55,
    castShadows: false
  });
  sunLight.setLocalEulerAngles(48, 36, 0);
  gameRoot.addChild(sunLight);

  const fillLight = new pc.Entity('SwooopFillLight');
  fillLight.addComponent('light', {
    type: 'directional',
    color: new pc.Color(0.58, 0.82, 1.0),
    intensity: 0.55,
    castShadows: false
  });
  fillLight.setLocalEulerAngles(-32, -135, 0);
  gameRoot.addChild(fillLight);

  // Mat bien xanh ngoc + vong song bo bien
  addPrim(gameRoot, 'Ocean', 'cylinder', mats.ocean, [0, -0.5, 0], [520, 1, 520]);
  const foamRing1Mesh = makeTorusMesh(23.2, 0.38, 48, 10);
  const foamRing1 = new pc.Entity('FoamRing1');
  foamRing1.addComponent('render', { meshInstances: [new pc.MeshInstance(foamRing1Mesh, mats.foam)], castShadows: false });
  foamRing1.setLocalPosition(0, 0.12, 0);
  gameRoot.addChild(foamRing1);

  const foamRing2Mesh = makeTorusMesh(26.5, 0.22, 48, 8);
  const foamRing2 = new pc.Entity('FoamRing2');
  foamRing2.addComponent('render', { meshInstances: [new pc.MeshInstance(foamRing2Mesh, mats.foam)], castShadows: false });
  foamRing2.setLocalPosition(0, 0.08, 0);
  gameRoot.addChild(foamRing2);

  // Mat troi vang ruc tren bau troi
  addPrim(gameRoot, 'SkySun', 'sphere', mats.sun, [-95, 78, -110], [18, 18, 18]);

  // Hon dao trung tam (Island)
  const island = new pc.Entity('SwooopIsland');
  gameRoot.addChild(island);

  // Bai cat vang + tang co xanh + nui da
  addPrim(island, 'BeachBase', 'cylinder', mats.sand, [0, 0.7, 0], [45, 1.8, 43]);
  addPrim(island, 'BeachLobe1', 'cylinder', mats.sand, [11, 0.65, 8], [22, 1.5, 20]);
  addPrim(island, 'BeachLobe2', 'cylinder', mats.sand, [-12, 0.6, -7], [24, 1.4, 21]);
  addPrim(island, 'GrassTier1', 'cylinder', mats.grass, [0, 2.5, 0], [34, 2.8, 32]);
  addPrim(island, 'GrassHill1', 'sphere', mats.grass, [8, 3.6, 5], [16, 6.5, 15]);
  addPrim(island, 'GrassHill2', 'sphere', mats.grassDark, [-9, 4.2, -6], [17, 7.8, 16]);
  addPrim(island, 'MainCliff', 'cone', mats.rock, [0, 12.2, -1], [23, 21, 21]);
  addPrim(island, 'PeakSub1', 'cone', mats.rockDark, [7.5, 9.0, -6.5], [13, 14, 13]);
  addPrim(island, 'PeakSub2', 'cone', mats.rock, [-8.5, 8.2, 6.0], [12, 12, 11]);
  addPrim(island, 'SnowCap', 'cone', mats.white, [0, 20.6, -1], [5.8, 4.6, 5.4]);

  // Thac nuoc chay xuong ho
  const waterfall = addPrim(island, 'Waterfall', 'box', mats.waterFall, [1.5, 6.2, 10.6], [3.2, 11.2, 0.7], [-24, 8, 0]);
  addPrim(island, 'Lagoon', 'cylinder', mats.waterFall, [2.2, 1.65, 14.5], [9.0, 0.25, 7.2]);

  // Ngon hai dang soc do-trang + tia den xoay
  const lighthouse = new pc.Entity('Lighthouse');
  lighthouse.setLocalPosition(13.5, 4.4, -7.2);
  island.addChild(lighthouse);
  addPrim(lighthouse, 'LH_Base', 'cylinder', mats.white, [0, 2.0, 0], [3.2, 4.0, 3.2]);
  addPrim(lighthouse, 'LH_Band1', 'cylinder', mats.red, [0, 5.2, 0], [2.85, 2.5, 2.85]);
  addPrim(lighthouse, 'LH_Band2', 'cylinder', mats.white, [0, 7.6, 0], [2.5, 2.4, 2.5]);
  addPrim(lighthouse, 'LH_Band3', 'cylinder', mats.red, [0, 9.7, 0], [2.2, 1.9, 2.2]);
  addPrim(lighthouse, 'LH_Lamp', 'cylinder', mats.gold, [0, 11.4, 0], [1.9, 1.7, 1.9]);
  addPrim(lighthouse, 'LH_Roof', 'cone', mats.red, [0, 13.0, 0], [2.7, 2.0, 2.7]);

  const beaconPivot = new pc.Entity('BeaconPivot');
  beaconPivot.setLocalPosition(0, 11.4, 0);
  lighthouse.addChild(beaconPivot);
  addPrim(beaconPivot, 'Beam1', 'cone', mats.beacon, [0, 0, 9.5], [4.5, 19, 4.5], [-90, 0, 0]);
  addPrim(beaconPivot, 'Beam2', 'cone', mats.beacon, [0, 0, -9.5], [4.5, 19, 4.5], [90, 0, 0]);

  // Lau dai / Thap canh nho tren dinh doi tay
  const castle = new pc.Entity('Castle');
  castle.setLocalPosition(-10.5, 6.2, -5.8);
  island.addChild(castle);
  addPrim(castle, 'Keep', 'box', mats.castleWall, [0, 2.8, 0], [5.4, 5.6, 5.0]);
  addPrim(castle, 'TowerL', 'cylinder', mats.castleWall, [-2.7, 4.2, 2.2], [2.4, 8.4, 2.4]);
  addPrim(castle, 'RoofL', 'cone', mats.roofBlue, [-2.7, 9.6, 2.2], [3.1, 3.2, 3.1]);
  addPrim(castle, 'TowerR', 'cylinder', mats.castleWall, [2.6, 3.6, -2.0], [2.2, 7.2, 2.2]);
  addPrim(castle, 'RoofR', 'cone', mats.roofBlue, [2.6, 8.4, -2.0], [2.8, 2.9, 2.8]);
  addPrim(castle, 'FlagPole', 'cylinder', mats.darkMetal, [-2.7, 11.6, 2.2], [0.12, 2.0, 0.12]);
  const castleFlag = addPrim(castle, 'Flag', 'box', mats.red, [-1.9, 12.1, 2.2], [1.6, 0.8, 0.08]);

  // Coi xay gio xoay deu
  const windmill = new pc.Entity('Windmill');
  windmill.setLocalPosition(-9.2, 4.2, 9.5);
  windmill.setLocalEulerAngles(0, 35, 0);
  island.addChild(windmill);
  addPrim(windmill, 'WM_Body', 'cylinder', mats.castleWall, [0, 3.2, 0], [2.6, 6.4, 2.6]);
  addPrim(windmill, 'WM_Roof', 'cone', mats.red, [0, 7.2, 0], [3.1, 2.2, 3.1]);
  const windmillBlades = new pc.Entity('WindmillBlades');
  windmillBlades.setLocalPosition(0, 5.2, 1.5);
  windmill.addChild(windmillBlades);
  addPrim(windmillBlades, 'Hub', 'sphere', mats.trunk, [0, 0, 0], [0.7, 0.7, 0.7]);
  for (let b = 0; b < 4; b++) {
    const bladeHolder = new pc.Entity('Blade_' + b);
    bladeHolder.setLocalEulerAngles(0, 0, b * 90);
    windmillBlades.addChild(bladeHolder);
    addPrim(bladeHolder, 'Arm', 'box', mats.trunk, [0, 2.4, 0], [0.22, 4.6, 0.14]);
    addPrim(bladeHolder, 'Sail', 'box', mats.cream, [0.55, 2.8, 0.05], [1.0, 3.3, 0.06]);
  }

  // Cay thong & cay dua nhiet doi quanh dao
  function addPineTree(x, y, z, s) {
    const t = new pc.Entity('Pine');
    t.setLocalPosition(x, y, z);
    t.setLocalScale(s, s, s);
    island.addChild(t);
    addPrim(t, 'Trunk', 'cylinder', mats.trunk, [0, 0.8, 0], [0.45, 1.6, 0.45]);
    addPrim(t, 'Cone1', 'cone', mats.grassDark, [0, 2.3, 0], [2.2, 2.5, 2.2]);
    addPrim(t, 'Cone2', 'cone', mats.leaf, [0, 3.7, 0], [1.7, 2.1, 1.7]);
    addPrim(t, 'Cone3', 'cone', mats.grass, [0, 4.9, 0], [1.1, 1.5, 1.1]);
  }

  function addPalmTree(x, y, z, s, lean) {
    const t = new pc.Entity('Palm');
    t.setLocalPosition(x, y, z);
    t.setLocalScale(s, s, s);
    t.setLocalEulerAngles(lean, (x * 29 + z * 17) % 360, 0);
    island.addChild(t);
    addPrim(t, 'Trunk', 'cylinder', mats.trunk, [0, 2.2, 0], [0.36, 4.5, 0.36]);
    for (let f = 0; f < 5; f++) {
      const frond = new pc.Entity('Frond_' + f);
      frond.setLocalPosition(0, 4.4, 0);
      frond.setLocalEulerAngles(24, f * 72, 0);
      t.addChild(frond);
      addPrim(frond, 'Leaf', 'box', mats.leaf, [0, 0, 1.3], [0.75, 0.12, 2.6]);
    }
  }

  const pineCoords = [
    [6, 4.0, 9, 1.05], [11, 3.6, 3, 0.9], [4, 4.8, -11, 1.15],
    [-4, 4.6, -12, 0.95], [-13, 3.5, 3, 1.0], [-5, 4.2, 11, 0.9],
    [9, 4.2, -2, 0.85], [-2, 6.2, 6, 0.8]
  ];
  for (let i = 0; i < pineCoords.length; i++) {
    addPineTree(pineCoords[i][0], pineCoords[i][1], pineCoords[i][2], pineCoords[i][3]);
  }
  const palmCoords = [
    [16.5, 1.4, 8.5, 0.95, 14], [18.5, 1.3, 1.5, 0.85, 16],
    [-16.5, 1.4, -1.5, 0.95, 12], [-15.2, 1.3, 10.5, 0.9, 15],
    [10.2, 1.4, 15.8, 0.9, 14], [-3.8, 1.4, 17.5, 0.85, 12]
  ];
  for (let i = 0; i < palmCoords.length; i++) {
    addPalmTree(palmCoords[i][0], palmCoords[i][1], palmCoords[i][2], palmCoords[i][3], palmCoords[i][4]);
  }

  // May trang nen bay xa o chan troi
  const bgClouds = [];
  for (let c = 0; c < 14; c++) {
    const ang = (c / 14) * Math.PI * 2;
    const rad = 72 + (c % 3) * 18;
    const cy = 22 + (c % 4) * 6;
    const cl = new pc.Entity('BgCloud_' + c);
    cl.setLocalPosition(Math.cos(ang) * rad, cy, Math.sin(ang) * rad);
    gameRoot.addChild(cl);
    addPrim(cl, 'P1', 'sphere', mats.cloudWhite, [0, 0, 0], [9.5, 4.5, 6.2]);
    addPrim(cl, 'P2', 'sphere', mats.cloudWhite, [-4.2, -0.6, 0.8], [6.2, 3.5, 4.8]);
    addPrim(cl, 'P3', 'sphere', mats.cloudWhite, [4.4, -0.4, -0.6], [6.6, 3.8, 5.0]);
    bgClouds.push({ entity: cl, angle: ang, radius: rad, y: cy, speed: 0.015 + (c % 3) * 0.006 });
  }

  // =========================================================================
  // 6. MAY BAY 2 TANG CANH (BIPLANE HERO) + KHOI DUOI CANH
  // =========================================================================
  const planeOrbitPivot = new pc.Entity('SwooopPlanePivot');
  gameRoot.addChild(planeOrbitPivot);

  const planeBody = new pc.Entity('SwooopPlaneBody');
  planeOrbitPivot.addChild(planeBody);

  // Than may bay huong -Z lam mui tien
  addPrim(planeBody, 'Fuselage', 'capsule', mats.red, [0, 0, 0.1], [0.95, 2.7, 0.95], [90, 0, 0]);
  addPrim(planeBody, 'Stripe', 'box', mats.cream, [0, 0.02, 0.25], [1.0, 0.22, 2.1]);
  addPrim(planeBody, 'EngineNose', 'cylinder', mats.darkMetal, [0, 0, -1.25], [0.78, 0.52, 0.78], [90, 0, 0]);
  addPrim(planeBody, 'Spinner', 'cone', mats.gold, [0, 0, -1.66], [0.44, 0.45, 0.44], [-90, 0, 0]);

  // Canh tren & canh duoi + thanh chong canh
  addPrim(planeBody, 'UpperWing', 'box', mats.red, [0, 0.68, -0.25], [4.5, 0.14, 1.05]);
  addPrim(planeBody, 'UpperTipL', 'box', mats.cream, [-2.05, 0.69, -0.25], [0.46, 0.15, 1.02]);
  addPrim(planeBody, 'UpperTipR', 'box', mats.cream, [2.05, 0.69, -0.25], [0.46, 0.15, 1.02]);
  addPrim(planeBody, 'LowerWing', 'box', mats.red, [0, -0.26, -0.18], [3.9, 0.13, 0.95]);
  addPrim(planeBody, 'LowerTipL', 'box', mats.cream, [-1.78, -0.25, -0.18], [0.40, 0.14, 0.92]);
  addPrim(planeBody, 'LowerTipR', 'box', mats.cream, [1.78, -0.25, -0.18], [0.40, 0.14, 0.92]);
  addPrim(planeBody, 'StrutL', 'cylinder', mats.cream, [-1.35, 0.21, -0.22], [0.07, 0.92, 0.07]);
  addPrim(planeBody, 'StrutR', 'cylinder', mats.cream, [1.35, 0.21, -0.22], [0.07, 0.92, 0.07]);

  // Duoi dung & canh duoi ngang
  addPrim(planeBody, 'TailFin', 'box', mats.red, [0, 0.46, 1.48], [0.11, 0.95, 0.85]);
  addPrim(planeBody, 'TailStripe', 'box', mats.cream, [0, 0.56, 1.54], [0.13, 0.22, 0.72]);
  addPrim(planeBody, 'TailHoriz', 'box', mats.red, [0, 0.12, 1.48], [1.85, 0.10, 0.62]);

  // Buong lai + Phi cong + Khan choang bay
  addPrim(planeBody, 'Windshield', 'box', mats.glass, [0, 0.52, -0.15], [0.56, 0.34, 0.12], [-28, 0, 0]);
  addPrim(planeBody, 'PilotHead', 'sphere', mats.skin, [0, 0.55, 0.28], [0.44, 0.44, 0.44]);
  addPrim(planeBody, 'PilotCap', 'sphere', mats.trunk, [0, 0.62, 0.30], [0.47, 0.36, 0.47]);
  addPrim(planeBody, 'PilotGoggles', 'box', mats.goggles, [0, 0.58, 0.09], [0.38, 0.14, 0.12]);
  const scarf = addPrim(planeBody, 'PilotScarf', 'box', mats.white, [0, 0.40, 0.76], [0.18, 0.10, 0.85]);

  // Banh ha canh
  addPrim(planeBody, 'WheelL', 'cylinder', mats.darkMetal, [-0.55, -0.64, -0.45], [0.34, 0.14, 0.34], [0, 0, 90]);
  addPrim(planeBody, 'WheelR', 'cylinder', mats.darkMetal, [0.55, -0.64, -0.45], [0.34, 0.14, 0.34], [0, 0, 90]);
  addPrim(planeBody, 'GearL', 'cylinder', mats.darkMetal, [-0.42, -0.44, -0.45], [0.06, 0.48, 0.06], [0, 0, -24]);
  addPrim(planeBody, 'GearR', 'cylinder', mats.darkMetal, [0.42, -0.44, -0.45], [0.06, 0.48, 0.06], [0, 0, 24]);

  // Canh quat quay toc do cao + dia mo canh quat
  const propeller = new pc.Entity('Propeller');
  propeller.setLocalPosition(0, 0, -1.56);
  planeBody.addChild(propeller);
  addPrim(propeller, 'BladeA', 'box', mats.cream, [0, 0, 0], [1.65, 0.16, 0.05]);
  addPrim(propeller, 'BladeB', 'box', mats.cream, [0, 0, 0], [0.16, 1.65, 0.05]);
  addPrim(propeller, 'PropDisc', 'cylinder', mats.propBlur, [0, 0, -0.02], [1.62, 0.02, 1.62], [90, 0, 0]);

  // Pool khoi duoi canh & tia lua no
  const trailPool = [];
  for (let i = 0; i < 42; i++) {
    const p = addPrim(gameRoot, 'Trail_' + i, 'sphere', mats.trail, [0, -100, 0], [0.32, 0.32, 0.32]);
    p.enabled = false;
    trailPool.push({ entity: p, life: 0, maxLife: 0.7, vx: 0, vy: 0, vz: 0, baseScale: 0.32 });
  }
  let trailCursor = 0;
  let trailEmitAccum = 0;

  function spawnPuff(pos, scale, life, vel) {
    const item = trailPool[trailCursor];
    trailCursor = (trailCursor + 1) % trailPool.length;
    item.entity.enabled = true;
    item.entity.setPosition(pos.x, pos.y, pos.z);
    item.entity.setLocalScale(scale, scale, scale);
    item.life = life;
    item.maxLife = life;
    item.baseScale = scale;
    item.vx = vel ? vel.x : 0;
    item.vy = vel ? vel.y : 0;
    item.vz = vel ? vel.z : 0;
  }

  // =========================================================================
  // 7. VAT PHAM TREN QUY DAO: NGOC, BINH XANG, VONG VANG, MAY SET
  // =========================================================================
  const orbitItems = [];
  const boostRingMesh = makeTorusMesh(3.2, 0.26, 26, 12);

  function placeOnOrbit(ent, theta, alt) {
    ent.setLocalPosition(Math.cos(theta) * ORBIT_RADIUS, alt, Math.sin(theta) * ORBIT_RADIUS);
    ent.setLocalEulerAngles(0, -theta * pc.math.RAD_TO_DEG, 0);
  }

  function createGemEntity(tier) {
    const mat = tier === 3 ? mats.gemRuby : (tier === 2 ? mats.gemGold : (tier === 1 ? mats.gemGreen : mats.gemCyan));
    const e = new pc.Entity('Gem');
    // Hinh kim cuong 2 chop ghep nguoc
    addPrim(e, 'Top', 'cone', mat, [0, 0.45, 0], [1.15, 0.95, 1.15]);
    addPrim(e, 'Bot', 'cone', mat, [0, -0.45, 0], [1.15, 0.95, 1.15], [180, 0, 0]);
    gameRoot.addChild(e);
    return e;
  }

  function createFuelEntity() {
    const e = new pc.Entity('FuelCan');
    addPrim(e, 'CanBody', 'box', mats.fuelRed, [0, 0, 0], [1.15, 1.45, 0.72]);
    addPrim(e, 'Band', 'box', mats.fuelYellow, [0, 0.05, 0], [1.22, 0.36, 0.78]);
    addPrim(e, 'Cap', 'cylinder', mats.darkMetal, [0.28, 0.88, 0], [0.28, 0.35, 0.28]);
    addPrim(e, 'Handle', 'box', mats.fuelRed, [-0.18, 0.85, 0], [0.55, 0.2, 0.2]);
    gameRoot.addChild(e);
    return e;
  }

  function createBoostRingEntity() {
    const e = new pc.Entity('BoostRing');
    const ringChild = new pc.Entity('RingMesh');
    ringChild.addComponent('render', {
      meshInstances: [new pc.MeshInstance(boostRingMesh, mats.gold)],
      castShadows: false
    });
    // Xoay mat vong vuong goc truc -Z (huong bay tiep tuyen)
    ringChild.setLocalEulerAngles(90, 0, 0);
    e.addChild(ringChild);
    gameRoot.addChild(e);
    return e;
  }

  function createStormCloudEntity() {
    const e = new pc.Entity('StormCloud');
    addPrim(e, 'C0', 'sphere', mats.stormCloud, [0, 0, 0], [3.6, 2.3, 3.0]);
    addPrim(e, 'C1', 'sphere', mats.stormCloud, [-1.8, -0.35, 0.5], [2.4, 1.8, 2.2]);
    addPrim(e, 'C2', 'sphere', mats.stormCloud, [1.8, -0.25, -0.4], [2.5, 1.9, 2.3]);
    const bolt = addPrim(e, 'Bolt', 'cone', mats.lightning, [0, -1.7, 0], [0.55, 1.8, 0.55], [180, 0, 12]);
    gameRoot.addChild(e);
    return { entity: e, bolt: bolt };
  }

  function clearOrbitItems() {
    for (let i = 0; i < orbitItems.length; i++) {
      try { orbitItems[i].entity.destroy(); } catch (_) {}
    }
    orbitItems.length = 0;
  }

  function populateOrbit() {
    clearOrbitItems();

    // 4 cung ngoc uon luon quanh hon dao (moi cung 6 vien ngoc)
    const arcConfigs = [
      { start: -0.55, step: -0.11, baseAlt: 11.5, amp: 5.5, tier: 0 },
      { start: -1.95, step: -0.11, baseAlt: 16.5, amp: 6.2, tier: 1 },
      { start: -3.45, step: -0.11, baseAlt: 10.0, amp: 4.8, tier: 2 },
      { start: -4.95, step: -0.11, baseAlt: 19.0, amp: 5.5, tier: 3 }
    ];
    const tierPoints = [10, 25, 50, 100];

    for (let a = 0; a < arcConfigs.length; a++) {
      const cfg = arcConfigs[a];
      for (let k = 0; k < 6; k++) {
        const th = cfg.start + k * cfg.step;
        const alt = Math.max(4.5, Math.min(25.5, cfg.baseAlt + Math.sin((k / 5) * Math.PI) * cfg.amp));
        const tier = (k === 2 || k === 3) ? Math.min(3, cfg.tier + 1) : cfg.tier;
        const ent = createGemEntity(tier);
        placeOnOrbit(ent, th, alt);
        orbitItems.push({
          kind: 'gem',
          entity: ent,
          theta: th,
          baseAlt: alt,
          alt: alt,
          radius: 2.35,
          points: tierPoints[tier],
          respawnTimer: 0,
          phaseOffset: a * 1.4 + k * 0.55
        });
      }
    }

    // 4 binh xang rai deu 90 do quanh dao
    const fuelAngles = [-1.25, -2.75, -4.25, -5.75];
    const fuelAlts = [13.5, 9.5, 17.0, 11.5];
    for (let f = 0; f < fuelAngles.length; f++) {
      const ent = createFuelEntity();
      placeOnOrbit(ent, fuelAngles[f], fuelAlts[f]);
      orbitItems.push({
        kind: 'fuel',
        entity: ent,
        theta: fuelAngles[f],
        baseAlt: fuelAlts[f],
        alt: fuelAlts[f],
        radius: 2.6,
        respawnTimer: 0,
        phaseOffset: f * 1.6
      });
    }

    // 2 Vong Vang Tang Toc
    const ringAngles = [-2.35, -5.35];
    const ringAlts = [14.5, 16.5];
    for (let r = 0; r < ringAngles.length; r++) {
      const ent = createBoostRingEntity();
      placeOnOrbit(ent, ringAngles[r], ringAlts[r]);
      orbitItems.push({
        kind: 'ring',
        entity: ent,
        theta: ringAngles[r],
        baseAlt: ringAlts[r],
        alt: ringAlts[r],
        radius: 3.3,
        respawnTimer: 0,
        phaseOffset: r * 2.1
      });
    }

    // 4 Dam May Set nguy hiem
    const stormConfigs = [
      { th: -1.62, alt: 19.5 },
      { th: -3.12, alt: 12.0 },
      { th: -4.62, alt: 20.5 },
      { th: -6.08, alt: 15.0 }
    ];
    for (let s = 0; s < stormConfigs.length; s++) {
      const sc = createStormCloudEntity();
      placeOnOrbit(sc.entity, stormConfigs[s].th, stormConfigs[s].alt);
      orbitItems.push({
        kind: 'storm',
        entity: sc.entity,
        bolt: sc.bolt,
        theta: stormConfigs[s].th,
        baseAlt: stormConfigs[s].alt,
        alt: stormConfigs[s].alt,
        radius: 2.75,
        respawnTimer: 0,
        phaseOffset: s * 1.9
      });
    }
  }

  populateOrbit();

  // =========================================================================
  // 8. GIAO DIEN HUD & MAN HINH START / GAME OVER
  // =========================================================================
  const hud = document.createElement('div');
  hud.id = 'aitype-swooop-hud';
  hud.style.cssText = [
    'position:absolute', 'inset:0', 'z-index:45', 'pointer-events:none',
    'font-family:Inter,system-ui,-apple-system,sans-serif', 'user-select:none',
    'overflow:hidden'
  ].join(';');

  hud.innerHTML = [
    '<div style="position:absolute;top:14px;left:16px;display:flex;flex-direction:column;gap:6px;pointer-events:none;">',
    '  <div style="background:rgba(15,23,42,0.72);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:8px 14px;color:#fff;min-width:142px;box-shadow:0 8px 20px rgba(0,0,0,0.22);">',
    '    <div style="font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#93c5fd;font-weight:700;">ĐIỂM SỐ</div>',
    '    <div id="sw-score" style="font-size:26px;font-weight:800;line-height:1.1;color:#fde047;">0</div>',
    '    <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">Kỷ lục: <strong id="sw-best" style="color:#fff;">0</strong> · Ngọc: <strong id="sw-gems" style="color:#67e8f9;">0</strong></div>',
    '  </div>',
    '  <div id="sw-combo" style="display:none;align-self:flex-start;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#fff;font-size:12px;font-weight:800;padding:4px 10px;border-radius:999px;box-shadow:0 4px 12px rgba(239,68,68,0.4);">x2 COMBO</div>',
    '</div>',

    '<div style="position:absolute;top:14px;left:50%;transform:translateX(-50%);width:min(280px,42%);background:rgba(15,23,42,0.72);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.18);border-radius:12px;padding:8px 12px;color:#fff;box-shadow:0 8px 20px rgba(0,0,0,0.22);">',
    '  <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;font-weight:700;letter-spacing:0.8px;margin-bottom:5px;">',
    '    <span style="color:#e2e8f0;">NHIÊN LIỆU</span>',
    '    <span id="sw-fuel-txt" style="color:#86efac;">100%</span>',
    '  </div>',
    '  <div style="height:10px;border-radius:999px;background:rgba(255,255,255,0.16);overflow:hidden;">',
    '    <div id="sw-fuel-bar" style="height:100%;width:100%;border-radius:999px;background:linear-gradient(90deg,#22c55e,#84cc16);transition:width 0.08s linear;"></div>',
    '  </div>',
    '</div>',

    '<div style="position:absolute;top:14px;right:16px;display:flex;gap:8px;pointer-events:auto;">',
    '  <button id="sw-btn-mute" type="button" style="border:1px solid rgba(255,255,255,0.24);background:rgba(15,23,42,0.75);color:#fff;border-radius:10px;padding:7px 11px;font-size:12px;font-weight:700;cursor:pointer;">Âm thanh: Bật</button>',
    '  <button id="sw-btn-restart" type="button" style="border:1px solid rgba(255,255,255,0.24);background:rgba(14,116,144,0.85);color:#fff;border-radius:10px;padding:7px 11px;font-size:12px;font-weight:700;cursor:pointer;">Chơi lại</button>',
    '  <button id="sw-btn-exit" type="button" style="border:1px solid rgba(248,113,113,0.45);background:rgba(185,28,28,0.88);color:#fff;border-radius:10px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;">Thoát Game</button>',
    '</div>',

    '<div id="sw-popups" style="position:absolute;inset:0;pointer-events:none;"></div>',

    '<div id="sw-overlay" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,rgba(15,23,42,0.18),rgba(15,23,42,0.55));pointer-events:auto;">',
    '  <div style="background:rgba(15,23,42,0.86);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,0.22);border-radius:20px;padding:24px 28px;max-width:410px;width:90%;text-align:center;color:#fff;box-shadow:0 20px 50px rgba(0,0,0,0.45);">',
    '    <div style="font-size:11px;font-weight:800;letter-spacing:2px;color:#38bdf8;text-transform:uppercase;">PLAYCANVAS 3D CLONE</div>',
    '    <div id="sw-title" style="font-size:36px;font-weight:900;letter-spacing:2px;margin:4px 0 8px;background:linear-gradient(135deg,#fde047,#fb923c,#ef4444);-webkit-background-clip:text;-webkit-text-fill-color:transparent;">SWOOOP 3D</div>',
    '    <div id="sw-desc" style="font-size:13px;line-height:1.55;color:#cbd5e1;margin-bottom:16px;">Giữ <strong style="color:#fff;">Chuột Trái / Space / W</strong> để bay lên và nhào lộn 360 độ.<br>Thả ra để bổ nhào lấy đà, ăn Ngọc &amp; Bình Xăng, né Mây Sét!</div>',
    '    <div id="sw-stats" style="display:none;background:rgba(255,255,255,0.07);border-radius:12px;padding:10px 14px;margin-bottom:16px;font-size:13px;color:#e2e8f0;"></div>',
    '    <button id="sw-btn-play" type="button" style="width:100%;border:none;border-radius:12px;padding:12px 18px;font-size:15px;font-weight:800;letter-spacing:0.6px;color:#0f172a;background:linear-gradient(135deg,#fde047,#f59e0b);cursor:pointer;box-shadow:0 8px 20px rgba(245,158,11,0.4);">BAY NGAY</button>',
    '  </div>',
    '</div>'
  ].join('');

  hostEl.appendChild(hud);

  const elScore = hud.querySelector('#sw-score');
  const elBest = hud.querySelector('#sw-best');
  const elGems = hud.querySelector('#sw-gems');
  const elCombo = hud.querySelector('#sw-combo');
  const elFuelTxt = hud.querySelector('#sw-fuel-txt');
  const elFuelBar = hud.querySelector('#sw-fuel-bar');
  const elPopups = hud.querySelector('#sw-popups');
  const elOverlay = hud.querySelector('#sw-overlay');
  const elTitle = hud.querySelector('#sw-title');
  const elDesc = hud.querySelector('#sw-desc');
  const elStats = hud.querySelector('#sw-stats');
  const btnPlay = hud.querySelector('#sw-btn-play');
  const btnMute = hud.querySelector('#sw-btn-mute');
  const btnRestart = hud.querySelector('#sw-btn-restart');
  const btnExit = hud.querySelector('#sw-btn-exit');

  function showPopup(text, color) {
    if (!elPopups || state.destroyed) return;
    const p = document.createElement('div');
    p.textContent = text;
    p.style.cssText = [
      'position:absolute', 'left:50%', 'top:34%', 'transform:translate(-50%,0)',
      'font-size:18px', 'font-weight:900', 'color:' + (color || '#fde047'),
      'text-shadow:0 2px 10px rgba(0,0,0,0.65)', 'transition:transform 0.75s ease-out,opacity 0.75s ease-out',
      'opacity:1', 'white-space:nowrap'
    ].join(';');
    elPopups.appendChild(p);
    requestAnimationFrame(function () {
      p.style.transform = 'translate(-50%,-56px) scale(1.08)';
      p.style.opacity = '0';
    });
    setTimeout(function () {
      if (p.parentNode) p.parentNode.removeChild(p);
    }, 800);
  }

  function syncHud() {
    if (elScore) elScore.textContent = String(Math.floor(state.score));
    if (elBest) elBest.textContent = String(bestScore);
    if (elGems) elGems.textContent = String(state.gems);
    if (elCombo) {
      if (state.combo > 1 && state.phase === 'playing') {
        elCombo.style.display = 'inline-block';
        elCombo.textContent = 'x' + state.combo + ' COMBO';
      } else {
        elCombo.style.display = 'none';
      }
    }
    const fuelPct = Math.max(0, Math.min(100, Math.round(state.fuel)));
    if (elFuelTxt) {
      elFuelTxt.textContent = fuelPct + '%';
      elFuelTxt.style.color = fuelPct <= 25 ? '#fca5a5' : (fuelPct <= 50 ? '#fde047' : '#86efac');
    }
    if (elFuelBar) {
      elFuelBar.style.width = fuelPct + '%';
      elFuelBar.style.background = fuelPct <= 25
        ? 'linear-gradient(90deg,#ef4444,#f97316)'
        : (fuelPct <= 50 ? 'linear-gradient(90deg,#f59e0b,#fde047)' : 'linear-gradient(90deg,#22c55e,#84cc16)');
    }
  }

  function startRun() {
    ensureAudio();
    state.phase = 'playing';
    state.theta = 0;
    state.altitude = 14.0;
    state.pitchDeg = 0;
    state.bankDeg = 0;
    state.speed = BASE_SPEED;
    state.holding = false;
    state.fuel = 100;
    state.score = 0;
    state.gems = 0;
    state.loops = 0;
    state.combo = 1;
    state.comboTimer = 0;
    state.loopAccumDeg = 0;
    state.boostTimer = 0;
    state.shakeTime = 0;
    state.invulnTimer = 0;
    state.crashReason = '';
    populateOrbit();
    if (elOverlay) elOverlay.style.display = 'none';
    syncHud();
    showPopup('XUẤT PHÁT!', '#fde047');
  }

  function triggerGameOver(reason) {
    if (state.phase === 'gameover') return;
    state.phase = 'gameover';
    state.holding = false;
    state.crashReason = reason || 'Máy bay chạm mặt biển!';
    state.shakeTime = 0.45;
    state.shakeIntensity = 1.1;
    sfxCrash();

    const pPos = planeOrbitPivot.getPosition();
    for (let i = 0; i < 16; i++) {
      spawnPuff(pPos, 0.7 + Math.random() * 0.7, 0.85, {
        x: (Math.random() - 0.5) * 14,
        y: 3 + Math.random() * 9,
        z: (Math.random() - 0.5) * 14
      });
    }

    const finalScore = Math.floor(state.score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      try { localStorage.setItem(BEST_KEY, String(bestScore)); } catch (_) {}
    }
    syncHud();

    if (elTitle) elTitle.textContent = 'HẠ CÁNH RỒI!';
    if (elDesc) elDesc.textContent = state.crashReason;
    if (elStats) {
      elStats.style.display = 'block';
      elStats.innerHTML =
        'Điểm: <strong style="color:#fde047;">' + finalScore + '</strong> · ' +
        'Kỷ lục: <strong style="color:#fff;">' + bestScore + '</strong><br>' +
        'Ngọc thu thập: <strong style="color:#67e8f9;">' + state.gems + '</strong> · ' +
        'Vòng lộn 360°: <strong style="color:#fb923c;">' + state.loops + '</strong>';
    }
    if (btnPlay) btnPlay.textContent = 'BAY LẠI NGAY (SPACE)';
    if (elOverlay) elOverlay.style.display = 'flex';
  }

  // =========================================================================
  // 9. DIEU KHIEN CHUOT / CAM UNG / BAN PHIM
  // =========================================================================
  function onPointerDown(e) {
    if (state.destroyed || state.phase !== 'playing') return;
    if (e.button !== undefined && e.button !== 0) return;
    ensureAudio();
    state.holding = true;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
  }
  function onPointerUp() {
    state.holding = false;
  }
  function onKeyDown(e) {
    if (state.destroyed) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;

    if (e.code === 'Escape') {
      cleanup();
      return;
    }
    if (e.code === 'KeyM') {
      toggleMute();
      return;
    }
    if (e.code === 'KeyR' && state.phase !== 'title') {
      startRun();
      return;
    }
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      if (state.phase !== 'playing') {
        startRun();
      } else {
        ensureAudio();
        state.holding = true;
      }
    }
  }
  function onKeyUp(e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      state.holding = false;
    }
  }
  function toggleMute() {
    state.muted = !state.muted;
    if (btnMute) btnMute.textContent = state.muted ? 'Âm thanh: Tắt' : 'Âm thanh: Bật';
    if (engineGain && audioCtx) {
      try { engineGain.gain.setValueAtTime(0, audioCtx.currentTime); } catch (_) {}
    }
  }

  if (btnPlay) btnPlay.addEventListener('click', startRun);
  if (btnRestart) btnRestart.addEventListener('click', startRun);
  if (btnMute) btnMute.addEventListener('click', toggleMute);
  if (btnExit) btnExit.addEventListener('click', cleanup);

  if (canvas) {
    canvas.addEventListener('pointerdown', onPointerDown, true);
  }
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // =========================================================================
  // 10. VONG LAP CAP NHAT 60FPS (VAT LY BAY SWOOOP + VA CHAM + CAMERA)
  // =========================================================================
  const tmpPlanePos = new pc.Vec3();
  const tmpCamPos = new pc.Vec3();
  const tmpLookTarget = new pc.Vec3();
  let camCurAlt = 15.0;
  let camCurTheta = 0;

  function onUpdate(dtRaw) {
    if (state.destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, dtRaw || 0.016));
    state.elapsed += dt;

    // Hoat canh moi truong dao: hai dang, coi xay gio, co bay, song bien, may nen
    beaconPivot.rotateLocal(0, 72 * dt, 0);
    windmillBlades.rotateLocal(0, 0, -95 * dt);
    castleFlag.setLocalEulerAngles(0, Math.sin(state.elapsed * 7.5) * 16, 0);
    const foamPulse = 1 + Math.sin(state.elapsed * 2.1) * 0.028;
    foamRing1.setLocalScale(foamPulse, 1, foamPulse);
    const foamPulse2 = 1 + Math.cos(state.elapsed * 1.7) * 0.036;
    foamRing2.setLocalScale(foamPulse2, 1, foamPulse2);
    waterfall.setLocalScale(3.2 + Math.sin(state.elapsed * 9) * 0.14, 11.2, 0.7);
    for (let c = 0; c < bgClouds.length; c++) {
      const bc = bgClouds[c];
      bc.angle += bc.speed * dt;
      bc.entity.setLocalPosition(
        Math.cos(bc.angle) * bc.radius,
        bc.y + Math.sin(state.elapsed * 0.7 + c) * 0.6,
        Math.sin(bc.angle) * bc.radius
      );
    }

    // Quay canh quat & phat khoi
    const propRpm = state.phase === 'playing' ? (state.fuel > 0 ? 1500 : 320) : 950;
    propeller.rotateLocal(0, 0, propRpm * dt);
    scarf.setLocalEulerAngles(Math.sin(state.elapsed * 18) * 12, Math.cos(state.elapsed * 14) * 14, 0);

    // Cap nhat vat ly may bay
    if (state.phase === 'title') {
      state.theta -= (14.5 / ORBIT_RADIUS) * dt;
      state.altitude = 15.5 + Math.sin(state.elapsed * 1.5) * 2.2;
      state.pitchDeg = Math.cos(state.elapsed * 1.5) * 14;
      state.bankDeg = Math.sin(state.elapsed * 1.2) * 8;
      if (engineGain && audioCtx) {
        try { engineGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.08); } catch (_) {}
      }
    } else if (state.phase === 'playing') {
      // Nhien lieu giam dan theo thoi gian (tang toc do giam nhe theo diem)
      const drainRate = 4.6 + Math.min(2.6, state.score / 2500);
      state.fuel = Math.max(0, state.fuel - drainRate * dt);

      if (state.boostTimer > 0) state.boostTimer = Math.max(0, state.boostTimer - dt);
      if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt);
      if (state.comboTimer > 0) {
        state.comboTimer -= dt;
        if (state.comboTimer <= 0) state.combo = 1;
      }

      // Canh bao sap het xang
      if (state.fuel > 0 && state.fuel <= 22) {
        state.lowFuelBeepTimer -= dt;
        if (state.lowFuelBeepTimer <= 0) {
          state.lowFuelBeepTimer = 0.7;
          sfxLowFuel();
        }
      }

      // Giu phim -> ngoc mui bay len & co the nhao lon 360 do; Tha ra -> mui chuoi xuong bo nhao
      const hasFuel = state.fuel > 0.1;
      if (state.holding && hasFuel) {
        const pitchRate = 155;
        state.pitchDeg += pitchRate * dt;
        state.loopAccumDeg += pitchRate * dt;
        if (state.loopAccumDeg >= 345) {
          state.loopAccumDeg -= 360;
          state.loops += 1;
          const bonus = 50 * state.combo;
          state.score += bonus;
          sfxRing();
          showPopup('VÒNG LỘN 360° +' + bonus + '!', '#fb923c');
        }
        state.bankDeg = pc.math.lerp(state.bankDeg, 16, dt * 6);
      } else {
        state.loopAccumDeg = Math.max(0, state.loopAccumDeg - 260 * dt);
        // Chuan hoa goc pitch ve [-180, 180] de ha mui em ai
        let normPitch = ((state.pitchDeg + 180) % 360 + 360) % 360 - 180;
        const targetDive = hasFuel ? -38 : -58;
        normPitch = pc.math.lerp(normPitch, targetDive, dt * (hasFuel ? 3.2 : 4.2));
        state.pitchDeg = normPitch;
        state.bankDeg = pc.math.lerp(state.bankDeg, -14, dt * 5);
      }

      const pitchRad = state.pitchDeg * pc.math.DEG_TO_RAD;
      const sinP = Math.sin(pitchRad);
      const cosP = Math.cos(pitchRad);

      // Bo nhao tang toc, leo cao giam toc nhe -> cam giac swoop rat da tay
      const targetSpeed = BASE_SPEED + (state.boostTimer > 0 ? 11.5 : 0) - sinP * 6.5 + Math.min(6.0, state.score / 1800);
      state.speed = pc.math.lerp(state.speed, Math.max(12.5, Math.min(37.0, targetSpeed)), dt * 3.5);

      // Chuyen dong doc quy dao & do cao
      const forwardTangential = Math.max(0.32, cosP) * state.speed;
      state.theta -= (forwardTangential / ORBIT_RADIUS) * dt;
      state.altitude += sinP * state.speed * 0.72 * dt;
      if (!hasFuel) {
        state.altitude -= 3.6 * dt;
      }

      // Chan tran bau troi em ai
      if (state.altitude > MAX_ALT) {
        state.altitude = MAX_ALT;
        if (sinP > 0) state.pitchDeg = pc.math.lerp(state.pitchDeg, 0, dt * 6);
      }

      // Cong diem bay lien tuc
      state.score += dt * 4.5;

      // Am thanh dong co may bay bien thien theo toc do
      if (engineOsc && engineGain && audioCtx && !state.muted) {
        try {
          const targetFreq = hasFuel ? (54 + state.speed * 1.9 + (state.holding ? 18 : 0)) : 32;
          engineOsc.frequency.setTargetAtTime(targetFreq, audioCtx.currentTime, 0.06);
          engineGain.gain.setTargetAtTime(hasFuel ? 0.042 : 0.01, audioCtx.currentTime, 0.06);
        } catch (_) {}
      }

      // Kiem tra cham mat bien -> Game Over
      if (state.altitude <= MIN_ALT) {
        state.altitude = MIN_ALT;
        triggerGameOver(hasFuel ? 'Máy bay đã đâm xuống mặt biển!' : 'Hết sạch nhiên liệu và rơi xuống biển!');
      }
    } else if (state.phase === 'gameover') {
      if (engineGain && audioCtx) {
        try { engineGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.12); } catch (_) {}
      }
    }

    // Dat vi tri & goc quay may bay tren quy dao
    const px = Math.cos(state.theta) * ORBIT_RADIUS;
    const pz = Math.sin(state.theta) * ORBIT_RADIUS;
    planeOrbitPivot.setLocalPosition(px, state.altitude, pz);
    planeOrbitPivot.setLocalEulerAngles(0, -state.theta * pc.math.RAD_TO_DEG, 0);
    planeBody.setLocalEulerAngles(state.pitchDeg, 0, state.bankDeg);
    planeBody.enabled = state.phase !== 'gameover';

    // Phat khoi duoi canh khi dang bay
    if (state.phase !== 'gameover') {
      trailEmitAccum += dt;
      if (trailEmitAccum >= 0.045) {
        trailEmitAccum = 0;
        const tailWorld = planeBody.getPosition().clone();
        const backDir = planeBody.forward.clone().mulScalar(-1.6);
        tailWorld.add(backDir);
        spawnPuff(tailWorld, state.boostTimer > 0 ? 0.48 : 0.28, 0.65, { x: 0, y: 0.35, z: 0 });
      }
    }

    // Cap nhat khoi hat
    for (let i = 0; i < trailPool.length; i++) {
      const tp = trailPool[i];
      if (!tp.entity.enabled) continue;
      tp.life -= dt;
      if (tp.life <= 0) {
        tp.entity.enabled = false;
        continue;
      }
      const p = tp.entity.getPosition();
      tp.entity.setPosition(p.x + tp.vx * dt, p.y + tp.vy * dt, p.z + tp.vz * dt);
      const frac = tp.life / tp.maxLife;
      const sc = tp.baseScale * (0.35 + (1 - frac) * 1.45) * Math.min(1, frac * 2.2);
      tp.entity.setLocalScale(sc, sc, sc);
    }

    // Cap nhat vat pham tren quy dao + kiem tra va cham
    tmpPlanePos.set(px, state.altitude, pz);
    for (let i = 0; i < orbitItems.length; i++) {
      const it = orbitItems[i];
      if (it.respawnTimer > 0) {
        it.respawnTimer -= dt;
        if (it.respawnTimer <= 0) {
          it.entity.enabled = true;
        }
        continue;
      }

      // Hoat canh xoay & nhap nho
      it.alt = it.baseAlt + Math.sin(state.elapsed * 2.4 + it.phaseOffset) * (it.kind === 'storm' ? 0.65 : 0.45);
      it.entity.setLocalPosition(Math.cos(it.theta) * ORBIT_RADIUS, it.alt, Math.sin(it.theta) * ORBIT_RADIUS);
      if (it.kind === 'gem' || it.kind === 'fuel') {
        it.entity.rotateLocal(0, 110 * dt, 0);
      } else if (it.kind === 'storm' && it.bolt) {
        it.bolt.enabled = Math.sin(state.elapsed * 16 + it.phaseOffset * 3) > 0.72;
      }

      if (state.phase !== 'playing') continue;

      const ip = it.entity.getLocalPosition();
      const dx = tmpPlanePos.x - ip.x;
      const dy = tmpPlanePos.y - ip.y;
      const dz = tmpPlanePos.z - ip.z;
      const hitDist = it.radius + 1.15;
      if (dx * dx + dy * dy + dz * dz <= hitDist * hitDist) {
        if (it.kind === 'gem') {
          it.entity.enabled = false;
          it.respawnTimer = 6.5;
          const pts = it.points * state.combo;
          state.score += pts;
          state.gems += 1;
          state.combo = Math.min(5, state.combo + 1);
          state.comboTimer = 2.6;
          sfxGem(state.combo);
          showPopup('+' + pts + (state.combo > 2 ? ' x' + state.combo : ''), '#67e8f9');
        } else if (it.kind === 'fuel') {
          it.entity.enabled = false;
          it.respawnTimer = 8.5;
          state.fuel = Math.min(100, state.fuel + 34);
          state.score += 30;
          sfxFuel();
          showPopup('NHIÊN LIỆU +34%', '#86efac');
        } else if (it.kind === 'ring') {
          it.entity.enabled = false;
          it.respawnTimer = 9.0;
          state.boostTimer = 2.6;
          state.fuel = Math.min(100, state.fuel + 12);
          state.score += 100 * state.combo;
          sfxRing();
          showPopup('VÒNG VÀNG +' + (100 * state.combo) + ' · TĂNG TỐC!', '#fde047');
        } else if (it.kind === 'storm' && state.invulnTimer <= 0) {
          state.invulnTimer = 1.4;
          state.combo = 1;
          state.comboTimer = 0;
          state.fuel = Math.max(0, state.fuel - 18);
          state.speed = Math.max(13, state.speed - 7);
          state.shakeTime = 0.35;
          state.shakeIntensity = 0.85;
          sfxStorm();
          showPopup('VA MÂY SÉT! -18% XĂNG', '#fca5a5');
          for (let p = 0; p < 6; p++) {
            spawnPuff(tmpPlanePos, 0.65, 0.6, {
              x: (Math.random() - 0.5) * 9,
              y: (Math.random() - 0.5) * 6,
              z: (Math.random() - 0.5) * 9
            });
          }
        }
      }
    }

    // Camera quay theo may bay ben ngoai vong quy dao (goc nhin SWOOOP kinh dien)
    const camAhead = state.phase === 'playing' ? -0.14 : -0.05;
    const desiredTheta = state.theta + camAhead;
    camCurTheta = pc.math.lerp(camCurTheta, desiredTheta, Math.min(1, dt * 6.5));
    camCurAlt = pc.math.lerp(camCurAlt, Math.max(6.5, state.altitude + 2.6), Math.min(1, dt * 4.5));

    const camRad = ORBIT_RADIUS + 25.5;
    let shakeX = 0, shakeY = 0;
    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
      const sMag = state.shakeIntensity * (state.shakeTime / 0.4);
      shakeX = (Math.random() - 0.5) * sMag;
      shakeY = (Math.random() - 0.5) * sMag;
    }

    tmpCamPos.set(
      Math.cos(camCurTheta) * camRad + shakeX,
      camCurAlt + shakeY,
      Math.sin(camCurTheta) * camRad
    );
    const lookTheta = state.theta - 0.12;
    tmpLookTarget.set(
      Math.cos(lookTheta) * (ORBIT_RADIUS - 10.5),
      Math.max(4.5, state.altitude * 0.88),
      Math.sin(lookTheta) * (ORBIT_RADIUS - 10.5)
    );
    gameCamera.setPosition(tmpCamPos);
    gameCamera.lookAt(tmpLookTarget);

    if (gameCamera.camera) {
      const targetFov = 50 + Math.max(0, (state.speed - BASE_SPEED) * 0.55);
      gameCamera.camera.fov = pc.math.lerp(gameCamera.camera.fov, targetFov, dt * 4);
    }

    syncHud();
  }

  app.on('update', onUpdate);
  syncHud();

  // =========================================================================
  // 11. DON DEP & KHOI PHUC NGUYEN TRANG PHONG 3D KHI THOAT
  // =========================================================================
  function cleanup() {
    if (state.destroyed) return;
    state.destroyed = true;

    app.off('update', onUpdate);
    if (canvas) canvas.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);

    try { if (engineOsc) engineOsc.stop(); } catch (_) {}
    try { if (audioCtx) audioCtx.close(); } catch (_) {}
    engineOsc = null;
    engineGain = null;
    audioCtx = null;

    if (hud.parentNode) hud.parentNode.removeChild(hud);
    if (hostEl !== document.body) hostEl.style.position = prevHostPosition;

    try { gameRoot.destroy(); } catch (_) {}
    for (let i = 0; i < createdMaterials.length; i++) {
      try { createdMaterials[i].destroy(); } catch (_) {}
    }
    for (let i = 0; i < createdMeshes.length; i++) {
      try { createdMeshes[i].destroy(); } catch (_) {}
    }

    // Khoi phuc toan bo entity & thiet lap anh sang phong 3D ban dau
    for (let i = 0; i < prevChildrenState.length; i++) {
      const rec = prevChildrenState[i];
      if (rec.entity && !rec.entity._destroyed) {
        rec.entity.enabled = rec.enabled;
      }
    }
    if (prevSceneState.ambient) scene.ambientLight = prevSceneState.ambient;
    if (typeof prevSceneState.exposure === 'number') scene.exposure = prevSceneState.exposure;
    if (typeof prevSceneState.skyboxIntensity === 'number') scene.skyboxIntensity = prevSceneState.skyboxIntensity;
    if (scene.fog && typeof scene.fog === 'object' && prevSceneState.fogType !== null) {
      scene.fog.type = prevSceneState.fogType;
      if (prevSceneState.fogColor) scene.fog.color = prevSceneState.fogColor;
      if (prevSceneState.fogStart !== null) scene.fog.start = prevSceneState.fogStart;
      if (prevSceneState.fogEnd !== null) scene.fog.end = prevSceneState.fogEnd;
    }

    if (service && typeof service.setCameraZoomLocked === 'function') service.setCameraZoomLocked(prevZoomLocked);
    if (service && typeof service.setCameraRotateLocked === 'function') service.setCameraRotateLocked(prevRotateLocked);

    if (window.__SWOOOP_GAME_CLEANUP__ === cleanup) {
      delete window.__SWOOOP_GAME_CLEANUP__;
    }
  }

  window.__SWOOOP_GAME_CLEANUP__ = cleanup;
  app.once('destroy', cleanup);
})(app, root, pc, service);
