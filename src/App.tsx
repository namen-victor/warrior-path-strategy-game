import { useCallback, useEffect, useRef, useState } from "react";
import { WARRIORS, WarriorDef, pickRandom } from "./game/data";
import DraftScreen from "./screens/DraftScreen";
import BattleScreen from "./screens/BattleScreen";
import MultiplayerLobby from "./screens/MultiplayerLobby";
import PvPBattleScreen from "./screens/PvPBattleScreen";
import { P2PNetwork } from "./multiplayer/p2p";
import { haptics } from "./utils/haptics";

type Screen = "menu" | "draft" | "battle" | "gameover" | "multiplayer" | "pvp";

interface ScoreEntry {
  score: number;
  wave: number;
  date: string;
}

const LS_KEY = "riftwarband.scores.v1";

function loadScores(): ScoreEntry[] {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "[]");
  } catch {
    return [];
  }
}
function saveScore(entry: ScoreEntry): ScoreEntry[] {
  const all = [...loadScores(), entry].sort((a, b) => b.score - a.score).slice(0, 8);
  localStorage.setItem(LS_KEY, JSON.stringify(all));
  return all;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [roster, setRoster] = useState<WarriorDef[]>([]);
  const [battleKey, setBattleKey] = useState(0);
  const [lastScore, setLastScore] = useState(0);
  const [lastWave, setLastWave] = useState(1);
  const [scores, setScores] = useState<ScoreEntry[]>(loadScores);
  const [isNewBest, setIsNewBest] = useState(false);

  // PvP state
  const [pvpNet, setPvpNet] = useState<P2PNetwork | null>(null);
  const [isPvpHost, setIsPvpHost] = useState(true);
  const [pvpHostRoster, setPvpHostRoster] = useState<WarriorDef[]>([]);
  const [pvpGuestRoster, setPvpGuestRoster] = useState<WarriorDef[]>([]);
  const [initialRoomCode, setInitialRoomCode] = useState<string | undefined>(undefined);

  // Check URL query for room invite
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const room = params.get("room");
    if (room) {
      setInitialRoomCode(room);
      setScreen("multiplayer");
    }
  }, []);

  const startBattle = useCallback((r: WarriorDef[]) => {
    haptics.medium();
    setRoster(r);
    setBattleKey((k) => k + 1);
    setScreen("battle");
  }, []);

  const quickBattle = useCallback(() => {
    haptics.medium();
    startBattle(pickRandom(WARRIORS, 5));
  }, [startBattle]);

  const onGameOver = useCallback((score: number, wave: number) => {
    haptics.defeat();
    setLastScore(score);
    setLastWave(wave);
    const prev = loadScores();
    const best = prev.length ? prev[0].score : 0;
    setIsNewBest(score > best && score > 0);
    setScores(saveScore({ score, wave, date: new Date().toLocaleDateString() }));
    setScreen("gameover");
  }, []);

  const startPvP = useCallback((network: P2PNetwork, isHost: boolean, hostR: WarriorDef[], guestR: WarriorDef[]) => {
    haptics.success();
    setPvpNet(network);
    setIsPvpHost(isHost);
    setPvpHostRoster(hostR);
    setPvpGuestRoster(guestR);
    setScreen("pvp");
  }, []);

  const quitPvP = useCallback(() => {
    haptics.light();
    if (pvpNet) {
      pvpNet.disconnect();
      setPvpNet(null);
    }
    setScreen("menu");
  }, [pvpNet]);

  if (screen === "multiplayer")
    return (
      <MultiplayerLobby
        initialRoomCode={initialRoomCode}
        onStartPvP={startPvP}
        onBack={() => {
          haptics.light();
          setScreen("menu");
        }}
      />
    );

  if (screen === "pvp" && pvpNet)
    return (
      <PvPBattleScreen
        network={pvpNet}
        isHost={isPvpHost}
        hostRoster={pvpHostRoster}
        guestRoster={pvpGuestRoster}
        onQuit={quitPvP}
      />
    );

  if (screen === "draft")
    return (
      <DraftScreen
        onStart={startBattle}
        onBack={() => {
          haptics.light();
          setScreen("menu");
        }}
      />
    );

  if (screen === "battle")
    return (
      <BattleScreen
        key={battleKey}
        roster={roster}
        onGameOver={onGameOver}
        onQuit={() => {
          haptics.light();
          setScreen("menu");
        }}
      />
    );

  if (screen === "gameover")
    return (
      <GameOver
        score={lastScore}
        wave={lastWave}
        scores={scores}
        isNewBest={isNewBest}
        onRestart={() => {
          haptics.medium();
          startBattle(roster);
        }}
        onDraft={() => {
          haptics.light();
          setScreen("draft");
        }}
        onMenu={() => {
          haptics.light();
          setScreen("menu");
        }}
      />
    );

  return (
    <Menu
      scores={scores}
      onDraft={() => {
        haptics.light();
        setScreen("draft");
      }}
      onQuick={quickBattle}
      onMultiplayer={() => {
        haptics.light();
        setInitialRoomCode(undefined);
        setScreen("multiplayer");
      }}
    />
  );
}

