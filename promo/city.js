// 불빛 영상의 3D 도시: 한강 건너 판상형 아파트 단지. 창문은 셰이더가 그린다(층·호마다 켜짐, 색, 커튼이 다르다)
import * as T3 from "three";

export const FLOOR = 1.5, UNIT = 3.5;
export function makeCity(canvas, W, H, rnd, heroes = []) {
  const ren = new T3.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  ren.setPixelRatio(1); ren.setSize(W, H); ren.setClearColor(0, 0); ren.shadowMap.enabled = true; ren.shadowMap.type = T3.PCFShadowMap;
  const world = new T3.Scene(), eye = new T3.PerspectiveCamera(34, W / H, .5, 900), sun = new T3.DirectionalLight("#fff", 1), sky = new T3.HemisphereLight("#fff", "#fff", 1);
  world.fog = new T3.Fog("#000", 60, 260); world.add(sky, sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0008; sun.shadow.normalBias = .12; Object.assign(sun.shadow.camera, { left: -80, right: 80, top: 80, bottom: -80, near: 1, far: 320 });

  // 단지: 같은 방향으로 나란히 선 같은 높이의 동들. 옆벽에 동 번호
  const slabs = [];
  const put = (x, z, units, floors, extra = {}) => slabs.push({ x, z, w: units * UNIT, h: floors * FLOOR, d: 6.4, seed: rnd(0, 9999) / 100, no: rnd(0, 15), ...extra });
  for (let row = 0; row < 7; row++) for (let x = -230 + (row % 2) * 9; x < 230; ) {
    const floors = row === 0 ? rnd(11, 16) : rnd(13 + row, 19 + row * 2), n = rnd(2, 4);
    for (let k = 0; k < n; k++) { const u = rnd(4, 6); { const cx = x + u * UNIT / 2; if (row || Math.abs(cx) > 24 + u * UNIT / 2) put(cx, -16 - row * 17 + rnd(-10, 10) / 10, u, floors + rnd(-1, 1)); } x += u * UNIT + rnd(28, 46) / 10; }
    x += rnd(40, 110) / 10;
  }
  // 값이 붙는 네 동: 높이가 곧 값이다
  const homes = heroes.map((h, i) => { put(-16.2 + i * 10.8, -14, 2, 0, { h, no: 11 + i, home: i }); return slabs.length - 1; });
  const geo = new T3.BoxGeometry(1, 1, 1); geo.translate(0, .5, 0);
  const U = { uLit: { value: .5 }, uGlow: { value: 1 }, uTime: { value: 0 }, uGlass: { value: new T3.Color("#17303a") }, uPlane: { value: -1 }, uBand: { value: 0 }, uUnder: { value: 1 }, uNum: { value: null }, uPick: { value: new T3.Vector4(-1, 0, 0, 0) } };
  // 동 번호 16개를 한 장에
  const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 512; const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.font = "800 112px NSR"; g.textAlign = "center"; g.textBaseline = "middle";
  for (let i = 0; i < 16; i++) g.fillText(String(101 + i), 128 + (i % 4) * 256, 64 + Math.floor(i / 4) * 128);
  U.uNum.value = new T3.CanvasTexture(cv); U.uNum.value.anisotropy = 8;

  const HEAD = `
varying vec3 vL; flat varying vec3 vN2; flat varying vec3 vS; flat varying vec3 vInfo; varying vec3 vW2;
`;
  const FRAG = `
uniform float uLit, uGlow, uTime, uPlane, uBand, uUnder; uniform vec3 uGlass; uniform sampler2D uNum; uniform vec4 uPick;
vec3 emit = vec3(0.);
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bx(vec2 uv, vec2 c, vec2 hs, vec2 fw) { vec2 d = smoothstep(hs + fw, hs - fw, abs(uv - c)); return d.x * d.y; }
`;
  const body = (mirror) => `
vec3 L = vL; float seed = vInfo.x;
${mirror ? `// 물에 비친 자리(수면)를 구해 그 자리의 물결만큼 흔든다: 멀수록 잘고 가까울수록 길게 번진다
vec2 wp = mix(cameraPosition, vW2, cameraPosition.y / max(.01, cameraPosition.y - vW2.y)).xz;
float n1 = sin(wp.x * .7 + wp.y * 1.9 + uTime * 1.3) + .6 * sin(wp.y * 3.7 - wp.x * 1.3 - uTime * 1.9) + .35 * sin(wp.y * 7.9 + wp.x * .6 + uTime * 2.7);
L.y += n1 * 1.5; L.x += .28 * sin(wp.y * 2.6 + uTime * 1.6) + .16 * sin(wp.y * 6.1 - uTime * 2.2);` : ""}
if (vInfo.y < 0.) { diffuseColor.rgb *= .8; }
else if (abs(vN2.z) > .5) {
  float n = max(1., floor(vS.x / ${UNIT.toFixed(2)} + .5)), cw = vS.x / n, u = L.x + vS.x * .5;
  vec2 id = vec2(floor(u / cw), floor(L.y / ${FLOOR.toFixed(2)})), uv = vec2(fract(u / cw), fract(L.y / ${FLOOR.toFixed(2)}));
  vec2 fw = clamp(fwidth(vec2(u / cw, L.y / ${FLOOR.toFixed(2)})), .004, .45) * .75;
  ${mirror ? "fw += vec2(.10, .30);" : ""}
  float far = smoothstep(.25, .8, max(fw.x, fw.y));
  float win = bx(uv, vec2(.40, .54), vec2(.29, ${mirror ? ".5" : ".29"}), fw), small = bx(uv, vec2(.86, .56), vec2(.075, ${mirror ? ".45" : ".2"}), fw);
  float mull = 1. - .5 * bx(uv, vec2(.40, .54), vec2(.008, .3), fw);
  float r = h21(id + seed * 7.13), r2 = h21(id * 1.7 + seed * 3.1 + 9.), r3 = h21(id * 2.3 + seed + 4.);
  float lit = max(uLit, uUnder * .92 * smoothstep(vS.y, vS.y + 1., uPlane));
  float on = smoothstep(0., .03, lit - r), on2 = smoothstep(0., .03, lit * .55 - r3);
  vec3 col = r2 < .52 ? vec3(1., .60, .24) : r2 < .8 ? vec3(1., .79, .52) : vec3(.80, .90, 1.);
  float tv = r3 > .93 ? .75 + .25 * sin(uTime * 7. + r * 40.) : 1.;
  float drape = mix(1., .55 + .45 * step(.3, abs(fract(uv.x * 1.9 + r * 3.) - .5) * 2.), step(.5, r3));
  float top = step(id.y, vS.y / ${FLOOR.toFixed(2)} - .5);
  diffuseColor.rgb = mix(diffuseColor.rgb * (1. - .10 * bx(uv, vec2(.5, .06), vec2(.5, .05), fw)), uGlass, max(win, small) * .9 * top * (1. - far * .3));
  emit = (col * win * mull * on * drape * tv * (.45 + .75 * r3) + vec3(1., .82, .58) * small * on2 * .5) * uGlow * top;
  emit += vec3(1., .56, .26) * exp(-L.y * .34) * .16 * uGlow; // 길에서 올라오는 가로등 빛
  if (uPick.x >= 0. && abs(vInfo.z - uPick.x) < .5) { float me = 1. - step(.5, abs(id.x - uPick.y) + abs(id.y - uPick.z)); emit = mix(emit, vec3(1., .66, .28) * (win * 2.1 + .12), me * uPick.w); }
} else if (abs(vN2.x) > .5) {
  float z = vN2.x > 0. ? -L.z : L.z; vec2 q = vec2(z / 3.6 + .5, (L.y - vS.y + 5.2) / 1.9);
  if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) { float k = vInfo.y; vec2 a = (vec2(mod(k, 4.), 3. - floor(k / 4.)) + vec2(q.x, q.y)) / 4.; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.055, .16, .1), texture2D(uNum, a).a * .85); }
  diffuseColor.rgb *= .94;
}
// 상한 선이 건물을 훑고 올라간다: 선 아래는 따뜻해지고, 선에 닿는 벽은 빛난다
if (uPlane > 0.) { emit += vec3(1., .74, .36) * exp(-abs(vW2.y - uPlane) * 2.2) * uBand; }
`;
  const wire = (mat, mirror) => { mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nattribute vec3 aInfo;${HEAD}`).replace("#include <begin_vertex>", `#include <begin_vertex>
vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vL = position * vS; vN2 = normal; vInfo = aInfo; vW2 = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>${HEAD}${FRAG}`).replace("#include <color_fragment>", `#include <color_fragment>\n${body(mirror)}`).replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += emit;");
  }; mat.customProgramCacheKey = () => (mirror ? "mirror" : "slab"); return mat; };

  const parts = [...slabs.map((s, i) => ({ ...s, id: i })), ...slabs.flatMap((s, i) => [-.27, .27].map((k) => ({ x: s.x + k * s.w, z: s.z, y: s.h, w: 2.6, h: 1.9, d: 3.4, seed: 0, no: -1, id: i, of: i })))];
  const info = new Float32Array(parts.flatMap((q) => [q.seed, q.no, q.of === undefined ? q.id : -9]));
  const build = (mirror) => { const m = new T3.InstancedMesh(geo.clone(), wire(new T3.MeshLambertMaterial({ side: mirror ? T3.BackSide : T3.FrontSide }), mirror), parts.length); m.geometry.setAttribute("aInfo", new T3.InstancedBufferAttribute(info, 3)); m.frustumCulled = false; m.castShadow = m.receiveShadow = !mirror; if (mirror) m.scale.y = -1; world.add(m); return m; };
  const mesh = build(false), refl = build(true);
  const O = new T3.Object3D(), C = new T3.Color();
  const TINT = ["#e9e4d8", "#dcd9cf", "#e6ddcb", "#d3d8d2", "#efe9dc"];
  parts.forEach((q, i) => { q.tint = TINT[Math.floor(q.seed * 13) % 5]; for (const m of [mesh, refl]) { m.setColorAt(i, C.set(q.of === undefined ? q.tint : "#cfcabd")); } });
  const flat = (w, h, c, o = {}) => new T3.Mesh(new T3.PlaneGeometry(w, h), new T3.MeshBasicMaterial({ color: c, ...o }));
  const water = flat(1200, 260, "#0a1c24", { transparent: true, opacity: .6 }); water.rotation.x = -Math.PI / 2; water.position.set(0, .02, 122.5); world.add(water);
  const land = new T3.Mesh(new T3.PlaneGeometry(1200, 420), new T3.MeshLambertMaterial({ color: "#8fae93" })); land.rotation.x = -Math.PI / 2; land.position.set(0, .8, -217.5); land.receiveShadow = true; world.add(land);
  const bank = new T3.Mesh(new T3.BoxGeometry(1200, 1.6, 2), new T3.MeshLambertMaterial({ color: "#6d7d74" })); bank.position.set(0, 0, -7); world.add(bank);
  // 강변도로를 흐르는 차 불빛과 가로등
  const cars = Array.from({ length: 150 }, (_, i) => ({ x0: rnd(-2300, 2300) / 10, dir: i % 2 ? 1 : -1, v: rnd(90, 150) / 10 }));
  const lights = new T3.InstancedMesh(new T3.PlaneGeometry(1, 1), new T3.MeshBasicMaterial({ transparent: true }), cars.length + 64); lights.frustumCulled = false; world.add(lights);
  // 산 능선과 남산타워
  const ridge = (z, base, amp, seed) => { const s = new T3.Shape(); s.moveTo(-420, 0); for (let x = -420; x <= 420; x += 6) s.lineTo(x, base + amp * (Math.sin(x * .011 + seed) * .6 + Math.sin(x * .027 + seed * 2.3) * .3 + Math.sin(x * .071 + seed) * .08)); s.lineTo(420, 0); const m = new T3.Mesh(new T3.ShapeGeometry(s), new T3.MeshBasicMaterial({ fog: false })); m.position.z = z; world.add(m); return m; };
  const hills = [ridge(-300, 62, 26, 1.2), ridge(-240, 40, 20, 4.4)];
  const tower = new T3.Group(), tm = new T3.MeshBasicMaterial({ fog: false }); for (const [y, r1, r2, h] of [[0, 1.5, 2.1, 26], [26, 3.4, 2.6, 3], [29, 4, 3.4, 4], [33, 2.2, 3.4, 2.5], [35.5, .7, 1.1, 12], [47.5, .15, .5, 16]]) { const c = new T3.Mesh(new T3.CylinderGeometry(r1, r2, h, 20), tm); c.position.y = y + h / 2; tower.add(c); } tower.scale.setScalar(1.15); world.add(tower);
  const towerLit = flat(9, 2.2, "#bfe6ff", { fog: false }); world.add(towerLit);
  // 다리 트러스: 카메라 앞을 스친다
  const truss = new T3.Group(), steel = new T3.MeshBasicMaterial({ color: "#050d11", fog: false }); for (let i = 0; i < 40; i++) { const x = i * 15; const v = new T3.Mesh(new T3.BoxGeometry(.5, 34, .5), steel); v.position.set(x, 3, 0); v.scale.x = .42; truss.add(v); for (const sgn of [1, -1]) { const d = new T3.Mesh(new T3.BoxGeometry(.13, 21, .2), steel); d.position.set(x + 7.5, 5, 0); d.rotation.z = sgn * .96; truss.add(d); } } const rail = new T3.Mesh(new T3.BoxGeometry(700, .34, .5), steel); rail.position.set(300, -2.6, 0); truss.add(rail); world.add(truss);
  // 상한 선(판)
  const plane = flat(460, 260, "#ffd79a", { transparent: true, opacity: 0, depthWrite: false, side: T3.DoubleSide }); plane.rotation.x = -Math.PI / 2; plane.position.set(0, 0, -80); world.add(plane);

  const V3 = new T3.Vector3();
  return { homes, ren, world, eye, sun, sky, U, slabs, parts, mesh, refl, water, land, bank, cars, lights, hills, tower, towerLit, tm, truss, plane, T3,
    // heights(i, slab) → 그 순간의 건물 높이 배율, tint(i) → 색
    pose(grow, tint) { parts.forEach((q, i) => { const s = slabs[q.of ?? q.id], k = Math.max(.001, grow(s)); O.position.set(q.x, q.of === undefined ? 0 : s.h * k, q.z); O.scale.set(q.w, q.of === undefined ? s.h * k : q.h * Math.min(1, k * 1.5), q.d); O.updateMatrix(); mesh.setMatrixAt(i, O.matrix); refl.setMatrixAt(i, O.matrix); if (tint) mesh.setColorAt(i, tint(s, q, C)); }); mesh.instanceMatrix.needsUpdate = refl.instanceMatrix.needsUpdate = true; if (tint) mesh.instanceColor.needsUpdate = true; },
    traffic(t, power) { let i = 0; const put = (x, y, z, w, h, c) => { O.rotation.set(0, 0, 0); O.position.set(x, y, z); O.scale.set(w, h, 1); O.updateMatrix(); lights.setMatrixAt(i, O.matrix); lights.setColorAt(i++, C.set(c).multiplyScalar(power)); };
      for (const c of cars) { const x = ((c.x0 + c.dir * c.v * t + 5000 * 230 + 230) % 460) - 230; put(x, 1.5, -5.6 - (c.dir > 0 ? 0 : .8), c.dir > 0 ? .7 : .55, .24, c.dir > 0 ? "#fff0cf" : "#ff4a35"); }
      for (let k = 0; k < 64; k++) put(-228 + k * 7.3, 4.6, -6.4, .3, .3, "#ffb765"); lights.instanceMatrix.needsUpdate = true; lights.instanceColor.needsUpdate = true; lights.visible = power > .01; },
    jitter(j) { if (!j) return eye.clearViewOffset(); const h = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r - .5; }; eye.setViewOffset(W, H, h(j, 2), h(j, 3), W, H); },
    proj(x, y, z) { V3.set(x, y, z).project(eye); return [(V3.x + 1) * W / 2, (1 - V3.y) * H / 2, V3.z]; },
    draw() { ren.render(world, eye); } };
}
