// ── Canvas renderer ──────────────────────────────────────────────────
import { SimState, Unit } from "./engine";
import { WORLD_W, WORLD_H, RIFT_L, RIFT_R, FIELD_TOP, FIELD_BOT, TEAM_PLAYER } from "./data";

export interface RenderCtx {
  phase: "deploy" | "battle" | "roundend";
  selectedUid: number | null;
  dragUid: number | null;
  orderMarker: { x: number; y: number; t: number } | null;
  aim: { fromX: number; fromY: number; x: number; y: number } | null;
  shakeX: number;
  shakeY: number;
  myTeam?: number;
  isPvP?: boolean;
}

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  sim: SimState,
  rc: RenderCtx,
  scale: number
) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(rc.shakeX, rc.shakeY);

  // ── Ground ──
  const sky = ctx.createLinearGradient(0, 0, 0, WORLD_H);
  sky.addColorStop(0, "#131b2e");
  sky.addColorStop(0.45, "#1a2440");
  sky.addColorStop(1, "#232f52");
  ctx.fillStyle = sky;
  ctx.fillRect(-40, -40, WORLD_W + 80, WORLD_H + 80);

  // field
  const ground = ctx.createLinearGradient(0, FIELD_TOP, 0, WORLD_H);
  ground.addColorStop(0, "#1e2b45");
  ground.addColorStop(1, "#28395e");
  ctx.fillStyle = ground;
  ctx.fillRect(0, FIELD_TOP - 8, WORLD_W, WORLD_H - FIELD_TOP + 48);

  // subtle grid stripes
  ctx.globalAlpha = 0.05;
  ctx.strokeStyle = "#8fb3ff";
  ctx.lineWidth = 1;
  for (let y = FIELD_TOP + 30; y < FIELD_BOT; y += 46) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(WORLD_W - 16, y);
    ctx.stroke();
  }
  for (let x = 40; x < WORLD_W; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x, FIELD_TOP + 10);
    ctx.lineTo(x, FIELD_BOT);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // ── The Rift ──
  const pulse = 0.5 + Math.sin(sim.time * 2.2) * 0.5;
  const riftGrad = ctx.createLinearGradient(RIFT_L, 0, RIFT_R, 0);
  riftGrad.addColorStop(0, "rgba(56,25,90,0.0)");
  riftGrad.addColorStop(0.5, `rgba(124,58,237,${0.34 + pulse * 0.14})`);
  riftGrad.addColorStop(1, "rgba(56,25,90,0.0)");
  ctx.fillStyle = riftGrad;
  ctx.fillRect(RIFT_L - 20, FIELD_TOP - 8, RIFT_R - RIFT_L + 40, WORLD_H);

  // rift core
  ctx.fillStyle = `rgba(15,10,32,0.85)`;
  const cx = (RIFT_L + RIFT_R) / 2;
  ctx.beginPath();
  for (let y = FIELD_TOP - 8; y <= WORLD_H; y += 8) {
    const w = 16 + Math.sin(y * 0.045 + sim.time * 1.4) * 7;
    if (y === FIELD_TOP - 8) ctx.moveTo(cx - w, y);
    else ctx.lineTo(cx - w, y);
  }
  for (let y = WORLD_H; y >= FIELD_TOP - 8; y -= 8) {
    const w = 16 + Math.sin(y * 0.045 + sim.time * 1.4 + 2) * 7;
    ctx.lineTo(cx + w, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(167,139,250,${0.5 + pulse * 0.3})`;
  ctx.lineWidth = 2;
  ctx.stroke();

  // rift motes
  ctx.fillStyle = `rgba(196,181,253,${0.35 + pulse * 0.3})`;
  for (let i = 0; i < 8; i++) {
    const my = FIELD_TOP + ((sim.time * 26 + i * 67) % (WORLD_H - FIELD_TOP));
    const mx = cx + Math.sin(sim.time * 1.3 + i * 2.4) * 22;
    ctx.beginPath();
    ctx.arc(mx, WORLD_H - my + FIELD_TOP - 20, 1.6 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }

  // ── Deploy zone highlight ──
  if (rc.phase === "deploy") {
    const myTeam = rc.myTeam ?? 0;
    // Left Zone
    const isMyLeft = myTeam === 0;
    ctx.fillStyle = isMyLeft ? "rgba(74,222,128,0.08)" : "rgba(96,165,250,0.04)";
    ctx.fillRect(20, FIELD_TOP, RIFT_L - 40, FIELD_BOT - FIELD_TOP);
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = isMyLeft ? "rgba(74,222,128,0.55)" : "rgba(96,165,250,0.25)";
    ctx.lineWidth = 2;
    ctx.strokeRect(20, FIELD_TOP, RIFT_L - 40, FIELD_BOT - FIELD_TOP);

    // Right Zone
    if (rc.isPvP) {
      const isMyRight = myTeam === 1;
      ctx.fillStyle = isMyRight ? "rgba(74,222,128,0.08)" : "rgba(251,113,133,0.04)";
      ctx.fillRect(RIFT_R + 20, FIELD_TOP, WORLD_W - RIFT_R - 40, FIELD_BOT - FIELD_TOP);
      ctx.strokeStyle = isMyRight ? "rgba(74,222,128,0.55)" : "rgba(251,113,133,0.25)";
      ctx.strokeRect(RIFT_R + 20, FIELD_TOP, WORLD_W - RIFT_R - 40, FIELD_BOT - FIELD_TOP);
    }
    ctx.setLineDash([]);
  }

  // ── Order marker ──
  if (rc.orderMarker && rc.orderMarker.t > 0) {
    const m = rc.orderMarker;
    const a = Math.min(1, m.t / 0.6);
    ctx.strokeStyle = `rgba(74,222,128,${a})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 12 + (1 - a) * 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(m.x, m.y, 3, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(74,222,128,${a})`;
    ctx.fill();
  }

  // ── Live aim arrow (drag-to-move) ──
  if (rc.aim) {
    const { fromX, fromY, x, y } = rc.aim;
    const d = Math.hypot(x - fromX, y - fromY);
    if (d > 14) {
      const ang = Math.atan2(y - fromY, x - fromX);
      ctx.strokeStyle = "rgba(74,222,128,0.85)";
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -sim.time * 40;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      // arrowhead
      ctx.fillStyle = "rgba(74,222,128,0.95)";
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-6, -8);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      // destination circle
      ctx.strokeStyle = "rgba(74,222,128,0.6)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 14 + Math.sin(sim.time * 6) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ── Units (sorted by y for depth) ──
  const sorted = [...sim.units].filter((u) => !u.dead).sort((a, b) => a.y - b.y);
  for (const u of sorted) drawUnit(ctx, sim, u, rc);

  // ── Projectiles ──
  for (const p of sim.projectiles) {
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.kind === "arrow" || p.kind === "bolt") {
      const ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
      ctx.rotate(ang);
      ctx.strokeStyle = p.kind === "bolt" ? "#fbbf24" : "#e2e8f0";
      ctx.lineWidth = p.kind === "bolt" ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(6, 0);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle as string;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(3, -3);
      ctx.lineTo(3, 3);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === "rock") {
      ctx.fillStyle = "#78716c";
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#57534e";
      ctx.beginPath();
      ctx.arc(-2, -2, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // magic orbs
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 10);
      glow.addColorStop(0, "#ffffff");
      glow.addColorStop(0.4, p.color);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ── Particles ──
  for (const pt of sim.particles) {
    const a = Math.max(0, pt.life / pt.maxLife);
    if (pt.kind === "ring") {
      ctx.strokeStyle = pt.color;
      ctx.globalAlpha = a * 0.8;
      ctx.lineWidth = 3 * a;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (1.4 - a * 0.9), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.globalAlpha = pt.kind === "puff" ? a * 0.4 : a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (pt.kind === "puff" ? 1.6 - a : a), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // ── Floating text ──
  ctx.textAlign = "center";
  for (const f of sim.floats) {
    const a = Math.min(1, f.life / (f.maxLife * 0.6));
    ctx.globalAlpha = a;
    ctx.font = f.big ? "bold 22px system-ui" : "bold 15px system-ui";
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillText(f.text, f.x + 1.5, f.y + 1.5);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();
}

function drawUnit(ctx: CanvasRenderingContext2D, sim: SimState, u: Unit, rc: RenderCtx) {
  const r = u.def.radius;
  const bob = Math.sin(sim.time * 7 + u.bobPhase) * 1.6;
  const isPlayer = u.team === TEAM_PLAYER;
  const selected = rc.selectedUid === u.uid || rc.dragUid === u.uid;
  const lunge = u.swing > 0 ? Math.sin((u.swing / 0.18) * Math.PI) * 5 * u.facing : 0;
  const x = u.x + lunge;
  const y = u.y + bob;

  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(u.x, u.y + r * 0.82, r * 0.95, r * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  // selection ring
  if (selected) {
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(u.x, u.y, r + 7 + Math.sin(sim.time * 5) * 1.5, sim.time * 2, sim.time * 2 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // order path line
    if (u.order) {
      ctx.strokeStyle = "rgba(74,222,128,0.5)";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(u.x, u.y);
      ctx.lineTo(u.order.x, u.order.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // slow indicator
  if (sim.time < u.slowUntil) {
    ctx.strokeStyle = "rgba(125,211,252,0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(u.x, u.y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
  }

  // body
  const bodyGrad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.2, x, y, r * 1.15);
  if (u.flash > 0) {
    bodyGrad.addColorStop(0, "#ffffff");
    bodyGrad.addColorStop(1, "#e2e8f0");
  } else if (isPlayer) {
    bodyGrad.addColorStop(0, "#41598a");
    bodyGrad.addColorStop(1, "#26355c");
  } else {
    bodyGrad.addColorStop(0, "#7d3a5c");
    bodyGrad.addColorStop(1, "#4d2140");
  }
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // team ring
  ctx.strokeStyle = u.flash > 0 ? "#ffffff" : isPlayer ? "#60a5fa" : "#fb7185";
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // accent tick
  ctx.strokeStyle = u.def.color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI * 0.82, -Math.PI * 0.18);
  ctx.stroke();

  // emoji
  ctx.save();
  ctx.translate(x, y + 1);
  ctx.scale(u.facing, 1);
  ctx.font = `${Math.round(r * 1.25)}px system-ui`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(u.def.emoji, 0, 0);
  ctx.restore();

  // hp bar
  const frac = Math.max(0, u.hp / u.maxHp);
  const bw = r * 2.1;
  const bx = u.x - bw / 2;
  const by = u.y - r - 11;
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  roundRect(ctx, bx - 1, by - 1, bw + 2, 6, 3);
  ctx.fill();
  ctx.fillStyle = frac > 0.5 ? "#4ade80" : frac > 0.25 ? "#facc15" : "#f87171";
  if (!isPlayer) ctx.fillStyle = frac > 0.5 ? "#fb7185" : frac > 0.25 ? "#f97316" : "#dc2626";
  roundRect(ctx, bx, by, Math.max(1.5, bw * frac), 4, 2);
  ctx.fill();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
