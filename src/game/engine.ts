// ── Battle simulation engine (pure logic, no rendering) ─────────────
import {
  WarriorDef,
  RIFT_L,
  RIFT_R,
  FIELD_TOP,
  FIELD_BOT,
  WORLD_W,
  TEAM_PLAYER,
  rand,
} from "./data";

export interface Unit {
  uid: number;
  def: WarriorDef;
  team: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  dmg: number;
  cdLeft: number;
  targetUid: number | null;
  order: { x: number; y: number } | null; // player-issued move order
  slowUntil: number;
  flash: number; // hit flash timer
  swing: number; // attack animation timer
  facing: number; // 1 right, -1 left
  bobPhase: number;
  dead: boolean;
}

export interface Projectile {
  kind: WarriorDef["proj"];
  team: number;
  x: number;
  y: number;
  sx: number;
  sy: number; // start (for arcs)
  tx: number;
  ty: number; // target point
  t: number; // 0..1 progress
  dur: number; // flight seconds
  dmg: number;
  splash: number;
  targetUid: number | null;
  sourceUid: number;
  lifesteal: number;
  slows: boolean;
  color: string;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  kind: "spark" | "puff" | "ring" | "heal";
}

export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  big: boolean;
}

export type GameEvent =
  | { type: "kill"; unit: Unit }
  | { type: "shake"; power: number }
  | { type: "hit"; big: boolean };

export interface SimState {
  units: Unit[];
  projectiles: Projectile[];
  particles: Particle[];
  floats: FloatText[];
  time: number;
  nextUid: number;
  events: GameEvent[];
}

export function createSim(): SimState {
  return { units: [], projectiles: [], particles: [], floats: [], time: 0, nextUid: 1, events: [] };
}

