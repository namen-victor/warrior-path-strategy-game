import { useEffect, useRef, useState, useCallback } from "react";
import {
  WarriorDef,
  WARRIORS,
  WORLD_W,
  WORLD_H,
  RIFT_L,
  RIFT_R,
  FIELD_TOP,
  FIELD_BOT,
  TEAM_PLAYER,
  TEAM_ENEMY,
  pickRandom,
  rand,
} from "../game/data";
import { createSim, spawnUnit, updateSim, aliveUnits, SimState, Unit } from "../game/engine";
import { drawWorld, RenderCtx } from "../game/render";
import { haptics } from "../utils/haptics";

type Phase = "deploy" | "battle" | "waveclear" | "reinforce" | "defeat";

interface Props {
  roster: WarriorDef[];
  onGameOver: (score: number, wave: number) => void;
  onQuit: () => void;
}

const killPoints = (u: Unit) => Math.round(u.def.hp / 10 + u.def.dmg);

function defaultPositions(n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const midY = (FIELD_TOP + FIELD_BOT) / 2;
  for (let i = 0; i < n; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    out.push({ x: 250 - col * 90, y: midY + (row - 1) * 84 + col * 40 });
  }
  return out;
}

export default function BattleScreen({ roster, onGameOver, onQuit }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const simRef = useRef<SimState>(createSim());
  const rcRef = useRef<RenderCtx>({ phase: "deploy", selectedUid: null, dragUid: null, orderMarker: null, aim: null, shakeX: 0, shakeY: 0 });
  const shakeRef = useRef(0);
  const phaseRef = useRef<Phase>("deploy");
  const scoreRef = useRef(0);
  const pausedRef = useRef(false);
  const speedRef = useRef(1);
  const defeatTimer = useRef(0);
  const pointerRef = useRef<{
    downX: number;
    downY: number;
    moved: boolean;
    mode: "none" | "dragUnit" | "aim" | "order";
  } | null>(null);

  const [phase, setPhaseState] = useState<Phase>("deploy");
  const [wave, setWave] = useState(1);
  const [score, setScore] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [armyCount, setArmyCount] = useState(roster.length);
  const [enemyCount, setEnemyCount] = useState(0);
  const [waveBonus, setWaveBonus] = useState(0);
  const [offers, setOffers] = useState<WarriorDef[]>([]);
  const [hintPulse, setHintPulse] = useState(true);
  const [selected, setSelected] = useState<WarriorDef | null>(null);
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

  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    rcRef.current.phase = p === "battle" ? "battle" : p === "deploy" ? "deploy" : "roundend";
    setPhaseState(p);
  }, []);

  const addScore = useCallback((n: number) => {
    scoreRef.current += n;
    setScore(scoreRef.current);
  }, []);

  // ── init: spawn player roster ──
  useEffect(() => {
    const sim = simRef.current;
    sim.units = [];
    sim.projectiles = [];
    sim.particles = [];
    sim.floats = [];
    sim.events = [];
    sim.nextUid = 1;
    const pos = defaultPositions(roster.length);
    roster.forEach((def, i) => {
      const u = spawnUnit(sim, def, TEAM_PLAYER, pos[i].x, pos[i].y);
      if (!def.canCross) u.x = Math.min(u.x, RIFT_L - def.radius - 10);
    });
    setArmyCount(roster.length);
  }, [roster]);

  const spawnWave = useCallback((waveNum: number) => {
    const sim = simRef.current;
    sim.units = sim.units.filter((u) => u.team === TEAM_PLAYER && !u.dead);
    const count = Math.min(7, 3 + Math.ceil(waveNum / 1.5));
    const mult = 1 + 0.16 * (waveNum - 1);
    // guarantee at least 2 units that can cross the rift
    const crossers = WARRIORS.filter((w) => w.canCross);
    const picks: WarriorDef[] = [
      ...pickRandom(crossers, 2),
      ...pickRandom(WARRIORS, count - 2),
    ];
    const midY = (FIELD_TOP + FIELD_BOT) / 2;
    picks.forEach((def, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = WORLD_W - 250 + col * 90 + rand(-10, 10);
      const y = Math.max(FIELD_TOP + 30, Math.min(FIELD_BOT - 30, midY + (row - (picks.length / 4)) * 80 + col * 40 + rand(-10, 10)));
      const u = spawnUnit(sim, def, TEAM_ENEMY, x, y, mult);
      if (!def.canCross) u.x = Math.max(u.x, RIFT_R + def.radius + 10);
    });
    setEnemyCount(picks.length);
  }, []);

  const startFight = useCallback(() => {
    if (phaseRef.current !== "deploy") return;
    haptics.heavy();
    spawnWave(wave);
    rcRef.current.selectedUid = null;
    setPhase("battle");
    setHintPulse(true);
    setTimeout(() => setHintPulse(false), 4000);
    shakeRef.current = 6;
  }, [wave, spawnWave, setPhase]);

  const proceedAfterClear = useCallback(() => {
    haptics.light();
    const sim = simRef.current;
    // cleanup dead, heal survivors 40% of missing hp
    sim.units = sim.units.filter((u) => !u.dead && u.team === TEAM_PLAYER);
    sim.projectiles = [];
    for (const u of sim.units) {
      u.hp = Math.min(u.maxHp, Math.round(u.hp + (u.maxHp - u.hp) * 0.4));
      u.order = null;
      u.targetUid = null;
    }
    setArmyCount(sim.units.length);
    setEnemyCount(0);
    if (sim.units.length < 5) {
      setOffers(pickRandom(WARRIORS, 3));
      setPhase("reinforce");
    } else {
      setWave((w) => w + 1);
      setPhase("deploy");
    }
  }, [setPhase]);

  const takeReinforcement = useCallback((def: WarriorDef | null) => {
    haptics.medium();
    const sim = simRef.current;
    if (def) {
      const midY = (FIELD_TOP + FIELD_BOT) / 2;
      const u = spawnUnit(sim, def, TEAM_PLAYER, 200 + rand(-30, 30), midY + rand(-80, 80));
      if (!def.canCross) u.x = Math.min(u.x, RIFT_L - def.radius - 10);
    }
    setWave((w) => w + 1);
    setArmyCount(aliveUnits(sim, TEAM_PLAYER).length);
    setPhase("deploy");
  }, [setPhase]);

  // ── main loop ──
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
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

      if (!pausedRef.current) {
        let ts = speedRef.current;
        if (ph === "defeat") ts = 0.25;
        const step = dt * ts;
        if (ph === "battle" || ph === "defeat") {
          updateSim(sim, step, true);
        } else {
          updateSim(sim, step, false);
        }

        // drain events
        for (const ev of sim.events) {
          if (ev.type === "shake") shakeRef.current = Math.min(16, shakeRef.current + ev.power);
          else if (ev.type === "hit" && ev.big) shakeRef.current = Math.min(16, shakeRef.current + 2);
          else if (ev.type === "kill") {
            if (ev.unit.team === TEAM_ENEMY) addScore(killPoints(ev.unit));
          }
        }
        sim.events.length = 0;

        if (ph === "battle") {
          const allies = aliveUnits(sim, TEAM_PLAYER);
          const foes = aliveUnits(sim, TEAM_ENEMY);
          setArmyCount(allies.length);
          setEnemyCount(foes.length);
          // clear selection if the selected warrior has fallen
          if (rc.selectedUid != null && !allies.some((a) => a.uid === rc.selectedUid)) {
            rc.selectedUid = null;
            rc.aim = null;
            setSelected(null);
          }
          if (foes.length === 0) {
            const bonus = 100 * waveRefValue();
            setWaveBonus(bonus);
            addScore(bonus);
            shakeRef.current = 8;
            haptics.success();
            setPhase("waveclear");
          } else if (allies.length === 0) {
            defeatTimer.current = 1.4;
            haptics.defeat();
            setPhase("defeat");
          }
        } else if (ph === "defeat") {
          defeatTimer.current -= dt;
          if (defeatTimer.current <= 0) {
            onGameOver(scoreRef.current, waveRefValue());
            return;
          }
        }

        // order marker fade
        if (rc.orderMarker) {
          rc.orderMarker.t -= step;
          if (rc.orderMarker.t <= 0) rc.orderMarker = null;
        }
      }

      // shake decay (runs even paused so it settles)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // access latest wave inside RAF without stale closure
  const waveStateRef = useRef(1);
  useEffect(() => { waveStateRef.current = wave; }, [wave]);
  const waveRefValue = () => waveStateRef.current;

  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => { speedRef.current = speed; }, [speed]);

  // ── pointer input ──
  const toWorld = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * WORLD_W,
      y: ((e.clientY - rect.top) / rect.height) * WORLD_H,
    };
  };

  // Generous, forgiving hit-testing: pick the nearest friendly warrior
  // within a large touch radius (75px) so fingers never "miss".
  const unitAt = (x: number, y: number, team: number): Unit | null => {
    let best: Unit | null = null;
    let bestD = 75;
    for (const u of simRef.current.units) {
      if (u.dead || u.team !== team) continue;
      const d = Math.hypot(u.x - x, u.y - y) - u.def.radius;
      if (d < bestD) { bestD = d; best = u; }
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
    u.x = Math.max(24 + r, Math.min(RIFT_L - 24 - r, x));
    u.y = Math.max(FIELD_TOP + r, Math.min(FIELD_BOT - r, y));
  };

  const issueOrder = (u: Unit, x: number, y: number) => {
    haptics.medium();
    const r = u.def.radius;
    let ox = x;
    if (!u.def.canCross) ox = Math.min(ox, RIFT_L - r);
    ox = Math.max(24 + r, Math.min(WORLD_W - 24 - r, ox));
    const oy = Math.max(FIELD_TOP + r, Math.min(FIELD_BOT - r, y));
    u.order = { x: ox, y: oy };
    rcRef.current.orderMarker = { x: ox, y: oy, t: 0.6 };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (pausedRef.current) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = toWorld(e);
    const ph = phaseRef.current;
    const rc = rcRef.current;
    const u = unitAt(p.x, p.y, TEAM_PLAYER);

    if (ph === "deploy") {
      if (u) {
        // grab a warrior — drag it directly
        selectUnit(u);
        rc.dragUid = u.uid;
        pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "dragUnit" };
      } else {
        const sel = getSelected();
        if (sel) {
          // tap empty ground → selected warrior snaps there instantly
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
        // tap a warrior → select it; keep holding & drag to aim a move order
        selectUnit(u);
        rc.aim = { fromX: u.x, fromY: u.y, x: p.x, y: p.y };
        pointerRef.current = { downX: p.x, downY: p.y, moved: false, mode: "aim" };
      } else {
        const sel = getSelected();
        if (sel) {
          // tap ground → move order immediately; keep dragging to adjust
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
      if (sel) rc.aim = { fromX: sel.x, fromY: sel.y, x: p.x, y: p.y };
    } else if (pr.mode === "order") {
      // dragging after a ground tap keeps updating the destination
      const sel = getSelected();
      if (sel && pr.moved) issueOrder(sel, p.x, p.y);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const pr = pointerRef.current;
    if (!pr) return;
    const p = toWorld(e);
    const rc = rcRef.current;

    if (pr.mode === "dragUnit" && rc.dragUid != null) {
      const u = simRef.current.units.find((x) => x.uid === rc.dragUid && !x.dead);
      if (u) clampDeploy(u, p.x, p.y);
    } else if (pr.mode === "aim") {
      const sel = getSelected();
      // released after dragging away from the warrior → send them there
      if (sel && pr.moved) issueOrder(sel, p.x, p.y);
    }
    rc.aim = null;
    rc.dragUid = null;
    pointerRef.current = null;
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-[#0d1322] select-none touch-none pt-[env(safe-area-inset-top,4px)] pb-[env(safe-area-inset-bottom,4px)]">
      {/* Portrait rotation helper banner */}
      {isPortrait && (
        <div className="bg-gradient-to-r from-violet-900/60 via-indigo-900/60 to-violet-900/60 border-b border-violet-500/30 px-2 py-1 text-center text-[10px] text-violet-200 flex items-center justify-center gap-1.5 animate-pulse">
          <span>🔄</span>
          <span>Rotate phone to landscape for expanded battlefield view</span>
        </div>
      )}

      {/* HUD top bar */}
      <div className="flex items-center justify-between px-2.5 py-1.5 sm:px-5 sm:py-2 z-10">
        <div className="flex items-center gap-1.5 sm:gap-3">
          <div className="rounded-lg bg-violet-500/20 border border-violet-400/30 px-2 sm:px-2.5 py-0.5 sm:py-1 text-violet-200 text-xs sm:text-sm font-bold tracking-wide">
            WAVE {wave}
          </div>
          <div className="rounded-lg bg-amber-400/10 border border-amber-300/30 px-2 sm:px-2.5 py-0.5 sm:py-1 text-amber-200 text-xs sm:text-sm font-bold tabular-nums">
            ★ {score.toLocaleString()}
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm">
          <div className="flex items-center gap-1.5 sm:gap-2 mr-1">
            <span className="text-sky-300 font-semibold text-xs sm:text-sm">🛡 {armyCount}</span>
            <span className="text-slate-500 text-[10px] sm:text-xs">vs</span>
            <span className="text-rose-300 font-semibold text-xs sm:text-sm">{enemyCount} ⚔</span>
          </div>
          {phase === "battle" && (
            <button
              onClick={() => {
                haptics.light();
                setSpeed((s) => (s === 1 ? 2 : 1));
              }}
              className="rounded-lg bg-slate-700/60 border border-slate-500/40 px-2 sm:px-2.5 py-0.5 sm:py-1 font-bold text-slate-200 active:scale-95 transition touch-manipulation"
            >
              {speed}×
            </button>
          )}
          <button
            onClick={() => {
              haptics.light();
              setPaused(true);
            }}
            className="rounded-lg bg-slate-700/60 border border-slate-500/40 px-2.5 sm:px-3 py-0.5 sm:py-1 font-bold text-slate-200 active:scale-95 transition touch-manipulation"
          >
            ⏸
          </button>
        </div>
      </div>

      {/* Canvas */}
      <div ref={wrapRef} className="relative flex-1 mx-1.5 sm:mx-2 mb-1.5 sm:mb-2 rounded-xl overflow-hidden ring-1 ring-slate-700/50" style={{ maxHeight: "calc(100dvh - 60px)" }}>
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />

        {/* Deploy controls */}
        {phase === "deploy" && (
          <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 pb-3 pointer-events-none">
            <div className="text-emerald-200/90 text-[11px] sm:text-sm font-medium bg-slate-900/80 rounded-full px-3.5 py-1 backdrop-blur mx-2 text-center">
              Drag warriors to deploy — wave {wave} approaches from the east
            </div>
            <button
              onClick={startFight}
              className="pointer-events-auto rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 px-8 sm:px-10 py-2.5 sm:py-3 text-base sm:text-xl font-black text-emerald-950 shadow-lg shadow-emerald-500/30 active:scale-95 transition animate-pulse touch-manipulation"
            >
              ⚔️ FIGHT!
            </button>
          </div>
        )}

        {/* Battle hint */}
        {phase === "battle" && hintPulse && !selected && (
          <div className="absolute inset-x-0 bottom-2 flex justify-center pointer-events-none px-2 text-center">
            <div className="text-sky-200/90 text-[11px] sm:text-sm bg-slate-900/80 rounded-full px-3.5 py-1 backdrop-blur animate-pulse">
              Tap a warrior to select — then tap or drag where they should go
            </div>
          </div>
        )}

        {/* Selected warrior chip */}
        {(phase === "battle" || phase === "deploy") && selected && (
          <div className={`absolute inset-x-0 ${phase === "deploy" ? "top-2" : "bottom-2"} flex justify-center pointer-events-none`}>
            <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-slate-900/90 border border-emerald-400/50 pl-2 pr-1.5 py-1 backdrop-blur shadow-lg shadow-emerald-500/10 animate-[popin_.2s_ease-out]">
              <span className="text-xl sm:text-2xl leading-none">{selected.emoji}</span>
              <div className="leading-tight">
                <div className="text-[11px] sm:text-xs font-black text-slate-100">{selected.name}</div>
                <div className="text-[9px] sm:text-[10px] text-emerald-300">
                  {phase === "deploy" ? "Tap or drag to reposition" : "Tap anywhere to move"}
                </div>
              </div>
              <button
                onClick={() => {
                  haptics.light();
                  selectUnit(null);
                }}
                className="ml-1 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-700/80 text-slate-300 text-xs sm:text-sm font-bold active:scale-90 transition touch-manipulation"
                aria-label="Deselect"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Wave cleared overlay */}
        {phase === "waveclear" && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3">
            <div className="text-center space-y-3 sm:space-y-4 animate-[popin_.3s_ease-out]">
              <div className="text-3xl sm:text-6xl font-black text-emerald-300 drop-shadow-[0_0_24px_rgba(52,211,153,0.5)]">
                WAVE {wave} CLEARED!
              </div>
              <div className="text-lg sm:text-xl text-amber-300 font-bold">+{waveBonus} bonus ★</div>
              <div className="text-slate-300 text-xs sm:text-sm">Survivors recover 40% of missing health</div>
              <button
                onClick={proceedAfterClear}
                className="rounded-2xl bg-gradient-to-b from-violet-400 to-violet-600 px-7 sm:px-8 py-2.5 sm:py-3 text-base sm:text-lg font-black text-violet-950 shadow-lg shadow-violet-500/30 active:scale-95 transition touch-manipulation"
              >
                CONTINUE →
              </button>
            </div>
          </div>
        )}

        {/* Reinforcement pick */}
        {phase === "reinforce" && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3">
            <div className="w-full max-w-lg text-center space-y-3 sm:space-y-4">
              <div className="text-xl sm:text-3xl font-black text-sky-200">RECRUIT REINFORCEMENT</div>
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {offers.map((def) => (
                  <button
                    key={def.id}
                    onClick={() => takeReinforcement(def)}
                    className="rounded-xl bg-slate-800/90 border-2 border-slate-600 hover:border-emerald-400 p-2 sm:p-3 text-left active:scale-95 transition space-y-1 touch-manipulation"
                  >
                    <div className="text-2xl sm:text-3xl text-center">{def.emoji}</div>
                    <div className="text-xs sm:text-sm font-bold text-slate-100 text-center truncate">{def.name}</div>
                    <div className="text-[9px] sm:text-[10px] text-slate-400 text-center">{def.role}</div>
                    <div className="text-[9px] sm:text-[10px] text-slate-300 flex justify-between"><span>❤️ {def.hp}</span><span>⚔ {def.dmg}</span></div>
                  </button>
                ))}
              </div>
              <button
                onClick={() => takeReinforcement(null)}
                className="text-slate-400 text-xs sm:text-sm underline underline-offset-4 touch-manipulation"
              >
                Skip
              </button>
            </div>
          </div>
        )}

        {/* Pause overlay */}
        {paused && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
            <div className="text-center space-y-4 sm:space-y-5">
              <div className="text-4xl sm:text-5xl font-black text-slate-100 tracking-widest">PAUSED</div>
              <div className="flex flex-col gap-3 w-52 sm:w-56 mx-auto">
                <button
                  onClick={() => {
                    haptics.light();
                    setPaused(false);
                  }}
                  className="rounded-xl bg-gradient-to-b from-emerald-400 to-emerald-600 py-3 font-black text-emerald-950 active:scale-95 transition touch-manipulation"
                >
                  ▶ RESUME
                </button>
                <button
                  onClick={() => {
                    haptics.light();
                    onQuit();
                  }}
                  className="rounded-xl bg-slate-700/80 border border-slate-500/40 py-3 font-bold text-slate-200 active:scale-95 transition touch-manipulation"
                >
                  🏠 MAIN MENU
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Defeat flash */}
        {phase === "defeat" && (
          <div className="absolute inset-0 pointer-events-none bg-rose-500/10 animate-pulse" />
        )}
      </div>
    </div>
  );
}