// ── Menu ─────────────────────────────────────────────────────────────
function Menu({
  scores,
  onDraft,
  onQuick,
  onMultiplayer,
}: {
  scores: ScoreEntry[];
  onDraft: () => void;
  onQuick: () => void;
  onMultiplayer: () => void;
}) {
  return (
    <div className="fixed inset-0 overflow-y-auto bg-gradient-to-b from-[#0d1322] via-[#151d38] to-[#1f1240] text-slate-100 select-none pb-[env(safe-area-inset-bottom,16px)] pt-[env(safe-area-inset-top,16px)]">
      <FloatingWarriors />
      <div className="relative min-h-full flex flex-col items-center justify-center gap-6 sm:gap-7 px-4 sm:px-6 py-6 sm:py-10">
        <div className="text-center space-y-2">
          <div className="text-5xl sm:text-6xl mb-1 animate-[bounce_2.5s_infinite]">⚔️</div>
          <h1 className="text-4xl sm:text-7xl font-black tracking-tight bg-gradient-to-r from-sky-300 via-violet-300 to-rose-300 bg-clip-text text-transparent drop-shadow-[0_0_30px_rgba(139,92,246,0.4)]">
            RIFT WARBAND
          </h1>
          <p className="text-slate-400 text-xs sm:text-base max-w-md mx-auto px-2">
            Draft 5 warriors. Hold the rift. Survive endless waves solo, or duel friends online in 1v1 PvP.
          </p>
        </div>

        <div className="flex flex-col gap-3 w-full max-w-xs px-2 sm:px-0">
          <button
            onClick={onMultiplayer}
            className="rounded-2xl bg-gradient-to-b from-sky-400 via-indigo-500 to-violet-600 py-3.5 sm:py-4 text-lg sm:text-xl font-black text-white shadow-lg shadow-indigo-500/40 active:scale-95 transition hover:brightness-110 border border-sky-300/30 touch-manipulation"
          >
            🌐 PLAY ONLINE (1v1)
          </button>
          <button
            onClick={onQuick}
            className="rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 py-3 sm:py-3.5 text-base sm:text-lg font-black text-emerald-950 shadow-lg shadow-emerald-500/40 active:scale-95 transition hover:brightness-110 touch-manipulation"
          >
            ⚡ QUICK BATTLE
          </button>
          <button
            onClick={onDraft}
            className="rounded-2xl bg-gradient-to-b from-violet-400 to-violet-600 py-3 sm:py-3.5 text-base sm:text-lg font-black text-violet-950 shadow-lg shadow-violet-500/40 active:scale-95 transition hover:brightness-110 touch-manipulation"
          >
            🛡️ DRAFT & CAMPAIGN
          </button>
        </div>

        <HighScores scores={scores} />

        <div className="text-[11px] text-slate-500 text-center max-w-sm leading-relaxed px-4">
          🏹 Ranged warriors can't cross the rift — they fire over it. Melee
          charge across. Tap any warrior mid-battle to redirect their path.
        </div>
      </div>
    </div>
  );
}