export function spawnUnit(
  sim: SimState,
  def: WarriorDef,
  team: number,
  x: number,
  y: number,
  mult = 1,
  hpFrac = 1
): Unit {
  const u: Unit = {
    uid: sim.nextUid++,
    def,
    team,
    x,
    y,
    maxHp: Math.round(def.hp * mult),
    hp: Math.round(def.hp * mult * hpFrac),
    dmg: Math.round(def.dmg * mult),
    cdLeft: rand(0.1, def.cd),
    targetUid: null,
    order: null,
    slowUntil: 0,
    flash: 0,
    swing: 0,
    facing: team === TEAM_PLAYER ? 1 : -1,
    bobPhase: rand(0, Math.PI * 2),
    dead: false,
  };
  sim.units.push(u);
  return u;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

function clampToTerritory(u: Unit) {
  const r = u.def.radius;
  if (!u.def.canCross) {
    if (u.team === TEAM_PLAYER) u.x = Math.min(u.x, RIFT_L - r);
    else u.x = Math.max(u.x, RIFT_R + r);
  }
  u.x = Math.max(20 + r, Math.min(WORLD_W - 20 - r, u.x));
  u.y = Math.max(FIELD_TOP + r, Math.min(FIELD_BOT - r, u.y));
}

function findUnit(sim: SimState, uid: number | null): Unit | null {
  if (uid == null) return null;
  const u = sim.units.find((u) => u.uid === uid && !u.dead);
  return u ?? null;
}

function acquireTarget(sim: SimState, u: Unit): Unit | null {
  // Support units target wounded allies
  if (u.def.role === "Support") {
    let best: Unit | null = null;
    let bestFrac = 0.999;
    for (const o of sim.units) {
      if (o.dead || o.team !== u.team || o.uid === u.uid) continue;
      const frac = o.hp / o.maxHp;
      if (frac < bestFrac) {
        bestFrac = frac;
        best = o;
      }
    }
    return best;
  }
  let best: Unit | null = null;
  let bestD = Infinity;
  for (const o of sim.units) {
    if (o.dead || o.team === u.team) continue;
    let d = dist(u, o);
    // Ranged units that can't cross prefer targets they can actually reach
    if (!u.def.canCross) {
      const edgeX = u.team === TEAM_PLAYER ? RIFT_L - u.def.radius : RIFT_R + u.def.radius;
      const reachable = Math.hypot(o.x - edgeX, 0) <= u.def.range + 200;
      if (!reachable) d += 5000;
    }
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function burst(sim: SimState, x: number, y: number, color: string, n: number, speed: number, kind: Particle["kind"] = "spark", gravity = 260) {
  if (sim.particles.length > 350) return;
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2);
    const s = rand(speed * 0.3, speed);
    sim.particles.push({
      x, y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - speed * 0.25,
      life: rand(0.3, 0.7),
      maxLife: 0.7,
      size: rand(2, 5),
      color,
      gravity,
      kind,
    });
  }
}

function ring(sim: SimState, x: number, y: number, color: string, size: number) {
  sim.particles.push({ x, y, vx: 0, vy: 0, life: 0.45, maxLife: 0.45, size, color, gravity: 0, kind: "ring" });
}

function addFloat(sim: SimState, x: number, y: number, text: string, color: string, big = false) {
  if (sim.floats.length > 40) sim.floats.shift();
  sim.floats.push({ x: x + rand(-8, 8), y, text, color, life: big ? 1.1 : 0.85, maxLife: big ? 1.1 : 0.85, big });
}

function applyDamage(sim: SimState, target: Unit, dmg: number, source: Unit | null, opts?: { slows?: boolean; lifesteal?: number }) {
  if (target.dead) return;
  target.hp -= dmg;
  target.flash = 0.12;
  addFloat(sim, target.x, target.y - target.def.radius - 10, `${dmg}`, target.team === TEAM_PLAYER ? "#fca5a5" : "#fef08a", dmg >= 45);
  burst(sim, target.x, target.y - 6, "#ffedd5", Math.min(6, 2 + Math.floor(dmg / 15)), 90);
  sim.events.push({ type: "hit", big: dmg >= 45 });
  if (opts?.slows) target.slowUntil = sim.time + 1.6;
  if (opts?.lifesteal && source && !source.dead) {
    const heal = Math.round(dmg * opts.lifesteal);
    source.hp = Math.min(source.maxHp, source.hp + heal);
    burst(sim, source.x, source.y, "#a78bfa", 3, 50, "heal", -40);
  }
  if (target.hp <= 0) {
    target.dead = true;
    target.hp = 0;
    burst(sim, target.x, target.y, target.def.color, 18, 190, "spark");
    burst(sim, target.x, target.y, "#e2e8f0", 8, 90, "puff", -30);
    ring(sim, target.x, target.y, target.def.color, 34);
    sim.events.push({ type: "kill", unit: target });
    sim.events.push({ type: "shake", power: target.def.radius > 18 ? 10 : 5 });
  }
}

function splashDamage(sim: SimState, x: number, y: number, radius: number, dmg: number, team: number, source: Unit | null, opts?: { slows?: boolean; lifesteal?: number }) {
  for (const o of sim.units) {
    if (o.dead || o.team === team) continue;
    const d = dist(o, { x, y });
    if (d <= radius + o.def.radius) {
      const fall = Math.max(0.4, 1 - d / (radius + o.def.radius));
      applyDamage(sim, o, Math.max(1, Math.round(dmg * fall)), source, opts);
    }
  }
}

function fireProjectile(sim: SimState, u: Unit, target: Unit) {
  const kind = u.def.proj;
  const arc = kind === "rock";
  const d = dist(u, target);
  const speed = kind === "bolt" ? 560 : kind === "arrow" ? 440 : kind === "rock" ? 300 : 310;
  const dur = Math.max(0.18, d / speed);
  // lead the target slightly for arcing shots
  let tx = target.x;
  let ty = target.y;
  if (arc) {
    tx += rand(-14, 14);
    ty += rand(-10, 10);
  }
  sim.projectiles.push({
    kind,
    team: u.team,
    x: u.x,
    y: u.y - u.def.radius,
    sx: u.x,
    sy: u.y - u.def.radius,
    tx,
    ty,
    t: 0,
    dur,
    dmg: u.dmg,
    splash: u.def.splash,
    targetUid: arc || u.def.splash > 0 ? null : target.uid,
    sourceUid: u.uid,
    lifesteal: u.def.lifesteal ?? 0,
    slows: !!u.def.slows,
    color: u.def.color,
  });
}

export function updateSim(sim: SimState, dt: number, combat = true) {
  sim.time += dt;

  // ── Units ──
  if (combat)
  for (const u of sim.units) {
    if (u.dead) continue;
    u.flash = Math.max(0, u.flash - dt);
    u.swing = Math.max(0, u.swing - dt);
    u.cdLeft -= dt;
    if (u.def.regen) u.hp = Math.min(u.maxHp, u.hp + u.def.regen * dt);

    let target = findUnit(sim, u.targetUid);
    if (!target || (u.def.role !== "Support" && target.team === u.team)) {
      target = acquireTarget(sim, u);
      u.targetUid = target ? target.uid : null;
    }
    // retarget occasionally for healers / if better option
    if (u.def.role === "Support" && Math.random() < dt * 2) {
      target = acquireTarget(sim, u);
      u.targetUid = target ? target.uid : null;
    }

    const slowMult = sim.time < u.slowUntil ? 0.45 : 1;
    const spd = u.def.speed * slowMult;

    // Movement: player orders take priority
    if (u.order) {
      const d = dist(u, u.order);
      if (d < 6) u.order = null;
      else {
        u.x += ((u.order.x - u.x) / d) * spd * dt;
        u.y += ((u.order.y - u.y) / d) * spd * dt;
        u.facing = u.order.x >= u.x ? 1 : -1;
      }
    } else if (target) {
      const d = dist(u, target);
      const wantRange = u.def.role === "Support" ? u.def.range * 0.8 : u.def.range;
      if (d > wantRange) {
        u.x += ((target.x - u.x) / d) * spd * dt;
        u.y += ((target.y - u.y) / d) * spd * dt;
        u.facing = target.x >= u.x ? 1 : -1;
      } else if (u.def.role !== "Support") {
        u.facing = target.x >= u.x ? 1 : -1;
      }
    }
    clampToTerritory(u);

    // Attack / heal
    if (target && u.cdLeft <= 0) {
      const d = dist(u, target);
      if (d <= u.def.range + target.def.radius) {
        u.cdLeft = u.def.cd;
        u.swing = 0.18;
        if (u.def.role === "Support") {
          const heal = u.dmg;
          if (target.hp < target.maxHp) {
            target.hp = Math.min(target.maxHp, target.hp + heal);
            addFloat(sim, target.x, target.y - target.def.radius - 10, `+${heal}`, "#86efac");
            burst(sim, target.x, target.y - 8, "#86efac", 5, 60, "heal", -60);
          }
        } else if (u.def.proj === "none") {
          applyDamage(sim, target, u.dmg, u, { lifesteal: u.def.lifesteal });
        } else {
          fireProjectile(sim, u, target);
        }
      }
    }

    // gentle separation from allies
    for (const o of sim.units) {
      if (o.dead || o.uid === u.uid) continue;
      const d = dist(u, o);
      const min = u.def.radius + o.def.radius - 4;
      if (d < min && d > 0.01) {
        const push = ((min - d) / d) * 0.5;
        u.x += (u.x - o.x) * push * Math.min(1, dt * 12);
        u.y += (u.y - o.y) * push * Math.min(1, dt * 12);
      }
    }
    clampToTerritory(u);
  }

  // ── Projectiles ──
  for (let i = sim.projectiles.length - 1; i >= 0; i--) {
    const p = sim.projectiles[i];
    // homing shots track their target
    if (p.targetUid != null) {
      const t = findUnit(sim, p.targetUid);
      if (t) {
        p.tx = t.x;
        p.ty = t.y - 6;
      }
    }
    p.t += dt / p.dur;
    const tt = Math.min(1, p.t);
    p.x = p.sx + (p.tx - p.sx) * tt;
    p.y = p.sy + (p.ty - p.sy) * tt;
    if (p.kind === "rock") {
      const h = Math.min(150, Math.hypot(p.tx - p.sx, p.ty - p.sy) * 0.35);
      p.y -= Math.sin(tt * Math.PI) * h;
    }
    if (p.t >= 1) {
      sim.projectiles.splice(i, 1);
      const source = findUnit(sim, p.sourceUid);
      if (p.splash > 0) {
        splashDamage(sim, p.tx, p.ty, p.splash, p.dmg, p.team, source, { slows: p.slows, lifesteal: p.lifesteal });
        ring(sim, p.tx, p.ty, p.color, p.splash);
        burst(sim, p.tx, p.ty, p.color, Math.min(20, 8 + Math.floor(p.splash / 8)), 180);
        if (p.kind === "rock") {
          burst(sim, p.tx, p.ty, "#a8a29e", 10, 120, "puff", -20);
          sim.events.push({ type: "shake", power: p.splash > 70 ? 12 : 7 });
        } else {
          sim.events.push({ type: "shake", power: 3 });
        }
      } else {
        const t = findUnit(sim, p.targetUid);
        if (t && dist(t, { x: p.tx, y: p.ty }) < t.def.radius + 16) {
          applyDamage(sim, t, p.dmg, source, { slows: p.slows, lifesteal: p.lifesteal });
        } else {
          burst(sim, p.tx, p.ty, "#94a3b8", 3, 60, "puff", 100);
        }
      }
    }
  }

  // ── Particles ──
  for (let i = sim.particles.length - 1; i >= 0; i--) {
    const pt = sim.particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      sim.particles.splice(i, 1);
      continue;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += pt.gravity * dt;
    pt.vx *= 1 - dt * 2;
  }

  // ── Floating text ──
  for (let i = sim.floats.length - 1; i >= 0; i--) {
    const f = sim.floats[i];
    f.life -= dt;
    f.y -= 34 * dt;
    if (f.life <= 0) sim.floats.splice(i, 1);
  }
}

export const aliveUnits = (sim: SimState, team: number) =>
  sim.units.filter((u) => !u.dead && u.team === team);
