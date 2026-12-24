// ── globe-hand-3d.js ─ Easter egg 3D: mano esculpida que equilibra el globo ──
// Carga three.js + GLTFLoader bajo demanda y renderiza una mano anatómica real
// (malla CC0 de Blender Studio Human Base Meshes, una sola pieza con esqueleto)
// en arcilla blanca mate. El índice se extiende ligeramente doblado para
// sostener el globo; medio, anular y meñique se recogen y el pulgar queda
// erguido a la derecha. La mano gira ligeramente de perfil.
// Si three.js, GLTFLoader o el GLB no están disponibles, globe-hand.js usa la
// mano SVG. Fuerza el fallback SVG con: window._manaGlobeHand2D = true

(function () {
  var THREE_URL = 'https://unpkg.com/three@0.128.0/build/three.min.js';
  var GLTF_LOADER_URL = 'https://unpkg.com/three@0.128.0/examples/js/loaders/GLTFLoader.js';
  var FOV = 38;
  var VIEW_DIST = 14;                 // distancia de la cámara a la yema
  var VIEW_POS = [0, 4.5, 22];        // punto de vista algo elevado, casi frontal
  var VIEW_TARGET = [0, 1.6, 0];
  var TIP_FRAC = { x: 0.37, y: 0.14 }; // yema dentro del lienzo (misma
                                        // convención que la mano SVG)
  var BASE_HAND_Y = -2.5;

  // Orientación base de la mano: palma hacia arriba (ligeramente hacia la
  // cámara) y dedos apuntando arriba-izquierda, de forma que el antebrazo
  // cae abajo-derecha en el plano de la pantalla y la mano se lee de perfil.
  var HAND_FINGER_DIR = [-0.86, 0.51, 0.04];
  var HAND_PALM_NORMAL = [0.16, 0.94, 0.30];
  var baseHandQuat = null, leanQuat = null;

  // Escala del modelo (m) al espacio de la escena y centro de la muñeca.
  var MODEL_SCALE = 7.0;
  var MODEL_WRIST_Y = 0.80;
  var MODEL_WRIST_X = 0.09;

  // Deltas de rotación local (radianes) sobre el esqueleto en reposo.
  // +X flexiona el dedo hacia la palma (según el rig).
  var BONE_POSE = {
    forearm: [0.0, 0.0, 0.0],
    hand: [0.06, 0.04, -0.04],
    index_01: [0.12, 0.0, -0.07],
    index_02: [0.28, 0.0, 0.0],
    index_03: [0.18, 0.0, 0.0],
    middle_01: [0.50, 0.0, -0.04],
    middle_02: [1.06, 0.0, 0.0],
    middle_03: [0.84, 0.0, 0.0],
    ring_01: [0.58, 0.0, -0.02],
    ring_02: [1.12, 0.0, 0.0],
    ring_03: [0.86, 0.0, 0.0],
    pinky_01: [0.64, 0.0, 0.02],
    pinky_02: [1.12, 0.0, 0.0],
    pinky_03: [0.86, 0.0, 0.0],
    thumb_01: [-0.14, -0.16, -0.24],
    thumb_02: [0.14, 0.02, 0.0],
    thumb_03: [0.10, 0.0, 0.0]
  };

  // Huesos que ceden un poco con el impacto del guantazo (muelles).
  var SPRING_BONES = [
    { name: 'index_02', flex: 0.0 },
    { name: 'index_03', flex: 0.0 },
    { name: 'middle_02', flex: 0.50 },
    { name: 'middle_03', flex: 0.50 },
    { name: 'ring_02', flex: 0.50 },
    { name: 'ring_03', flex: 0.50 },
    { name: 'pinky_02', flex: 0.50 },
    { name: 'pinky_03', flex: 0.50 }
  ];

  // Base del script para resolver assets/hand.glb tanto en /site/ como en docs.
  var SCRIPT_BASE = (function () {
    try {
      var src = document.currentScript && document.currentScript.src;
      if (!src) {
        var ss = document.getElementsByTagName('script');
        for (var i = 0; i < ss.length; i++) {
          if (/globe-hand-3d\.js/.test(ss[i].src)) { src = ss[i].src; break; }
        }
      }
      if (src) return src.replace(/\/js\/[^/?#]+(\?[^#]*)?(#.*)?$/, '/');
    } catch (e) {}
    return (location.origin || '') + '/';
  })();
  var HAND_URL = SCRIPT_BASE + 'assets/hand.glb';

  var loadPromise = null, loaded = false, broken = false, handGltf = null;
  var renderer = null, scene = null, camera = null;
  var handGroup = null, tipAnchor = null, fingerAnchors = null, springBones = null;
  var rafId = null, running = false, startTime = 0, lastFrameT = 0;
  var lastW = 0, lastH = 0;

  var _euler = null, _quat = null, _zAxis = null;

  // ── muelles del cameo ─────────────────────────────────────────────────
  var springs = null;
  function makeSpring(k, c) { return { x: 0, v: 0, k: k, c: c }; }
  function resetSprings() {
    springs = {
      dip: makeSpring(110, 14),
      lean: makeSpring(85, 11),
      curl: makeSpring(140, 16)
    };
  }
  resetSprings();
  function stepSpring(s, dt) {
    var a = -s.k * s.x - s.c * s.v;
    s.v += a * dt;
    s.x += s.v * dt;
  }

  function now() {
    return (typeof performance !== 'undefined' ? performance.now() : Date.now());
  }

  // ── carga diferida: three.js + GLTFLoader + hand.glb ──────────────────
  function appendScript(src, onload, onerror) {
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = onload;
    s.onerror = onerror;
    document.head.appendChild(s);
  }

  function preload() {
    if (loaded && handGltf) return Promise.resolve(true);
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(function (resolve, reject) {
      function fail(err) {
        loadPromise = null;
        reject(err instanceof Error ? err : new Error('No se pudo cargar la mano 3D'));
      }
      function parseGlb() {
        fetch(HAND_URL, { cache: 'force-cache' }).then(function (r) {
          if (!r.ok) throw new Error('hand.glb HTTP ' + r.status);
          return r.arrayBuffer();
        }).then(function (buf) {
          try {
            new THREE.GLTFLoader().parse(buf, '', function (gltf) {
              handGltf = gltf;
              loaded = true;
              resolve(true);
            }, fail);
          } catch (e) { fail(e); }
        }).catch(fail);
      }
      function loadLoader() {
        if (THREE.GLTFLoader) return parseGlb();
        appendScript(GLTF_LOADER_URL, function () {
          if (THREE.GLTFLoader) parseGlb();
          else fail(new Error('GLTFLoader no disponible'));
        }, function () { fail(new Error('GLTFLoader no se pudo cargar')); });
      }
      function afterThree() { loadLoader(); }
      if (typeof THREE !== 'undefined') return afterThree();
      appendScript(THREE_URL, afterThree, function () {
        fail(new Error('three.js no se pudo cargar'));
      });
    });
    loadPromise.catch(function () {}); // el fallo se reintenta en la próxima llamada
    return loadPromise;
  }

  function computeBaseQuat() {
    if (baseHandQuat || typeof THREE === 'undefined') return;
    var y = new THREE.Vector3(HAND_FINGER_DIR[0], HAND_FINGER_DIR[1], HAND_FINGER_DIR[2]).normalize();
    var z = new THREE.Vector3(HAND_PALM_NORMAL[0], HAND_PALM_NORMAL[1], HAND_PALM_NORMAL[2]);
    z.addScaledVector(y, -z.dot(y)).normalize();
    var x = new THREE.Vector3().crossVectors(y, z).normalize();
    var m = new THREE.Matrix4().makeBasis(x, y, z);
    baseHandQuat = new THREE.Quaternion().setFromRotationMatrix(m);
    leanQuat = new THREE.Quaternion();
    _zAxis = new THREE.Vector3(0, 0, 1);
  }

  function isLoaded() { return loaded && typeof THREE !== 'undefined' && !!handGltf; }
  function isUsable() { return isLoaded() && !broken; }

  // ── la mano (malla anatómica GLB en arcilla blanca) ───────────────────
  function createHand() {
    if (!handGltf) throw new Error('hand.glb no está cargado');
    _euler = new THREE.Euler();
    _quat = new THREE.Quaternion();

    var clay = new THREE.MeshStandardMaterial({
      color: 0xf2efe9,
      roughness: 0.90,
      metalness: 0.0,
      skinning: true
    });

    var cuffMat = new THREE.MeshStandardMaterial({
      color: 0x121316,
      roughness: 0.84,
      metalness: 0.0
    });
    var cuffEdgeMat = new THREE.MeshStandardMaterial({
      color: 0x202126,
      roughness: 0.76,
      metalness: 0.0
    });

    var hand = new THREE.Group();
    var model = handGltf.scene;
    if (model.parent) model.parent.remove(model);

    // El GLB es una mano derecha; se espeja en X para tener el pulgar a la
    // derecha (vista de palma) y se escala / centra en la muñeca.
    var holder = new THREE.Group();
    holder.scale.set(-MODEL_SCALE, MODEL_SCALE, MODEL_SCALE);
    holder.position.set(MODEL_SCALE * MODEL_WRIST_X, -MODEL_SCALE * MODEL_WRIST_Y, 0);
    holder.add(model);
    hand.add(holder);

    var bonesByName = {};
    model.traverse(function (o) {
      if (o.isMesh) {
        o.material = clay;
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
      if (o.isBone) {
        if (!o.userData.baseQ) o.userData.baseQ = o.quaternion.clone();
        bonesByName[o.name] = o;
      }
    });

    function setBone(name, extraX) {
      var bone = bonesByName[name];
      if (!bone) return;
      var rot = BONE_POSE[name] || null;
      if (!rot && !extraX) {
        bone.quaternion.copy(bone.userData.baseQ);
        return;
      }
      var rx = (rot ? rot[0] : 0) + (extraX || 0);
      var ry = rot ? rot[1] : 0;
      var rz = rot ? rot[2] : 0;
      _euler.set(rx, ry, rz, 'XYZ');
      _quat.setFromEuler(_euler);
      bone.quaternion.copy(bone.userData.baseQ).multiply(_quat);
    }

    // Pose estática inicial.
    Object.keys(BONE_POSE).forEach(function (name) { setBone(name, 0); });
    // Guardar las referencias que absorberán el impacto.
    var flexList = [];
    for (var sb = 0; sb < SPRING_BONES.length; sb++) {
      var spec = SPRING_BONES[sb];
      var bone = bonesByName[spec.name];
      if (!bone) continue;
      var rot = BONE_POSE[spec.name] || [0, 0, 0];
      flexList.push({
        bone: bone,
        baseQ: bone.userData.baseQ,
        rot: rot,
        flex: spec.flex
      });
    }

    // Yemas: anclas hijas de la última falange (para el contacto con el globo).
    var anchors = {};
    function addAnchor(name, boneName, tail) {
      var b = bonesByName[boneName];
      if (!b) return;
      var a = new THREE.Object3D();
      a.position.set(0, tail, 0);
      b.add(a);
      anchors[name] = a;
    }
    addAnchor('index', 'index_03', 0.0824);
    addAnchor('middle', 'middle_03', 0.085);
    addAnchor('ring', 'ring_03', 0.078);
    addAnchor('pinky', 'pinky_03', 0.068);
    addAnchor('thumb', 'thumb_03', 0.100);

    // ── puño / manga oscura (en coordenadas del modelo) ───────────────────
    var cuffPts = [
      new THREE.Vector2(0.272, -1.25),
      new THREE.Vector2(0.250, -0.90),
      new THREE.Vector2(0.238, -0.58),
      new THREE.Vector2(0.228, -0.28),
      new THREE.Vector2(0.214, 0.02),
      new THREE.Vector2(0.196, 0.28),
      new THREE.Vector2(0.178, 0.45),
      new THREE.Vector2(0.162, 0.55),
      new THREE.Vector2(0.152, 0.585)
    ];
    var cuff = new THREE.Mesh(new THREE.LatheGeometry(cuffPts, 64), cuffMat);
    cuff.position.set(0.115, 0, 0);
    cuff.scale.set(1, 1, 1.02);
    holder.add(cuff);

    var rimPts = [
      new THREE.Vector2(0.150, 0.41),
      new THREE.Vector2(0.165, 0.44),
      new THREE.Vector2(0.169, 0.53),
      new THREE.Vector2(0.158, 0.61)
    ];
    var rim = new THREE.Mesh(new THREE.LatheGeometry(rimPts, 64), cuffEdgeMat);
    rim.position.set(0.112, 0, 0);
    rim.scale.set(1, 1, 1.02);
    holder.add(rim);

    if (!anchors.index) throw new Error('Falta el hueso índice del GLB');

    return {
      group: hand,
      tip: anchors.index,
      anchors: anchors,
      springBones: flexList
    };
  }

  // ── luces de estudio neutras (arcilla blanca) ─────────────────────────
  function addLights() {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8d96a3, 0.55));

    var keyLight = new THREE.DirectionalLight(0xfffaf2, 1.35);
    keyLight.position.set(-4, 6, 5);
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0xdce6f5, 0.45);
    rimLight.position.set(5, -2, -4);
    scene.add(rimLight);
  }

  // La yema se proyecta siempre en TIP_FRAC del lienzo.
  function frameCamera() {
    if (!camera || !scene || !tipAnchor) return;
    scene.updateMatrixWorld(true);
    var tipWorld = tipAnchor.getWorldPosition(new THREE.Vector3());
    var dir = new THREE.Vector3(
      VIEW_TARGET[0] - VIEW_POS[0],
      VIEW_TARGET[1] - VIEW_POS[1],
      VIEW_TARGET[2] - VIEW_POS[2]
    ).normalize();

    camera.up.set(0, 1, 0);
    camera.position.copy(tipWorld).addScaledVector(dir, -VIEW_DIST);
    camera.lookAt(camera.position.clone().add(dir));
    camera.updateMatrixWorld(true);

    var tanHalf = Math.tan(camera.fov * Math.PI / 360);
    var wantX = TIP_FRAC.x * 2 - 1;
    var wantY = 1 - TIP_FRAC.y * 2;
    camera.translateX(-wantX * VIEW_DIST * tanHalf * camera.aspect);
    camera.translateY(-wantY * VIEW_DIST * tanHalf);
    camera.updateMatrixWorld(true);
  }

  function renderFrame() {
    if (renderer && scene && camera) renderer.render(scene, camera);
  }

  function onContextLost(e) {
    e.preventDefault();
    broken = true;
    stop();
  }

  // ── API pública ───────────────────────────────────────────────────────
  function build(containerEl) {
    if (!containerEl || !isUsable()) return false;
    if (renderer) {
      if (renderer.domElement.parentNode !== containerEl) containerEl.appendChild(renderer.domElement);
      frameCamera();
      renderFrame();
      return true;
    }
    try {
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);

      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 0);
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;

      addLights();

      var hand = createHand();
      handGroup = hand.group;
      tipAnchor = hand.tip;
      fingerAnchors = hand.anchors;
      springBones = hand.springBones;
      computeBaseQuat();
      handGroup.position.set(0, BASE_HAND_Y, 0);
      handGroup.quaternion.copy(baseHandQuat);
      scene.add(handGroup);

      renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
      containerEl.appendChild(renderer.domElement);
      resize(1024, 1024);
      renderFrame();
      return true;
    } catch (e) {
      console.error('GLOBEHAND3D_BUILD_ERR', e && e.message, e && e.stack);
      broken = true;
      hardDispose();
      return false;
    }
  }

  function resize(w, h) {
    if (!renderer || !camera) return;
    w = Math.round(w); h = Math.round(h);
    if (!w || !h) return;
    if (Math.abs(w - lastW) <= 2 && Math.abs(h - lastH) <= 2) return;
    lastW = w; lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frameCamera();
    if (!rafId) renderFrame();
  }

  function tip() {
    if (!renderer || !camera || !tipAnchor) return { x: TIP_FRAC.x, y: TIP_FRAC.y };
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    var v = tipAnchor.getWorldPosition(new THREE.Vector3());
    v.project(camera);
    if (!isFinite(v.x) || !isFinite(v.y)) return { x: TIP_FRAC.x, y: TIP_FRAC.y };
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  function tips() {
    if (!scene || !camera || !fingerAnchors) return null;
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    var world = {}, screen = {};
    Object.keys(fingerAnchors).forEach(function (k) {
      var v = fingerAnchors[k].getWorldPosition(new THREE.Vector3());
      world[k] = [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
      var p = v.clone().project(camera);
      screen[k] = [+(0.5 + p.x / 2).toFixed(3), +(0.5 - p.y / 2).toFixed(3)];
    });
    return { world: world, screen: screen };
  }

  function applySpringBones(extraX) {
    if (!springBones) return;
    for (var i = 0; i < springBones.length; i++) {
      var s = springBones[i];
      _euler.set(s.rot[0] + extraX * s.flex, s.rot[1], s.rot[2], 'XYZ');
      _quat.setFromEuler(_euler);
      s.bone.quaternion.copy(s.baseQ).multiply(_quat);
    }
  }

  function applyRestPose() {
    if (!handGroup) return;
    handGroup.position.y = BASE_HAND_Y;
    handGroup.quaternion.copy(baseHandQuat);
    applySpringBones(0);
  }

  // Un frame de vida: respiración sutil + muelles del impacto.
  function applyPose(tt, dt) {
    if (!handGroup) return;
    stepSpring(springs.dip, dt);
    stepSpring(springs.lean, dt);
    stepSpring(springs.curl, dt);
    var curl = Math.max(0, Math.min(0.75, springs.curl.x));
    handGroup.position.y = BASE_HAND_Y + Math.sin(tt) * 0.04 + springs.dip.x;
    leanQuat.setFromAxisAngle(_zAxis, Math.sin(tt * 0.8) * 0.01 + springs.lean.x);
    handGroup.quaternion.copy(baseHandQuat).multiply(leanQuat);
    applySpringBones(curl);
  }

  // El guantazo: impulsos sobre los muelles, escalados con la fuerza del gesto.
  function impact(strength, dir) {
    var st = Math.max(0, Math.min(1, strength == null ? 0.5 : strength));
    var d = dir >= 0 ? 1 : -1;
    springs.dip.v -= 2.4 * st;
    springs.lean.v += d * 1.15 * st;
    springs.curl.v += 5.5 * st;
  }

  function start() {
    if (!renderer) return;
    stop();
    running = true;
    startTime = now();
    lastFrameT = startTime;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      applyRestPose();
      renderFrame();
      return;
    }
    var loop = function () {
      if (!running) return;
      rafId = requestAnimationFrame(loop);
      var t = now();
      var dt = Math.min(0.05, Math.max(0.001, (t - lastFrameT) / 1000));
      lastFrameT = t;
      applyPose((t - startTime) * 0.0015, dt);
      renderFrame();
    };
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    resetSprings();
    applyRestPose();
  }

  function hardDispose() {
    try { if (renderer) { renderer.dispose(); renderer.forceContextLoss && renderer.forceContextLoss(); } } catch (e) {}
    renderer = null; scene = null; camera = null; handGroup = null; tipAnchor = null;
    fingerAnchors = null; springBones = null;
    rafId = null; running = false; lastW = 0; lastH = 0;
  }

  function dispose() {
    stop();
    if (renderer && renderer.domElement && renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
    hardDispose();
  }

  function warm() {
    // Si el renderer ya está montado en el contenedor visible no lo movemos a
    // un div desprendido: `build` reutiliza el mismo canvas y, al llamarse con
    // otro contenedor, lo sacaría del DOM y la mano dejaría de verse en el
    // primer cameo tras el precalentamiento.
    if (renderer) return true;
    return build(document.createElement('div'));
  }

  window.GlobeHand3D = {
    preload: preload,
    isLoaded: isLoaded,
    isUsable: isUsable,
    build: build,
    warm: warm,
    resize: resize,
    tip: tip,
    tips: tips,
    impact: impact,
    start: start,
    stop: stop,
    dispose: dispose
  };
})();
