/*
 * The 3D of the whack-a-mole quiz (challenge 13): a three.js scene (local bundle three-lib.js — r187, MIT, no CDN) with a rounded board that has nine real
 * holes, four original moles (built from lathe/sphere shapes in code — no model files, no textures) that rise out of the pits with a spring, a mallet that
 * swings onto the tapped hole and small confetti / dust bursts. Texts stay HTML: the game page (whack.js) lays nine buttons over the canvas from
 * `layout()` and pins each mole's sign to the 3D point `onFrame` reports, so the words are crisp, selectable by keyboard and readable by screen readers.
 *
 * Cost control for weak phones: the pixel ratio and the shadows follow an automatic quality level (three steps; it steps down when frames take
 * too long, and up again when they are fast); nothing is drawn while nothing moves (reduced motion) or while the tab is hidden.
 * API: WhackScene.supported(), WhackScene.create({ canvas, container, onLost }) → view (see the end of this file).
 */
(() => {
  'use strict';
  const T = window.THREE;

  const SPACING = 1.16; // distance between holes
  const HOLE_R = 0.41;
  const BOARD_HALF = 1.5 * SPACING + 0.14;
  const SLAB = 0.5; // thickness of the board
  const MOLE_H = 1.2; // height of a mole (head top) above its own base
  const UP = 0.26; // a mole that is up stands this high above its base
  const HIDDEN = -1.95; // where a mole is when it is down: below the board
  const ANCHOR = { y: 0.0, z: 0.47 }; // where a mole's sign is pinned (local to the mole)
  const holeXZ = (i) => ({ x: ((i % 3) - 1) * SPACING, z: (Math.floor(i / 3) - 1) * SPACING });
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  const PAL = {
    light: {
      board: 0xeef3ff, rim: 0xffffff, trim: 0x2f7bf0, pit: 0x2a3566, floor: 0x10162e, shadow: 0.3, key: 0xffffff, keyI: 2.6, hemiSky: 0xffffff, hemiGround: 0xc4cff0, hemiI: 1.6, exposure: 1.05,
      moleTop: 0xa485ff, moleBottom: 0x3d86f2, belly: 0xdcd3ff, ear: 0x8d70f5, nose: 0xf266b3, cheek: 0xff8fc7, hammer: 0x2f6fe0, wood: 0xb98a5a, bright: [0xf5b64a, 0xf266b3, 0x4da3ff, 0x7c5cff], dust: [0xaab4d6, 0xcfd6ee],
    },
    dark: {
      board: 0x2b3a6c, rim: 0x4a5fa3, trim: 0x6a4fe0, pit: 0x080c1c, floor: 0x02040a, shadow: 0.55, key: 0xd6e0ff, keyI: 2.1, hemiSky: 0x93a9ff, hemiGround: 0x1a2142, hemiI: 1.15, exposure: 1.1,
      moleTop: 0xb59fff, moleBottom: 0x5aa8ff, belly: 0xcfc4ff, ear: 0x9d84ff, nose: 0xf482c2, cheek: 0xff8fc7, hammer: 0x62a6ff, wood: 0xc99a68, bright: [0xf5c46a, 0xf482c2, 0x6bb2ff, 0x9a82ff], dust: [0x6b7399, 0x8f98c0],
    },
  };
  const LEVELS = [
    { name: 'low', pixelRatio: 0.75, shadow: 0 },
    { name: 'medium', pixelRatio: 1.5, shadow: 512 },
    { name: 'high', pixelRatio: 2, shadow: 1024 },
  ];

  /** True when this browser can make a WebGL context (the throw-away context is released again). */
  function supported() {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  const color = (hex) => new T.Color(hex);

  /** A radial blob / star as a texture drawn on a small canvas (no image files). */
  function blobTexture(kind) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    if (kind === 'shadow') {
      const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      r.addColorStop(0, 'rgba(0,0,0,0.9)');
      r.addColorStop(0.55, 'rgba(0,0,0,0.45)');
      r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
    } else {
      g.fillStyle = '#fff';
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const r = i % 2 ? 11 : 28;
        g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
    }
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    return tex;
  }

  function create({ canvas, container, onLost = () => {} }) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      onLost();
    });

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(30, 1, 0.1, 80);
    const hemi = new T.HemisphereLight(0xffffff, 0x888899, 1.2);
    const key = new T.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3.2, 7, 4.5);
    key.shadow.camera.left = key.shadow.camera.bottom = -3.4;
    key.shadow.camera.right = key.shadow.camera.top = 3.4;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 16;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(hemi, key);

    /* ───────── the board: a rounded slab with nine holes, a rim around each and a pit below ───────── */
    const materials = {
      board: new T.MeshStandardMaterial({ roughness: 0.78, metalness: 0 }),
      rim: new T.MeshStandardMaterial({ roughness: 0.55, metalness: 0 }),
      pit: new T.MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: T.BackSide }),
      floor: new T.MeshBasicMaterial(),
      shadow: new T.MeshBasicMaterial({ map: blobTexture('shadow'), transparent: true, depthWrite: false, opacity: 0.3 }),
      belly: new T.MeshStandardMaterial({ roughness: 0.7 }),
      ear: new T.MeshStandardMaterial({ roughness: 0.7 }),
      nose: new T.MeshStandardMaterial({ roughness: 0.35 }),
      cheek: new T.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.55 }),
      white: new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }),
      pupil: new T.MeshStandardMaterial({ color: 0x0b1b3f, roughness: 0.25 }),
      body: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
      hammerHead: new T.MeshStandardMaterial({ roughness: 0.45 }),
      hammerHandle: new T.MeshStandardMaterial({ roughness: 0.7 }),
      trim: new T.MeshStandardMaterial({ roughness: 0.5 }),
      head: new T.MeshStandardMaterial({ roughness: 0.6 }),
    };

    const outline = new T.Shape();
    const r = 0.36;
    const hw = BOARD_HALF;
    outline.moveTo(-hw + r, -hw);
    outline.lineTo(hw - r, -hw);
    outline.quadraticCurveTo(hw, -hw, hw, -hw + r);
    outline.lineTo(hw, hw - r);
    outline.quadraticCurveTo(hw, hw, hw - r, hw);
    outline.lineTo(-hw + r, hw);
    outline.quadraticCurveTo(-hw, hw, -hw, hw - r);
    outline.lineTo(-hw, -hw + r);
    outline.quadraticCurveTo(-hw, -hw, -hw + r, -hw);
    for (let i = 0; i < 9; i++) {
      const { x, z } = holeXZ(i);
      const hole = new T.Path();
      hole.absarc(x, -z, HOLE_R, 0, Math.PI * 2, true); // the slab is turned flat below: shape y = −world z
      outline.holes.push(hole);
    }
    const SLAB = 0.42;
    const slabGeometry = new T.ExtrudeGeometry(outline, { depth: SLAB, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 36 });
    slabGeometry.rotateX(-Math.PI / 2);
    slabGeometry.translate(0, -SLAB, 0);
    const slab = new T.Mesh(slabGeometry, materials.board);
    slab.receiveShadow = true;
    slab.castShadow = true;
    scene.add(slab);
    // a coloured base under the board (the one splash of colour besides the moles)
    const base = new T.Mesh(new T.ExtrudeGeometry(outline, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.1, bevelSegments: 3, curveSegments: 36 }), materials.trim);
    base.geometry.rotateX(-Math.PI / 2);
    base.geometry.translate(0, -SLAB - 0.14, 0);
    scene.add(base);

    const shadowBlob = new T.Mesh(new T.PlaneGeometry(BOARD_HALF * 2 + 1.8, BOARD_HALF * 2 + 1.8), materials.shadow);
    shadowBlob.rotation.x = -Math.PI / 2;
    shadowBlob.position.set(0.1, -SLAB - 0.34, 0.25);
    scene.add(shadowBlob);

    const pitGeometry = new T.CylinderGeometry(HOLE_R, HOLE_R, SLAB, 28, 1, true);
    const rimGeometry = new T.TorusGeometry(HOLE_R + 0.035, 0.06, 12, 44);
    const floorGeometry = new T.CircleGeometry(HOLE_R, 28);
    for (let i = 0; i < 9; i++) {
      const { x, z } = holeXZ(i);
      const pit = new T.Mesh(pitGeometry, materials.pit);
      pit.position.set(x, -SLAB / 2, z);
      const rim = new T.Mesh(rimGeometry, materials.rim);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, 0.012, z);
      rim.receiveShadow = true;
      const floor = new T.Mesh(floorGeometry, materials.floor);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(x, -SLAB + 0.02, z);
      scene.add(pit, rim, floor);
    }

    /* ───────── moles ───────── */
    const torsoPoints = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      torsoPoints.push(new T.Vector2(0.37 * Math.pow(Math.sin(Math.PI * t), 0.55) + 0.0001, -0.1 + 0.95 * t));
    }
    const bodyGeometry = new T.LatheGeometry(torsoPoints, 30);
    const paintBody = (pal) => {
      const pos = bodyGeometry.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const top = color(pal.moleTop);
      const bottom = color(pal.moleBottom);
      const mix = new T.Color();
      for (let v = 0; v < pos.count; v++) {
        mix.copy(bottom).lerp(top, clamp01((pos.getY(v) + 0.1) / 0.95));
        colors.set([mix.r, mix.g, mix.b], v * 3);
      }
      bodyGeometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    };
    const ball = (radius, material, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const mesh = new T.Mesh(new T.SphereGeometry(radius, 18, 14), material);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      return mesh;
    };
    const HEAD_Y = 0.8;
    function makeMole() {
      const group = new T.Group();
      const tilt = new T.Group(); // leans toward the player a little
      tilt.rotation.x = 0.1;
      group.add(tilt);
      const body = new T.Mesh(bodyGeometry, materials.body);
      body.castShadow = true;
      body.receiveShadow = true;
      const head = ball(0.38, materials.head, 0, HEAD_Y, 0, 1, 0.96, 0.96);
      head.receiveShadow = true;
      const belly = ball(0.25, materials.belly, 0, 0.3, 0.2, 1, 1.25, 0.65);
      const earL = ball(0.105, materials.ear, -0.27, HEAD_Y + 0.28, -0.03);
      const earR = ball(0.105, materials.ear, 0.27, HEAD_Y + 0.28, -0.03);
      const eyes = [-1, 1].map((s) => {
        const eye = new T.Group();
        eye.position.set(s * 0.15, HEAD_Y + 0.08, 0.3);
        eye.add(ball(0.105, materials.white, 0, 0, 0, 1, 1.1, 0.7), ball(0.058, materials.pupil, s * 0.012, -0.005, 0.07), ball(0.02, materials.white, s * 0.03, 0.025, 0.115));
        return eye;
      });
      const nose = ball(0.095, materials.nose, 0, HEAD_Y - 0.06, 0.365, 1.25, 0.85, 0.9);
      const cheeks = [-1, 1].map((s) => ball(0.07, materials.cheek, s * 0.255, HEAD_Y - 0.08, 0.25, 1, 0.65, 0.5));
      const teeth = [-1, 1].map((s) => {
        const tooth = new T.Mesh(new T.BoxGeometry(0.075, 0.1, 0.035), materials.white);
        tooth.position.set(s * 0.04, HEAD_Y - 0.17, 0.35);
        return tooth;
      });
      const arms = [-1, 1].map((s) => ball(0.1, materials.ear, s * 0.4, 0.22, 0.34, 1, 1.15, 0.9));
      tilt.add(body, head, belly, earL, earR, ...eyes, nose, ...cheeks, ...teeth, ...arms);
      group.visible = false;
      scene.add(group);
      return { group, tilt, eyes, hole: -1, h: HIDDEN, v: 0, target: HIDDEN, state: 'down', squash: 1, spin: 0, shake: 0, seed: Math.random() * 6, blink: 1, nextBlink: 1 + Math.random() * 3 };
    }
    const moles = [0, 1, 2, 3].map(makeMole);

    /* ───────── mallet and bursts ───────── */
    const mallet = new T.Group();
    const malletPivot = new T.Group();
    const handle = new T.Mesh(new T.CylinderGeometry(0.06, 0.07, 1.25, 12), materials.hammerHandle);
    handle.position.y = -0.62;
    const head = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 0.62, 22), materials.hammerHead);
    head.rotation.z = Math.PI / 2;
    head.position.y = -1.2;
    head.castShadow = true;
    malletPivot.add(handle, head);
    mallet.add(malletPivot);
    mallet.visible = false;
    scene.add(mallet);
    const swing = { t: 1, hole: 0 };

    const COUNT = 90;
    const particleGeometry = new T.BufferGeometry();
    const pPos = new Float32Array(COUNT * 3).fill(-50);
    const pCol = new Float32Array(COUNT * 3);
    particleGeometry.setAttribute('position', new T.BufferAttribute(pPos, 3));
    particleGeometry.setAttribute('color', new T.BufferAttribute(pCol, 3));
    const particles = new T.Points(particleGeometry, new T.PointsMaterial({ size: 0.2, map: blobTexture('star'), vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true, alphaTest: 0.05 }));
    particles.frustumCulled = false;
    scene.add(particles);
    const pVel = new Float32Array(COUNT * 3);
    const pLife = new Float32Array(COUNT);
    const pGravity = new Float32Array(COUNT);

    /* ───────── palette, motion, quality ───────── */
    let motion = true;
    let palette = PAL.light;
    function setTheme(dark) {
      palette = dark ? PAL.dark : PAL.light;
      const p = palette;
      materials.board.color.set(p.board);
      materials.rim.color.set(p.rim);
      materials.pit.color.set(p.pit);
      materials.floor.color.set(p.floor);
      materials.shadow.opacity = p.shadow;
      materials.belly.color.set(p.belly);
      materials.ear.color.set(p.ear);
      materials.nose.color.set(p.nose);
      materials.cheek.color.set(p.cheek);
      materials.hammerHead.color.set(p.hammer);
      materials.hammerHandle.color.set(p.wood);
      materials.trim.color.set(p.trim);
      materials.head.color.set(p.moleTop);
      hemi.color.set(p.hemiSky);
      hemi.groundColor.set(p.hemiGround);
      hemi.intensity = p.hemiI;
      key.color.set(p.key);
      key.intensity = p.keyI;
      renderer.toneMappingExposure = p.exposure;
      paintBody(p);
      needsRender = true;
    }

    const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    let level = coarse ? 1 : 2;
    const maxLevel = level;
    function applyLevel(next) {
      level = Math.max(0, Math.min(maxLevel, next));
      const spec = LEVELS[level];
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, spec.pixelRatio));
      const shadows = spec.shadow > 0;
      if (renderer.shadowMap.enabled !== shadows) scene.traverse((o) => o.material && (Array.isArray(o.material) ? o.material.forEach((m) => (m.needsUpdate = true)) : (o.material.needsUpdate = true)));
      renderer.shadowMap.enabled = shadows;
      key.castShadow = shadows;
      if (shadows) {
        key.shadow.mapSize.set(spec.shadow, spec.shadow);
        key.shadow.map?.dispose();
        key.shadow.map = null;
      }
      size();
    }

    /* ───────── camera: always the whole board, whatever the size of the box ───────── */
    const ELEVATION = (58 * Math.PI) / 180;
    const TARGET = new T.Vector3(0, 0.3, 0.08);
    const DIRECTION = new T.Vector3(0, Math.sin(ELEVATION), Math.cos(ELEVATION));
    const FIT = [];
    for (const sx of [-1, 1]) {
      FIT.push(new T.Vector3(sx * (BOARD_HALF + 0.12), -SLAB - 0.3, BOARD_HALF + 0.12), new T.Vector3(sx * (BOARD_HALF + 0.1), 0.05, -BOARD_HALF - 0.05), new T.Vector3(sx * (SPACING + 0.46), MOLE_H + UP + 0.2, -SPACING));
    }
    const probe = new T.Vector3();
    let width = 1;
    let height = 1;
    function place(distance) {
      camera.position.copy(TARGET).addScaledVector(DIRECTION, distance);
      camera.lookAt(TARGET);
      camera.updateMatrixWorld(true);
    }
    function fits() {
      return FIT.every((point) => {
        probe.copy(point).project(camera);
        return Math.abs(probe.x) <= 0.97 && Math.abs(probe.y) <= 0.97;
      });
    }
    function fitCamera() {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      let lo = 4;
      let hi = 70;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        place(mid);
        if (fits()) hi = mid;
        else lo = mid;
      }
      place(hi);
    }
    const toPx = (v) => {
      probe.copy(v).project(camera);
      return { x: (probe.x * 0.5 + 0.5) * width, y: (-probe.y * 0.5 + 0.5) * height };
    };
    const corner = new T.Vector3();
    const holeRects = [];
    function computeLayout() {
      for (let i = 0; i < 9; i++) {
        const { x, z } = holeXZ(i);
        let left = Infinity;
        let right = -Infinity;
        let top = Infinity;
        let bottom = -Infinity;
        for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const p = toPx(corner.set(x + (dx * SPACING) / 2, 0, z + (dz * SPACING) / 2));
          left = Math.min(left, p.x);
          right = Math.max(right, p.x);
          top = Math.min(top, p.y);
          bottom = Math.max(bottom, p.y);
        }
        const rim = toPx(corner.set(x, 0, z + ANCHOR.z)); // the board's surface at the depth of the signs: a sign is cut off below it
        const w = right - left;
        holeRects[i] = { left, top: top - w * 0.2, width: w, height: bottom - top + w * 0.2, rimY: rim.y };
      }
    }

    function size() {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      renderer.setSize(width, height, false);
      fitCamera();
      computeLayout();
      needsRender = true;
    }

    /* ───────── animation ───────── */
    let needsRender = true;
    let active = true;
    let raf = 0;
    let last = 0;
    const STATE_TARGET = { down: HIDDEN, up: UP, hit: UP - 0.16, cheer: UP, oops: UP };
    function setState(index, state) {
      const m = moles[index];
      if (!m || m.state === state) return;
      m.state = state;
      m.target = STATE_TARGET[state];
      m.group.visible = true;
      if (state === 'cheer') {
        m.v = motion ? 4.2 : 0;
        m.spin = motion ? 1 : 0;
      } else if (state === 'oops') m.shake = motion ? 1 : 0;
      else if (state === 'hit') m.squash = motion ? 0.8 : 1;
      if (!motion) {
        m.h = m.target;
        m.v = 0;
        m.squash = 1;
      }
      needsRender = true;
      kick();
    }
    function placeMole(index, hole) {
      const m = moles[index];
      const { x, z } = holeXZ(hole);
      m.hole = hole;
      m.group.position.set(x, HIDDEN, z);
      m.h = HIDDEN;
      m.v = 0;
      m.target = HIDDEN;
      m.state = 'down';
      m.squash = 1;
      m.spin = 0;
      m.shake = 0;
      m.group.rotation.set(0, 0, 0);
      m.group.visible = true;
      needsRender = true;
    }
    function clearMoles() {
      for (const m of moles) {
        m.group.visible = false;
        m.hole = -1;
        m.state = 'down';
      }
      needsRender = true;
    }

    function burst(hole, kind) {
      if (!motion) return;
      const { x, z } = holeXZ(hole);
      const colors = kind === 'ok' ? palette.bright : palette.dust;
      const n = kind === 'ok' ? 30 : 16;
      let made = 0;
      for (let i = 0; i < COUNT && made < n; i++) {
        if (pLife[i] > 0) continue;
        made++;
        const angle = Math.random() * Math.PI * 2;
        const speed = kind === 'ok' ? 1.4 + Math.random() * 2.4 : 0.5 + Math.random() * 1.1;
        pPos.set([x + Math.cos(angle) * 0.2, MOLE_H * 0.8, z + Math.sin(angle) * 0.2], i * 3);
        pVel.set([Math.cos(angle) * speed, (kind === 'ok' ? 2.8 : 1.1) + Math.random() * 2, Math.sin(angle) * speed + 0.3], i * 3);
        pLife[i] = (kind === 'ok' ? 0.9 : 0.7) + Math.random() * 0.3;
        pGravity[i] = kind === 'ok' ? 6 : 2.2;
        const c = color(colors[Math.floor(Math.random() * colors.length)]);
        pCol.set([c.r, c.g, c.b], i * 3);
      }
      particleGeometry.attributes.color.needsUpdate = true;
      needsRender = true;
      kick();
    }
    function hit(hole) {
      if (!motion) return;
      const { x, z } = holeXZ(hole);
      mallet.position.set(x, 1.95, z + 1.0);
      swing.t = 0;
      swing.hole = hole;
      mallet.visible = true;
      needsRender = true;
      kick();
    }

    const worldPoint = new T.Vector3();
    const anchors = [];
    function measure() {
      for (let i = 0; i < moles.length; i++) {
        const m = moles[i];
        if (m.hole < 0) {
          anchors[i] = null;
          continue;
        }
        // the sign follows the mole's height, not its sway: it stands still while the mole waits (clicks and taps hit a steady target)
        const { x, z } = holeXZ(m.hole);
        const p = toPx(worldPoint.set(x, m.h + ANCHOR.y, z + ANCHOR.z));
        const rimY = holeRects[m.hole]?.rimY ?? p.y;
        anchors[i] = { hole: m.hole, x: p.x, y: p.y, clip: Math.max(0, p.y - rimY), h: m.h };
      }
      view.onFrame?.(anchors);
    }

    /** Moves everything by `dt` seconds. Returns 2 while something really moves (springs, mallet, bursts), 1 when only the idle sway keeps going, 0 at rest. */
    function update(dt, time) {
      let busy = false;
      let sway = false;
      for (const m of moles) {
        if (m.hole < 0) continue;
        const wobble = motion && level > 0 && m.state === 'up'; // no idle sway at the lightest level: a weak device then draws only when something really moves
        if (motion) {
          const diff = m.target - m.h;
          if (Math.abs(diff) > 0.002 || Math.abs(m.v) > 0.02) {
            m.v += (diff * 300 - m.v * 17) * dt;
            m.h += m.v * dt;
            busy = true;
          } else {
            m.h = m.target;
            m.v = 0;
          }
          m.squash += ((m.state === 'hit' ? 0.8 : 1) - m.squash) * Math.min(1, dt * 14);
          if (Math.abs(m.squash - (m.state === 'hit' ? 0.8 : 1)) > 0.003) busy = true;
          if (m.spin > 0) {
            m.spin = Math.max(0, m.spin - dt * 1.7);
            busy = true;
          }
          if (m.shake > 0) {
            m.shake = Math.max(0, m.shake - dt * 2.2);
            busy = true;
          }
        } else {
          m.h = m.target;
          m.squash = 1;
        }
        const lean = wobble ? Math.sin(time * 1.7 + m.seed) * 0.05 : 0;
        const body = m.group;
        body.position.y = m.h;
        body.scale.set(1 + (1 - m.squash) * 0.7, m.squash, 1 + (1 - m.squash) * 0.7);
        body.rotation.y = lean + (m.spin ? (1 - m.spin) * Math.PI * 2 : 0);
        body.rotation.z = m.shake ? Math.sin(time * 38) * 0.32 * m.shake : lean * 0.6;
        if (wobble) sway = true; // the idle sway keeps the frames coming (not with reduced motion)
        // blinking
        m.nextBlink -= dt;
        if (motion && m.nextBlink <= 0) {
          m.blink = 0.1;
          m.nextBlink = 2.2 + Math.random() * 3.2;
        }
        m.blink += (1 - m.blink) * Math.min(1, dt * 18);
        for (const eye of m.eyes) eye.scale.y = m.blink;
        m.group.visible = m.h > HIDDEN + 0.02 || m.target > HIDDEN;
      }
      if (swing.t < 1) {
        swing.t = Math.min(1, swing.t + dt / 0.36);
        const k = swing.t < 0.6 ? (swing.t / 0.6) ** 2 : 1;
        malletPivot.rotation.x = 1.95 - 1.1 * k;
        mallet.scale.setScalar(swing.t > 0.85 ? Math.max(0, 1 - (swing.t - 0.85) / 0.15) : 1);
        if (swing.t >= 1) mallet.visible = false;
        busy = true;
      }
      let alive = false;
      for (let i = 0; i < COUNT; i++) {
        if (pLife[i] <= 0) continue;
        alive = true;
        pLife[i] -= dt;
        if (pLife[i] <= 0) {
          pPos.set([0, -50, 0], i * 3);
          continue;
        }
        pVel[i * 3 + 1] -= pGravity[i] * dt;
        pPos[i * 3] += pVel[i * 3] * dt;
        pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
        pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      }
      if (alive) {
        particleGeometry.attributes.position.needsUpdate = true;
        busy = true;
      }
      return busy ? 2 : sway ? 1 : 0;
    }

    const stats = { quality: LEVELS[level].name, pixelRatio: 1, fps: 0, frames: 0, resizes: 0, downgrades: 0, upgrades: 0, context: 'webgl' };
    /*
     * Quality follows the speed of the frames that really animate (a mole rising, the mallet, a burst; the idle sway is drawn at half rate and is not measured):
     * 12 of them average over 32 ms twice in a row → one level lighter (lower pixel ratio, then no shadows); under 18.5 ms six times in a row (and 30 s after
     * the last step down, never on a touch screen) → one level heavier again.
     */
    let frameTimes = 0;
    let frameCount = 0;
    let slow = 0;
    let fast = 0;
    let lastDown = -Infinity;
    function track(dt, now) {
      frameTimes += dt;
      frameCount += 1;
      if (frameCount < 12) return;
      const average = frameTimes / frameCount;
      stats.fps = Math.round(1 / average);
      frameTimes = 0;
      frameCount = 0;
      if (average > 0.032) {
        slow += 1;
        fast = 0;
      } else if (average < 0.0185) {
        fast += 1;
        slow = 0;
      } else slow = fast = 0;
      if (slow >= 2 && level > 0) {
        applyLevel(level - 1);
        stats.downgrades += 1;
        lastDown = now;
        slow = 0;
      } else if (fast >= 6 && level < maxLevel && now - lastDown > 30000) {
        applyLevel(level + 1);
        stats.upgrades += 1;
        fast = 0;
      }
      stats.quality = LEVELS[level].name;
    }

    let lastRender = 0;
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      const state = update(dt, now / 1000);
      // idle sway only: half the frame rate is plenty (and saves a phone's battery)
      if (!(state === 2 || needsRender || (state === 1 && now - lastRender >= 32))) return;
      needsRender = false;
      lastRender = now;
      renderer.render(scene, camera);
      measure();
      stats.frames += 1;
      stats.pixelRatio = renderer.getPixelRatio();
      if (state === 2) track(dt, now);
    }
    function kick() {
      if (!raf && active) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    }

    const view = {
      canvas,
      onFrame: null,
      stats: () => ({ ...stats, level: LEVELS[level].name, motion }),
      layout: () => holeRects.map((rect) => ({ ...rect })),
      resize() {
        stats.resizes += 1;
        size();
        kick();
      },
      setTheme,
      setMotion(on) {
        motion = Boolean(on);
        if (!motion) for (const m of moles) (m.h = m.target), (m.v = 0), (m.squash = 1), (m.spin = 0), (m.shake = 0);
        needsRender = true;
        kick();
      },
      setLevel(next) {
        applyLevel(next);
        kick();
      },
      setActive(on) {
        active = on;
        if (!on) {
          cancelAnimationFrame(raf);
          raf = 0;
        } else {
          needsRender = true;
          kick();
        }
      },
      placeMole,
      setState,
      clearMoles,
      hit,
      burst,
      holeOf: (index) => moles[index]?.hole ?? -1,
      moleHeight: (index) => moles[index]?.h ?? HIDDEN,
      dispose() {
        cancelAnimationFrame(raf);
        raf = 0;
        renderer.dispose();
      },
    };

    setTheme(false);
    applyLevel(level);
    kick();
    return view;
  }

  window.WhackScene = { supported, create };
})();
