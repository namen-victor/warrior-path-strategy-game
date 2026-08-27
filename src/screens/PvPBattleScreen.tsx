import { useEffect, useRef, useState, useCallback } from "react";
import {
  WarriorDef,
  WORLD_W,
  WORLD_H,
  RIFT_L,
  RIFT_R,
  FIELD_TOP,
  FIELD_BOT,
  TEAM_PLAYER,
  TEAM_ENEMY,
  rand,
} from "../game/data";
import { createSim, spawnUnit, updateSim, aliveUnits, SimState, Unit } from "../game/engine";
import { drawWorld, RenderCtx } from "../game/render";
import { P2PNetwork, NetMessage, SerializedSim } from "../multiplayer/p2p";
import { haptics } from "../utils/haptics";

interface Props {
  network: P2PNetwork;
  isHost: boolean;
  hostRoster: WarriorDef[];
  guestRoster: WarriorDef[];
  onQuit: () => void;
}

function defaultLeftPositions(n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const midY = (FIELD_TOP + FIELD_BOT) / 2;
  for (let i = 0; i < n; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    out.push({ x: 250 - col * 90, y: midY + (row - 1) * 84 + col * 40 });
  }
  return out;
}

function defaultRightPositions(n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const midY = (FIELD_TOP + FIELD_BOT) / 2;
  for (let i = 0; i < n; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    out.push({ x: WORLD_W - 250 + col * 90, y: midY + (row - 1) * 84 + col * 40 });
  }
  return out;
}