function FloatingWarriors() {
  const items = useRef(
    pickRandom(WARRIORS, 10).map((w, i) => ({
      emoji: w.emoji,
      left: (i * 97) % 100,
      delay: i * 1.7,
      dur: 14 + (i % 5) * 3,
      size: 22 + (i % 4) * 8,
    }))
  ).current;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-20">
      {items.map((it, i) => (
        <span
          key={i}
          className="absolute animate-[floatup_linear_infinite]"
          style={{
            left: `${it.left}%`,
            fontSize: it.size,
            animationDuration: `${it.dur}s`,
            animationDelay: `-${it.delay}s`,
          }}
        >
          {it.emoji}
        </span>
      ))}
    </div>
  );
}

function HighScores({ scores }: { scores: ScoreEntry[] }) {
  return (
    <div className="w-full max-w-xs rounded-2xl bg-slate-900/60 border border-slate-700/60 backdrop-blur p-4">
      <div className="text-center text-amber-300 font-black tracking-widest text-sm mb-2">
        🏆 HIGH SCORES
      </div>
      {scores.length === 0 ? (
        <div className="text-center text-slate-500 text-sm py-2">
          No battles fought yet. Be the first legend!
        </div>
      ) : (
        <div className="space-y-1">
          {scores.slice(0, 5).map((s, i) => (
            <div key={i} className="flex items-center text-sm gap-2">
              <span className={`w-5 font-black ${i === 0 ? "text-amber-300" : "text-slate-500"}`}>
                {i + 1}
              </span>
              <span className="font-bold tabular-nums text-slate-100">{s.score.toLocaleString()}</span>
              <span className="text-[11px] text-violet-300 ml-1">wave {s.wave}</span>
              <span className="ml-auto text-[10px] text-slate-500">{s.date}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Game Over ────────────────────────────────────────────────────────
function GameOver({
  score,
  wave,
  scores,
  isNewBest,
  onRestart,
  onDraft,
  onMenu,
}: {
  score: number;
  wave: number;
  scores: ScoreEntry[];
  isNewBest: boolean;
  onRestart: () => void;
  onDraft: () => void;
  onMenu: () => void;
}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      setShown(Math.round(score * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [score]);

  return (
    <div className="fixed inset-0 overflow-y-auto bg-gradient-to-b from-[#1a0d16] via-[#151d38] to-[#0d1322] text-slate-100 select-none">
      <div className="min-h-full flex flex-col items-center justify-center gap-6 px-6 py-10">
        <div className="text-center space-y-1 animate-[popin_.35s_ease-out]">
          <div className="text-5xl mb-2">💀</div>
          <h2 className="text-4xl sm:text-6xl font-black text-rose-400 tracking-tight">
            WARBAND FALLEN
          </h2>
          <p className="text-slate-400">You held the rift until wave {wave}</p>
        </div>

        {isNewBest && (
          <div className="rounded-full bg-amber-400/15 border border-amber-300/40 px-5 py-1.5 text-amber-300 font-black tracking-widest text-sm animate-pulse">
            ✨ NEW HIGH SCORE ✨
          </div>
        )}

        <div className="text-center">
          <div className="text-6xl sm:text-7xl font-black tabular-nums text-amber-300 drop-shadow-[0_0_24px_rgba(251,191,36,0.4)]">
            {shown.toLocaleString()}
          </div>
          <div className="text-slate-500 text-sm tracking-widest font-semibold mt-1">FINAL SCORE</div>
        </div>

        <div className="flex flex-col gap-3 w-full max-w-xs">
          <button
            onClick={onRestart}
            className="rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 py-4 text-xl font-black text-emerald-950 shadow-lg shadow-emerald-500/40 active:scale-95 transition"
          >
            🔄 SAME WARBAND — GO!
          </button>
          <button
            onClick={onDraft}
            className="rounded-2xl bg-gradient-to-b from-violet-400 to-violet-600 py-3 text-lg font-black text-violet-950 shadow-lg shadow-violet-500/30 active:scale-95 transition"
          >
            🛡️ NEW DRAFT
          </button>
          <button
            onClick={onMenu}
            className="rounded-xl bg-slate-800/80 border border-slate-600/50 py-2.5 font-bold text-slate-300 active:scale-95 transition"
          >
            🏠 Main Menu
          </button>
        </div>

        <HighScores scores={scores} />
      </div>
    </div>
  );
}
