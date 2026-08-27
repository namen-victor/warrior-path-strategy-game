import { useState } from "react";
import { WARRIORS, WarriorDef, pickRandom } from "../game/data";
import { haptics } from "../utils/haptics";

interface Props {
  onStart: (roster: WarriorDef[]) => void;
  onBack: () => void;
}

const ROLE_COLORS: Record<string, string> = {
  Tank: "text-sky-300 bg-sky-400/10 border-sky-400/30",
  Melee: "text-rose-300 bg-rose-400/10 border-rose-400/30",
  Ranged: "text-emerald-300 bg-emerald-400/10 border-emerald-400/30",
  Caster: "text-violet-300 bg-violet-400/10 border-violet-400/30",
  Support: "text-lime-300 bg-lime-400/10 border-lime-400/30",
  Siege: "text-amber-300 bg-amber-400/10 border-amber-400/30",
};

function StatBar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-6 sm:w-7 text-[8px] sm:text-[9px] text-slate-400 font-semibold">{label}</span>
      <div className="flex-1 h-1 sm:h-1.5 rounded-full bg-slate-700/80 overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
      </div>
    </div>
  );
}

export default function DraftScreen({ onStart, onBack }: Props) {
  const [picked, setPicked] = useState<string[]>([]);

  const toggle = (id: string) => {
    haptics.light();
    setPicked((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : p.length < 5 ? [...p, id] : p
    );
  };

  const ready = picked.length === 5;

  return (
    <div className="fixed inset-0 flex flex-col bg-gradient-to-b from-[#0d1322] via-[#131b2e] to-[#1a1030] text-slate-100 select-none pt-[env(safe-area-inset-top,8px)]">
      {/* header */}
      <div className="flex items-center justify-between px-3 py-2.5 sm:px-6">
        <button
          onClick={() => {
            haptics.light();
            onBack();
          }}
          className="text-slate-400 text-xs sm:text-sm font-semibold active:scale-95 touch-manipulation px-1 py-1"
        >
          ← Back
        </button>
        <div className="text-center">
          <div className="text-base sm:text-2xl font-black tracking-wide bg-gradient-to-r from-violet-300 to-sky-300 bg-clip-text text-transparent">
            DRAFT WARBAND
          </div>
          <div className="text-[10px] sm:text-xs text-slate-400">Choose 5 of 20 warriors</div>
        </div>
        <button
          onClick={() => {
            haptics.medium();
            setPicked(pickRandom(WARRIORS, 5).map((w) => w.id));
          }}
          className="text-violet-300 text-xs sm:text-sm font-semibold active:scale-95 touch-manipulation px-1 py-1"
        >
          🎲 Random
        </button>
      </div>

      {/* picked slots */}
      <div className="flex justify-center gap-1.5 sm:gap-2 px-3 pb-2">
        {Array.from({ length: 5 }).map((_, i) => {
          const def = picked[i] ? WARRIORS.find((w) => w.id === picked[i]) : null;
          return (
            <div
              key={i}
              onClick={() => def && toggle(def.id)}
              className={`w-11 h-11 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center text-xl sm:text-2xl border-2 transition touch-manipulation ${
                def
                  ? "bg-violet-500/20 border-violet-400/60 cursor-pointer shadow-[0_0_14px_rgba(139,92,246,0.35)] active:scale-95"
                  : "bg-slate-800/50 border-dashed border-slate-600/60"
              }`}
            >
              {def ? def.emoji : <span className="text-slate-600 text-xs sm:text-sm">{i + 1}</span>}
            </div>
          );
        })}
      </div>

      {/* grid */}
      <div className="flex-1 overflow-y-auto px-2.5 sm:px-6 pb-28">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-2.5 max-w-5xl mx-auto">
          {WARRIORS.map((w) => {
            const sel = picked.includes(w.id);
            const full = picked.length >= 5 && !sel;
            return (
              <button
                key={w.id}
                onClick={() => toggle(w.id)}
                className={`text-left rounded-xl p-2 sm:p-2.5 border-2 transition active:scale-[0.97] touch-manipulation ${
                  sel
                    ? "bg-violet-500/15 border-violet-400 shadow-[0_0_16px_rgba(139,92,246,0.3)]"
                    : full
                    ? "bg-slate-800/40 border-slate-700/60 opacity-40"
                    : "bg-slate-800/70 border-slate-600/60 hover:border-slate-400"
                }`}
              >
                <div className="flex items-center gap-1.5 sm:gap-2 mb-1">
                  <span className="text-xl sm:text-2xl">{w.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] sm:text-xs font-bold truncate">{w.name}</div>
                    <span className={`text-[8px] sm:text-[9px] px-1 sm:px-1.5 py-px rounded-full border font-semibold ${ROLE_COLORS[w.role]}`}>
                      {w.role}
                    </span>
                  </div>
                  {!w.canCross && <span className="text-[9px] sm:text-[10px]" title="Cannot cross rift">🚫</span>}
                </div>
                <div className="space-y-0.5 sm:space-y-1">
                  <StatBar label="HP" value={w.hp} max={780} color="bg-emerald-400" />
                  <StatBar label="DMG" value={w.dmg / w.cd} max={75} color="bg-rose-400" />
                  <StatBar label="RNG" value={w.range} max={390} color="bg-sky-400" />
                  <StatBar label="SPD" value={w.speed} max={140} color="bg-amber-400" />
                </div>
                <div className="mt-1 text-[8.5px] sm:text-[9px] text-slate-400 leading-tight line-clamp-2">{w.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* start button */}
      <div className="absolute inset-x-0 bottom-0 p-3 sm:p-4 bg-gradient-to-t from-[#0d1322] via-[#0d1322]/95 to-transparent pb-[calc(env(safe-area-inset-bottom,12px)+0.75rem)]">
        <button
          disabled={!ready}
          onClick={() => {
            haptics.medium();
            onStart(picked.map((id) => WARRIORS.find((w) => w.id === id)!));
          }}
          className={`w-full max-w-md mx-auto block rounded-2xl py-3 sm:py-3.5 text-base sm:text-lg font-black transition active:scale-95 touch-manipulation ${
            ready
              ? "bg-gradient-to-b from-emerald-400 to-emerald-600 text-emerald-950 shadow-lg shadow-emerald-500/30"
              : "bg-slate-800 text-slate-500 cursor-not-allowed"
          }`}
        >
          {ready ? "⚔️ TO BATTLE!" : `PICK ${5 - picked.length} MORE`}
        </button>
      </div>
    </div>
  );
}