export default function PvPBattleScreen({ network, isHost, hostRoster, guestRoster, onQuit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const simRef = useRef<SimState>(createSim());
  const myTeam = isHost ? TEAM_PLAYER : TEAM_ENEMY;

  const rcRef = useRef<RenderCtx>({
    phase: "deploy",
    selectedUid: null,
    dragUid: null,
    orderMarker: null,
    aim: null,
    shakeX: 0,
    shakeY: 0,
    myTeam,
    isPvP: true,
  });

  const shakeRef = useRef(0);
  const phaseRef = useRef<"deploy" | "battle" | "gameover">("deploy");
  const hostReadyFight = useRef(false);
  const guestReadyFight = useRef(false);

  const [phase, setPhaseState] = useState<"deploy" | "battle" | "gameover">("deploy");
  const [myReady, setMyReady] = useState(false);
  const [oppReady, setOppReady] = useState(false);
  const [p1Count, setP1Count] = useState(hostRoster.length);
  const [p2Count, setP2Count] = useState(guestRoster.length);
  const [winner, setWinner] = useState<number | null>(null);
  const [selected, setSelected] = useState<WarriorDef | null>(null);
  const [latency, setLatency] = useState(0);
  const [isPortrait, setIsPortrait] = useState(false);

  useEffect(() => {
    const checkOrientation = () => {
      setIsPortrait(window.innerHeight > window.innerWidth && window.innerWidth < 768);
    };
    checkOrientation();
    window.addEventListener("resize", checkOrientation);
    window.addEventListener("orientationchange", checkOrientation);
    return () => {
      window.removeEventListener("resize", checkOrientation);
      window.removeEventListener("orientationchange", checkOrientation);
    };
  }, []);

  const pointerRef = useRef<{
    downX: number;
    downY: number;
    moved: boolean;
    mode: "none" | "dragUnit" | "aim" | "order";
  } | null>(null);

  const setPhase = useCallback((p: "deploy" | "battle" | "gameover") => {
    phaseRef.current = p;
    rcRef.current.phase = p === "battle" ? "battle" : p === "deploy" ? "deploy" : "roundend";
    setPhaseState(p);
  }, []);

  // ── Host: Spawn both armies ──
  const setupMatch = useCallback(() => {
    const sim = simRef.current;
    sim.units = [];
    sim.projectiles = [];
    sim.particles = [];
    sim.floats = [];
    sim.events = [];
    sim.nextUid = 1;

    // Left Team (Host, Blue)
    const leftPos = defaultLeftPositions(hostRoster.length);
    hostRoster.forEach((def, i) => {
      const u = spawnUnit(sim, def, TEAM_PLAYER, leftPos[i].x, leftPos[i].y);
      if (!def.canCross) u.x = Math.min(u.x, RIFT_L - def.radius - 10);
    });

    // Right Team (Guest, Red)
    const rightPos = defaultRightPositions(guestRoster.length);
    guestRoster.forEach((def, i) => {
      const u = spawnUnit(sim, def, TEAM_ENEMY, rightPos[i].x, rightPos[i].y);
      if (!def.canCross) u.x = Math.max(u.x, RIFT_R + def.radius + 10);
    });

    setP1Count(hostRoster.length);
    setP2Count(guestRoster.length);
    setWinner(null);
    hostReadyFight.current = false;
    guestReadyFight.current = false;
    setMyReady(false);
    setOppReady(false);
    setPhase("deploy");
  }, [hostRoster, guestRoster, setPhase]);

  // Handle incoming network messages
  useEffect(() => {
    network.setCallbacks({
      onDisconnect: () => {
        onQuit();
      },
      onMessage: (msg: NetMessage) => {
        if (msg.type === "DEPLOY_UPDATE" && isHost) {
          const u = simRef.current.units.find((x) => x.uid === msg.uid && x.team === TEAM_ENEMY);
          if (u) {
            u.x = msg.x;
            u.y = msg.y;
          }
        } else if (msg.type === "READY_FIGHT") {
          if (isHost) {
            guestReadyFight.current = true;
            setOppReady(true);
            if (hostReadyFight.current) {
              setPhase("battle");
            }
          } else {
            setOppReady(true);
          }
        } else if (msg.type === "ORDER" && isHost) {
          const u = simRef.current.units.find((x) => x.uid === msg.uid && x.team === TEAM_ENEMY);
          if (u) {
            issueOrder(u, msg.x, msg.y);
          }
        } else if (msg.type === "SIM_SYNC" && !isHost) {
          // Guest receives authoritative state from Host
          applySnapshot(msg.sim);
        } else if (msg.type === "REMATCH") {
          setupMatch();
        }
      },
    });

    if (isHost) {
      setupMatch();
    }
  }, [network, isHost, setupMatch, onQuit, setPhase]);

  // Guest applies state snapshot from Host
  const applySnapshot = (snapshot: SerializedSim) => {
    const sim = simRef.current;
    if (snapshot.phase !== phaseRef.current) {
      setPhase(snapshot.phase);
    }
    if (snapshot.winnerTeam !== null) {
      setWinner(snapshot.winnerTeam);
    }
    if (snapshot.shakePower > 0) {
      shakeRef.current = Math.min(16, shakeRef.current + snapshot.shakePower);
    }

    // Sync units
    sim.units = snapshot.units.map((su) => {
      const existing = sim.units.find((u) => u.uid === su.uid);
      const def = [...hostRoster, ...guestRoster].find((d) => d.id === su.defId) || hostRoster[0];
      if (existing) {
        existing.x = su.x;
        existing.y = su.y;
        existing.hp = su.hp;
        existing.maxHp = su.maxHp;
        existing.facing = su.facing;
        existing.dead = su.dead;
        existing.flash = su.flash;
        existing.swing = su.swing;
        return existing;
      } else {
        return {
          uid: su.uid,
          def,
          team: su.team,
          x: su.x,
          y: su.y,
          hp: su.hp,
          maxHp: su.maxHp,
          dmg: su.dmg,
          cdLeft: 0,
          targetUid: null,
          order: null,
          slowUntil: 0,
          flash: su.flash,
          swing: su.swing,
          facing: su.facing,
          bobPhase: 0,
          dead: su.dead,
        };
      }
    });

    // Sync projectiles
    sim.projectiles = snapshot.projectiles.map((sp) => ({
      kind: sp.kind as any,
      team: sp.team,
      x: sp.x,
      y: sp.y,
      sx: sp.x,
      sy: sp.y,
      tx: sp.x,
      ty: sp.y,
      t: 0.5,
      dur: 1,
      dmg: 0,
      splash: 0,
      targetUid: null,
      sourceUid: 0,
      lifesteal: 0,
      slows: false,
      color: sp.color,
    }));

    // Sync floating texts
    sim.floats = snapshot.floats.map((sf) => ({
      x: sf.x,
      y: sf.y,
      text: sf.text,
      color: sf.color,
      life: 0.6,
      maxLife: 0.6,
      big: sf.big,
    }));

    const allies = aliveUnits(sim, TEAM_PLAYER);
    const foes = aliveUnits(sim, TEAM_ENEMY);
    setP1Count(allies.length);
    setP2Count(foes.length);
  };

  // Host serializes simulation to send to Guest
  const serializeSim = (): SerializedSim => {
    const sim = simRef.current;
    let shakePower = 0;
    for (const ev of sim.events) {
      if (ev.type === "shake") shakePower += ev.power;
      else if (ev.type === "hit" && ev.big) shakePower += 2;
    }

    return {
      units: sim.units.map((u) => ({
        uid: u.uid,
        defId: u.def.id,
        team: u.team,
        x: Math.round(u.x * 10) / 10,
        y: Math.round(u.y * 10) / 10,
        hp: u.hp,
        maxHp: u.maxHp,
        dmg: u.dmg,
        facing: u.facing,
        dead: u.dead,
        flash: u.flash,
        swing: u.swing,
      })),
      projectiles: sim.projectiles.map((p) => ({
        kind: p.kind,
        team: p.team,
        x: Math.round(p.x),
        y: Math.round(p.y),
        color: p.color,
      })),
      floats: sim.floats.map((f) => ({
        x: Math.round(f.x),
        y: Math.round(f.y),
        text: f.text,
        color: f.color,
        big: f.big,
      })),
      phase: phaseRef.current,
      winnerTeam: winner,
      shakePower,
    };
  };

  // ── Main Render & Simulation Loop ──
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
    let lastSync = 0;
    let lastPing = 0;
    let scale = 1;

    const resize = () => {
      const wrap = wrapRef.current!;
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      scale = (rect.width * dpr) / WORLD_W;
    };
    resize();
    window.addEventListener("resize", resize);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      let dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sim = simRef.current;
      const rc = rcRef.current;
      const ph = phaseRef.current;

      // Ping check
      if (now - lastPing > 2000) {
        lastPing = now;
        network.send({ type: "PING", time: now });
        setLatency(network.latency);
      }

      if (isHost) {
        if (ph === "battle") {
          updateSim(sim, dt, true);

          for (const ev of sim.events) {
            if (ev.type === "shake") shakeRef.current = Math.min(16, shakeRef.current + ev.power);
            else if (ev.type === "hit" && ev.big) shakeRef.current = Math.min(16, shakeRef.current + 2);
          }

          const p1Alive = aliveUnits(sim, TEAM_PLAYER);
          const p2Alive = aliveUnits(sim, TEAM_ENEMY);
          setP1Count(p1Alive.length);
          setP2Count(p2Alive.length);

          if (p1Alive.length === 0 && p2Alive.length === 0) {
            setWinner(-1); // Draw
            setPhase("gameover");
          } else if (p1Alive.length === 0) {
            setWinner(TEAM_ENEMY); // Player 2 wins
            setPhase("gameover");
          } else if (p2Alive.length === 0) {
            setWinner(TEAM_PLAYER); // Player 1 wins
            setPhase("gameover");
          }
        } else {
          updateSim(sim, dt, false);
        }

        // Broadcast authoritative snapshot to guest (30 times/sec)
        if (now - lastSync > 33) {
          lastSync = now;
          network.send({
            type: "SIM_SYNC",
            sim: serializeSim(),
          });
          sim.events.length = 0;
        }
      } else {
        // Guest: run animation updates
        if (ph === "battle") {
          sim.time += dt;
          for (const u of sim.units) {
            if (u.flash > 0) u.flash = Math.max(0, u.flash - dt);
            if (u.swing > 0) u.swing = Math.max(0, u.swing - dt);
          }
        }
      }

      // Order marker decay
      if (rc.orderMarker) {
        rc.orderMarker.t -= dt;
        if (rc.orderMarker.t <= 0) rc.orderMarker = null;
      }

      // Shake decay
      shakeRef.current *= Math.exp(-6 * dt);
      const s = shakeRef.current;
      rc.shakeX = rand(-s, s) * 0.6;
      rc.shakeY = rand(-s, s) * 0.6;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawWorld(ctx, sim, rc, scale);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [isHost, network, setPhase, winner]);

  // ── Pointer Input Handling ──
  const toWorld = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * WORLD_W,
      y: ((e.clientY - rect.top) / rect.height) * WORLD_H,
    };
  };

  const unitAt = (x: number, y: number, team: number): Unit | null => {
    let best: Unit | null = null;
    let bestD = 75;
    for (const u of simRef.current.units) {
      if (u.dead || u.team !== team) continue;
      const d = Math.hypot(u.x - x, u.y - y) - u.def.radius;
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  };

  const getSelected = (): Unit | null => {
    const rc = rcRef.current;
    if (rc.selectedUid == null) return null;
    return simRef.current.units.find((x) => x.uid === rc.selectedUid && !x.dead) ?? null;
  };

  const selectUnit = (u: Unit | null) => {
    if (u) haptics.light();
    rcRef.current.selectedUid = u ? u.uid : null;
    setSelected(u ? u.def : null);
  };

  const clampDeploy = (u: Unit, x: number, y: number) => {
    const r = u.def.radius;
    if (myTeam === TEAM_PLAYER) {
      // Left side deploy
      u.x = Math.max(24 + r, Math.min(RIFT_L - 24 - r, x));
    } else {
      // Right side deploy
      u.x = Math.max(RIFT_R + 24 + r, Math.min(WORLD_W - 24 - r, x));
    }
    u.y = Math.max(FIELD_TOP + r, Math.min(FIELD_BOT - r, y));

    if (!isHost) {
      network.send({
        type: "DEPLOY_UPDATE",
        uid: u.uid,
        x: u.x,
        y: u.y,
      });
    }
  };

  const issueOrder = (u: Unit, x: number, y: number) => {
    haptics.medium();
    const r = u.def.radius;
    let ox = x;
    if (!u.def.canCross) {
      if (u.team === TEAM_PLAYER) ox = Math.min(ox, RIFT_L - r);
      else ox = Math.max(ox, RIFT_R + r);
    }
    ox = Math.max(24 + r, Math.min(WORLD_W - 24 - r, ox));
    const oy = Math.max(FIELD_TOP + r, Math.min(FIELD_BOT - r, y));
    u.order = { x: ox, y: oy };
    rcRef.current.orderMarker = { x: ox, y: oy, t: 0.6 };

    if (!isHost) {
      network.send({
        type: "ORDER",
        uid: u.uid,
        x: ox,
        y: oy,
      });
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = toWorld(e);
    const ph = phaseRef.current;
    const rc = rcRef.current;
    const u = unitAt(p.x, p.y, myTeam);

    if (ph === "deploy") {
      if (u) {
        selectUnit(u);
        rc.dragUid = u.uid;
        pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "dragUnit" };
      } else {
        const sel = getSelected();
        if (sel) {
          clampDeploy(sel, p.x, p.y);
          rc.dragUid = sel.uid;
          rc.orderMarker = { x: sel.x, y: sel.y, t: 0.6 };
          pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "dragUnit" };
        } else {
          pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "none" };
        }
      }
    } else if (ph === "battle") {
      if (u) {
        selectUnit(u);
        rc.aim = { fromX: u.x, fromY: u.y, x: p.x, y: p.y };
        pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "aim" };
      } else {
        const sel = getSelected();
        if (sel) {
          issueOrder(sel, p.x, p.y);
          pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "order" };
        } else {
          pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "none" };
        }
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pr = pointerRef.current;
    if (!pr) return;
    const p = toWorld(e);
    if (Math.hypot(p.x - pr.downX, p.y - pr.downY) > 12) pr.moved = true;
    const rc = rcRef.current;

    if (pr.mode === "dragUnit" && rc.dragUid != null) {
      const u = simRef.current.units.find((x) => x.uid === rc.dragUid && !x.dead);
      if (u) clampDeploy(u, p.x, p.y);
    } else if (pr.mode === "aim") {
      const sel = getSelected();
      if (sel && rc.aim) {
        rc.aim.fromX = sel.x;
        rc.aim.fromY = sel.y;
        rc.aim.x = p.x;
        rc.aim.y = p.y;
      }
    } else if (pr.mode === "order") {
      const sel = getSelected();
      if (sel && pr.moved) issueOrder(sel, p.x, p.y);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const pr = pointerRef.current;
    const rc = rcRef.current;
    if (pr && pr.mode === "aim") {
      const sel = getSelected();
      const p = toWorld(e);
      if (sel && pr.moved) issueOrder(sel, p.x, p.y);
    }
    rc.aim = null;
    rc.dragUid = null;
    pointerRef.current = null;
  };

  const handleFightClick = () => {
    haptics.heavy();
    setMyReady(true);
    if (isHost) {
      hostReadyFight.current = true;
      network.send({ type: "READY_FIGHT", team: TEAM_PLAYER });
      if (guestReadyFight.current) {
        setPhase("battle");
      }
    } else {
      network.send({ type: "READY_FIGHT", team: TEAM_ENEMY });
    }
  };

  const handleRematch = () => {
    haptics.medium();
    network.send({ type: "REMATCH" });
    if (isHost) {
      setupMatch();
    }
  };

  const didIWin = winner === myTeam;
  const isDraw = winner === -1;

  // Trigger victory/defeat haptic when gameover triggers
  useEffect(() => {
    if (phase === "gameover" && winner !== null) {
      if (didIWin) haptics.success();
      else if (!isDraw) haptics.defeat();
    }
  }, [phase, winner, didIWin, isDraw]);

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0d1322] select-none touch-none pt-[env(safe-area-inset-top,4px)] pb-[env(safe-area-inset-bottom,4px)]">
      {/* Portrait rotation helper banner */}
      {isPortrait && (
        <div className="bg-gradient-to-r from-violet-900/60 via-indigo-900/60 to-violet-900/60 border-b border-violet-500/30 px-2 py-1 text-center text-[10px] text-violet-200 flex items-center justify-center gap-1.5 animate-pulse">
          <span>🔄</span>
          <span>Rotate phone to landscape for expanded battlefield view</span>
        </div>
      )}

      {/* Top HUD */}
      <div className="flex items-center justify-between px-2.5 py-1.5 sm:px-5 sm:py-2 z-10">
        <div className="flex items-center gap-1.5 sm:gap-3">
          <div className="rounded-lg bg-violet-500/20 border border-violet-400/30 px-2 sm:px-2.5 py-0.5 sm:py-1 text-violet-200 text-xs sm:text-sm font-black tracking-wide">
            1v1 PVP
          </div>
          <div className="text-[10px] sm:text-[11px] text-emerald-400 font-mono hidden sm:inline">
            ● {latency}ms
          </div>
        </div>

        {/* Armies count */}
        <div className="flex items-center gap-1.5 sm:gap-3 text-xs sm:text-sm font-bold">
          <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg border ${myTeam === TEAM_PLAYER ? "bg-sky-500/20 border-sky-400 text-sky-200" : "bg-slate-800 text-slate-400 border-slate-700"}`}>
            🛡️ BLUE: {p1Count} {isHost && "(YOU)"}
          </div>
          <span className="text-slate-500 text-[10px] sm:text-xs">vs</span>
          <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg border ${myTeam === TEAM_ENEMY ? "bg-rose-500/20 border-rose-400 text-rose-200" : "bg-slate-800 text-slate-400 border-slate-700"}`}>
            ⚔️ RED: {p2Count} {!isHost && "(YOU)"}
          </div>
        </div>

        <button
          onClick={() => {
            haptics.light();
            onQuit();
          }}
          className="rounded-lg bg-slate-700/60 border border-slate-500/40 px-2.5 sm:px-3 py-0.5 sm:py-1 font-bold text-slate-200 active:scale-95 transition text-xs sm:text-sm touch-manipulation"
        >
          ✕ Quit
        </button>
      </div>

      {/* Main Battlefield Canvas */}
      <div ref={wrapRef} className="relative flex-1 mx-1.5 sm:mx-2 mb-1.5 sm:mb-2 rounded-xl overflow-hidden ring-1 ring-slate-700/50" style={{ maxHeight: "calc(100dvh - 60px)" }}>
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />

        {/* Deploy Phase Controls */}
        {phase === "deploy" && (
          <div className="absolute inset-x-0 bottom-2 sm:bottom-3 flex flex-col items-center gap-1.5 sm:gap-2 pointer-events-none px-2">
            <div className="text-emerald-200/90 text-[10px] sm:text-sm font-medium bg-slate-900/80 rounded-full px-3.5 py-1 backdrop-blur border border-slate-700 text-center">
              Drag your {myTeam === TEAM_PLAYER ? "Blue" : "Red"} warriors in your zone
            </div>
            <button
              onClick={handleFightClick}
              disabled={myReady}
              className={`pointer-events-auto rounded-2xl px-8 sm:px-10 py-2.5 sm:py-3 text-base sm:text-xl font-black shadow-lg transition active:scale-95 touch-manipulation ${
                myReady
                  ? "bg-amber-400 text-amber-950 shadow-amber-500/30 animate-pulse"
                  : "bg-gradient-to-b from-emerald-400 to-emerald-600 text-emerald-950 shadow-emerald-500/30"
              }`}
            >
              {myReady ? "⏳ READY! WAITING FOR OPPONENT..." : oppReady ? "⚔️ OPPONENT READY — FIGHT!" : "⚔️ READY TO FIGHT!"}
            </button>
          </div>
        )}

        {/* Battle Phase Selection Chip */}
        {(phase === "battle" || phase === "deploy") && selected && (
          <div className="absolute inset-x-0 bottom-2 flex justify-center pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-slate-900/90 border border-emerald-400/50 pl-2 pr-1.5 py-1 backdrop-blur shadow-lg">
              <span className="text-xl sm:text-2xl leading-none">{selected.emoji}</span>
              <div className="leading-tight">
                <div className="text-[11px] sm:text-xs font-black text-slate-100">{selected.name}</div>
                <div className="text-[9px] sm:text-[10px] text-emerald-300">
                  {phase === "deploy" ? "Drag to reposition" : "Tap ground to move"}
                </div>
              </div>
              <button
                onClick={() => {
                  haptics.light();
                  selectUnit(null);
                }}
                className="ml-1 w-6 h-6 rounded-full bg-slate-700/80 text-slate-300 text-xs font-bold active:scale-90 touch-manipulation"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Game Over Victory / Defeat Overlay */}
        {phase === "gameover" && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
            <div className="text-center space-y-3 sm:space-y-4 animate-[popin_.3s_ease-out]">
              <div className="text-5xl sm:text-6xl mb-1">{didIWin ? "🏆" : isDraw ? "⚖️" : "💀"}</div>
              <div className={`text-4xl sm:text-7xl font-black tracking-tight ${didIWin ? "text-amber-300 drop-shadow-[0_0_30px_rgba(251,191,36,0.5)]" : isDraw ? "text-slate-200" : "text-rose-400"}`}>
                {didIWin ? "VICTORY!" : isDraw ? "DRAW BATTLE!" : "DEFEATED"}
              </div>
              <p className="text-slate-300 text-xs sm:text-base max-w-sm mx-auto">
                {didIWin ? "You shattered the enemy warband and conquered the Rift!" : "Your warband has fallen in battle."}
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3 justify-center pt-2">
                <button
                  onClick={handleRematch}
                  className="rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 px-7 sm:px-8 py-3 sm:py-3.5 text-base sm:text-lg font-black text-emerald-950 shadow-lg shadow-emerald-500/30 active:scale-95 transition touch-manipulation"
                >
                  🔄 REMATCH
                </button>
                <button
                  onClick={() => {
                    haptics.light();
                    onQuit();
                  }}
                  className="rounded-2xl bg-slate-800 border border-slate-600 px-7 sm:px-8 py-3 sm:py-3.5 text-base sm:text-lg font-bold text-slate-200 active:scale-95 transition touch-manipulation"
                >
                  🏠 Leave Match
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
