// 소개영상 1.5단계: 첫 장면의 고민 말풍선을 Matter.js로 떨어뜨려 움직임과 충돌 시각을 out/physics.js 에 굽는다.
// 매번 같은 화면이 나와야 하므로 재생 중에 계산하지 않는다.
//   npm i --no-save matter-js@0.20 && node promo/physics.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { Engine, Bodies, Body, Composite, Events } = createRequire(import.meta.url)("matter-js");
const HZ = 240, PRE = 1, END = 4.3, TOSS = 3.06, H = 176;
// [글, 색, 폭, 떨어지는 x, 앉을 기울기(도), 닿을 시각]. 충돌은 물리 그대로고, 글이 읽히도록 앉을 자리로 약하게 당긴다
const PILLS = [["지금 살까?", "l", 584, 430, -3, .34], ["전세로 갈까?", "r", 678, 625, 2.4, .84], ["더 모을까?", "l", 584, 430, -2, 1.34], ["청약은?", "r", 464, 690, 3.5, 1.75], ["대출은 얼마나?", "l", 772, 490, -1.6, 2.09], ["월세는?", "r", 464, 650, 3, 2.42]];
const FLING = [[-1500, -3300, -5], [1700, -3500, 6], [-2100, -3300, -7], [2300, -3600, 8], [-1500, -3900, -5], [1700, -4100, 7]];

function run(release, toss) {
  const engine = Engine.create({ positionIterations: 20, velocityIterations: 16 });
  engine.gravity.scale = .0068; // px/ms²
  const solid = { isStatic: true, friction: .9, restitution: .05 };
  const rings = [330, 750].map((x) => Bodies.circle(x, 1640, 150, { ...solid, label: "ring" }, 60));
  const walls = [-60, 1140].map((x) => Bodies.rectangle(x, 0, 120, 6000, { isStatic: true, friction: .1, label: "wall" }));
  Composite.add(engine.world, [...rings, ...walls]);
  const track = PILLS.map(() => []), hits = [], seen = new Map();
  const body = PILLS.map(([, , w, x, r], i) => Bodies.rectangle(x, -140, w, H, { label: `p${i}`, chamfer: { radius: 34 }, angle: -2.4 * r * Math.PI / 180, friction: .9, frictionStatic: 4, frictionAir: .002, restitution: .22, density: .001, slop: .5 }));
  body.forEach((b) => Body.setInertia(b, b.inertia * 2.5));
  let now = 0;
  Events.on(engine, "collisionStart", (e) => e.pairs.forEach(({ bodyA: a, bodyB: b }) => {
    if (now > TOSS) return;
    const v = Math.abs(a.velocity.y - b.velocity.y) * 60 / 1000, k = [a.label, b.label].sort().join();
    const who = +[a, b].map((o) => o.label).filter((l) => l[0] === "p").sort().at(-1).slice(1);
    if (now - (seen.get(k) ?? -9) > .06) hits.push([+now.toFixed(4), who, +v.toFixed(3)]);
    seen.set(k, now);
  }));
  for (let f = -PRE * HZ; f <= END * HZ; f++) {
    now = f / HZ;
    body.forEach((b, i) => { if (Math.abs(now - release[i]) < .5 / HZ) Composite.add(engine.world, b); });
    if (toss && Math.abs(now - TOSS) < .5 / HZ) { Composite.remove(engine.world, [...rings, ...walls]); body.forEach((b, i) => { b.collisionFilter.mask = 0; Body.setVelocity(b, { x: FLING[i][0] / 60, y: FLING[i][1] / 60 }); Body.setAngularVelocity(b, FLING[i][2] / 60); }); }
    if (f >= 0) body.forEach((b, i) => track[i].push([+b.position.x.toFixed(1), +b.position.y.toFixed(1), +(b.angle * 180 / Math.PI).toFixed(2)]));
    if (now < TOSS) body.forEach((b, i) => {
      if (now < PILLS[i][5]) return;
      Body.setAngularVelocity(b, b.angularVelocity * .955 - (b.angle - PILLS[i][4] * Math.PI / 180) * .02);
      Body.setVelocity(b, { x: b.velocity.x * .97 - (b.position.x - PILLS[i][3]) * .004, y: b.velocity.y });
    });
    Engine.update(engine, 1000 / HZ);
  }
  return { track, hits };
}

// 놓는 시각을 조금씩 옮겨서 첫 충돌이 박자에 오게 맞춘다
const release = PILLS.map((q) => q[5] - .5);
for (let i = 0; i < PILLS.length; i++) for (let n = 0; n < 4; n++) {
  const first = run(release.map((r, j) => (j > i ? 99 : Math.round(r * HZ) / HZ)), false).hits.find((h) => h[1] === i);
  release[i] += PILLS[i][5] - first[0];
}
if (Math.min(...release) < -PRE) throw new Error(`첫 말풍선을 놓을 시간이 모자라요: ${release}`);
const { track, hits } = run(release.map((r) => Math.round(r * HZ) / HZ), true);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "out");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "physics.js"), `window.PHYS=${JSON.stringify({ hz: HZ, toss: TOSS, pills: PILLS.map(([text, side, w]) => ({ text, side, w })), track, hits })};\n`);
console.log("충돌", hits.map((h) => h.join("/")).join(" "));
console.log("던지기 직전", track.map((t) => t[Math.round(3 * HZ)].join(",")).join(" | "));
