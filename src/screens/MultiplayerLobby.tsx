import { useState, useEffect, useRef, useCallback } from "react";
import { WARRIORS, WarriorDef, pickRandom } from "../game/data";
import { P2PNetwork, NetMessage } from "../multiplayer/p2p";
import { haptics } from "../utils/haptics";

interface Props {
  initialRoomCode?: string;
  onStartPvP: (network: P2PNetwork, isHost: boolean, hostRoster: WarriorDef[], guestRoster: WarriorDef[]) => void;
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

export default function MultiplayerLobby({ initialRoomCode, onStartPvP, onBack }: Props) {
  const [mode, setMode] = useState<"menu" | "hosting" | "joining" | "room">("menu");
  const [roomCodeInput, setRoomCodeInput] = useState(initialRoomCode || "");
  const [hostedCode, setHostedCode] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  // In-room state
  const [isHost, setIsHost] = useState(false);
  const [myPicks, setMyPicks] = useState<string[]>([]);
  const [opponentPicks, setOpponentPicks] = useState<string[]>([]);
  const [myReady, setMyReady] = useState(false);
  const [opponentReady, setOpponentReady] = useState(false);

  const netRef = useRef<P2PNetwork | null>(null);

  // Initialize network
  const getNetwork = useCallback(() => {
    if (!netRef.current) {
      netRef.current = new P2PNetwork({
        onConnect: () => {
          setIsConnecting(false);
          setMode("room");
          setErrorMsg(null);
        },
        onDisconnect: () => {
          setErrorMsg("Opponent disconnected.");
          setMode("menu");
        },
        onError: (err) => {
          setIsConnecting(false);
          setErrorMsg(err.message || "Failed to connect.");
        },
        onMessage: (msg: NetMessage) => {
          if (msg.type === "LOBBY_UPDATE") {
            if (isHost) {
              setOpponentPicks(msg.guestRoster.map((w) => w.id));
              setOpponentReady(msg.guestReady);
            } else {
              setOpponentPicks(msg.hostRoster.map((w) => w.id));
              setOpponentReady(msg.hostReady);
            }
          } else if (msg.type === "MATCH_START") {
            if (netRef.current) {
              onStartPvP(netRef.current, isHost, msg.hostRoster, msg.guestRoster);
            }
          }
        },
      });
    }
    return netRef.current;
  }, [isHost, onStartPvP]);

  // Handle direct link room join
  useEffect(() => {
    if (initialRoomCode) {
      setMode("joining");
      setRoomCodeInput(initialRoomCode);
      const net = getNetwork();
      setIsConnecting(true);
      net
        .joinGame(initialRoomCode)
        .then(() => {
          setIsHost(false);
        })
        .catch((e) => {
          setErrorMsg("Could not join room: " + (e.message || "Room not found"));
          setIsConnecting(false);
        });
    }
  }, [initialRoomCode, getNetwork]);

  // Clean up network on unmount if leaving
  useEffect(() => {
    return () => {
      // Don't disconnect if navigating to battle!
    };
  }, []);

  const handleHost = async () => {
    haptics.medium();
    setErrorMsg(null);
    setIsConnecting(true);
    setMode("hosting");
    try {
      const net = getNetwork();
      setIsHost(true);
      const code = await net.hostGame();
      setHostedCode(code);
      setIsConnecting(false);
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to create room.");
      setIsConnecting(false);
      setMode("menu");
    }
  };

  const handleJoin = async () => {
    if (!roomCodeInput.trim()) return;
    haptics.medium();
    setErrorMsg(null);
    setIsConnecting(true);
    setMode("joining");
    try {
      const net = getNetwork();
      setIsHost(false);
      await net.joinGame(roomCodeInput.trim());
      setMode("room");
      setIsConnecting(false);
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to join room. Check code and try again.");
      setIsConnecting(false);
    }
  };

  const handleCopyLink = () => {
    haptics.light();
    const url = `${window.location.origin}${window.location.pathname}?room=${hostedCode}`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const togglePick = (id: string) => {
    if (myReady) return;
    haptics.light();
    setMyPicks((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 5 ? [...prev, id] : prev;
      syncLobbyState(next, myReady);
      return next;
    });
  };

  const setRandomPicks = () => {
    if (myReady) return;
    haptics.medium();
    const random = pickRandom(WARRIORS, 5).map((w) => w.id);
    setMyPicks(random);
    syncLobbyState(random, myReady);
  };

  const toggleReady = () => {
    if (myPicks.length !== 5) return;
    haptics.success();
    const nextReady = !myReady;
    setMyReady(nextReady);
    syncLobbyState(myPicks, nextReady);
  };

  const syncLobbyState = (picks: string[], ready: boolean) => {
    if (!netRef.current) return;
    const myRoster = picks.map((id) => WARRIORS.find((w) => w.id === id)!);
    const oppRoster = opponentPicks.map((id) => WARRIORS.find((w) => w.id === id)!);

    netRef.current.send({
      type: "LOBBY_UPDATE",
      hostRoster: isHost ? myRoster : oppRoster,
      guestRoster: isHost ? oppRoster : myRoster,
      hostReady: isHost ? ready : opponentReady,
      guestReady: isHost ? opponentReady : ready,
    });
  };

  // Launch PvP match once both are ready
  useEffect(() => {
    if (isHost && myReady && opponentReady && myPicks.length === 5 && opponentPicks.length === 5) {
      const hostRoster = myPicks.map((id) => WARRIORS.find((w) => w.id === id)!);
      const guestRoster = opponentPicks.map((id) => WARRIORS.find((w) => w.id === id)!);

      netRef.current?.send({
        type: "MATCH_START",
        hostRoster,
        guestRoster,
      });

      if (netRef.current) {
        onStartPvP(netRef.current, true, hostRoster, guestRoster);
      }
    }
  }, [isHost, myReady, opponentReady, myPicks, opponentPicks, onStartPvP]);

  // Leave room
  const handleExit = () => {
    haptics.light();
    if (netRef.current) {
      netRef.current.disconnect();
      netRef.current = null;
    }
    onBack();
  };

  // ── Step 1: Mode Select (Host / Join) ──
  if (mode !== "room") {
    return (
      <div className="fixed inset-0 overflow-y-auto bg-gradient-to-b from-[#0d1322] via-[#151d38] to-[#1f1240] text-slate-100 select-none pb-[env(safe-area-inset-bottom,16px)] pt-[env(safe-area-inset-top,16px)]">
        <div className="min-h-full flex flex-col items-center justify-center gap-6 px-4 sm:px-6 py-6 sm:py-10">
          <div className="text-center space-y-2">
            <div className="text-5xl mb-1">🌐</div>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight bg-gradient-to-r from-sky-300 via-violet-300 to-rose-300 bg-clip-text text-transparent">
              ONLINE MULTIPLAYER
            </h1>
            <p className="text-slate-400 text-xs sm:text-sm max-w-sm mx-auto px-2">
              Real-time 1v1 PvP over WebRTC. 100% free, zero lag, direct connection.
            </p>
          </div>

          {errorMsg && (
            <div className="w-full max-w-md p-3 rounded-xl bg-rose-500/20 border border-rose-500/50 text-rose-200 text-xs sm:text-sm text-center">
              ⚠️ {errorMsg}
            </div>
          )}

          {mode === "menu" && (
            <div className="flex flex-col gap-3 w-full max-w-xs px-2">
              <button
                onClick={handleHost}
                className="rounded-2xl bg-gradient-to-b from-violet-400 to-violet-600 py-3.5 sm:py-4 text-lg sm:text-xl font-black text-violet-950 shadow-lg shadow-violet-500/40 active:scale-95 transition hover:brightness-110 touch-manipulation"
              >
                👑 HOST A MATCH
              </button>
              <button
                onClick={() => {
                  haptics.light();
                  setMode("joining");
                }}
                className="rounded-2xl bg-gradient-to-b from-sky-400 to-sky-600 py-3.5 sm:py-4 text-lg sm:text-xl font-black text-sky-950 shadow-lg shadow-sky-500/40 active:scale-95 transition hover:brightness-110 touch-manipulation"
              >
                🎮 JOIN A MATCH
              </button>
              <button
                onClick={handleExit}
                className="mt-1 sm:mt-2 rounded-xl bg-slate-800/80 border border-slate-600/50 py-2.5 font-bold text-slate-300 active:scale-95 transition touch-manipulation"
              >
                ← Back to Menu
              </button>
            </div>
          )}

          {mode === "hosting" && (
            <div className="w-full max-w-md rounded-2xl bg-slate-900/70 border border-slate-700 p-5 sm:p-6 text-center space-y-4 backdrop-blur mx-2">
              <div className="text-xs uppercase tracking-widest text-violet-300 font-bold">Room Code</div>
              <div className="text-4xl sm:text-5xl font-black tracking-widest text-amber-300 bg-slate-800/80 rounded-xl py-3 border border-slate-600 font-mono">
                {hostedCode || "..."}
              </div>

              <div className="flex flex-col gap-2">
                <button
                  onClick={handleCopyLink}
                  className="rounded-xl bg-violet-600 hover:bg-violet-500 py-3 font-bold text-white shadow transition active:scale-95 touch-manipulation"
                >
                  {copied ? "✨ Link Copied to Clipboard!" : "📋 Copy Invite Link"}
                </button>
                <p className="text-xs text-slate-400">
                  Send this code or link to your friend. They can join from any browser!
                </p>
              </div>

              <div className="pt-2 flex items-center justify-center gap-2 text-slate-400 text-xs sm:text-sm animate-pulse">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                Waiting for friend to connect...
              </div>

              <button
                onClick={() => {
                  haptics.light();
                  netRef.current?.disconnect();
                  setMode("menu");
                }}
                className="text-xs text-slate-400 hover:text-slate-200 underline pt-1 touch-manipulation"
              >
                Cancel
              </button>
            </div>
          )}

          {mode === "joining" && (
            <div className="w-full max-w-md rounded-2xl bg-slate-900/70 border border-slate-700 p-5 sm:p-6 text-center space-y-4 backdrop-blur mx-2">
              <div className="text-xs uppercase tracking-widest text-sky-300 font-bold">Enter Room Code</div>
              <input
                type="text"
                maxLength={8}
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                placeholder="e.g. 785234"
                className="w-full text-center text-3xl sm:text-4xl font-black tracking-widest py-3 rounded-xl bg-slate-800 border border-slate-600 text-amber-300 focus:outline-none focus:border-sky-400 uppercase font-mono"
              />

              <div className="flex gap-2">
                <button
                  disabled={isConnecting || !roomCodeInput.trim()}
                  onClick={handleJoin}
                  className="flex-1 rounded-xl bg-gradient-to-b from-sky-400 to-sky-600 py-3 font-bold text-sky-950 shadow active:scale-95 transition disabled:opacity-50 touch-manipulation"
                >
                  {isConnecting ? "Connecting..." : "Connect →"}
                </button>
                <button
                  onClick={() => {
                    haptics.light();
                    setMode("menu");
                  }}
                  className="px-4 rounded-xl bg-slate-800 border border-slate-600 text-slate-300 active:scale-95 transition touch-manipulation"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Step 2: In-Room Draft & Ready Screen ──
  const myReadyState = myReady && myPicks.length === 5;
  const oppReadyState = opponentReady && opponentPicks.length === 5;

  return (
    <div className="fixed inset-0 flex flex-col bg-gradient-to-b from-[#0d1322] via-[#131b2e] to-[#1a1030] text-slate-100 select-none pt-[env(safe-area-inset-top,8px)]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 sm:px-6 border-b border-slate-800">
        <button onClick={handleExit} className="text-slate-400 text-xs sm:text-sm font-semibold active:scale-95 touch-manipulation px-1 py-1">
          ← Leave
        </button>
        <div className="text-center">
          <div className="text-sm sm:text-xl font-black bg-gradient-to-r from-violet-300 to-sky-300 bg-clip-text text-transparent">
            1v1 PVP LOBBY
          </div>
          <div className="text-[9px] sm:text-[10px] text-emerald-400 font-mono">
            ● Connected • Room: {hostedCode || roomCodeInput}
          </div>
        </div>
        <button onClick={setRandomPicks} className="text-violet-300 text-xs sm:text-sm font-semibold active:scale-95 touch-manipulation px-1 py-1">
          🎲 Random
        </button>
      </div>

      {/* Matchup Banner */}
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2 px-3 py-2 bg-slate-900/50 border-b border-slate-800 text-center">
        <div className={`p-1.5 sm:p-2 rounded-xl border ${isHost ? "border-sky-500/50 bg-sky-500/10" : "border-slate-700 bg-slate-800/40"}`}>
          <div className="text-[11px] sm:text-xs font-bold text-sky-300 flex items-center justify-center gap-1">
            <span>🛡️ P1 (LEFT)</span>
            {isHost && <span className="text-[8px] sm:text-[9px] bg-sky-400/20 px-1 rounded text-sky-200">YOU</span>}
          </div>
          <div className="text-[11px] sm:text-xs font-semibold mt-0.5 sm:mt-1">
            {isHost
              ? myReadyState ? "✅ Ready!" : `Drafting (${myPicks.length}/5)`
              : oppReadyState ? "✅ Ready!" : `Drafting (${opponentPicks.length}/5)`}
          </div>
        </div>
        <div className={`p-1.5 sm:p-2 rounded-xl border ${!isHost ? "border-rose-500/50 bg-rose-500/10" : "border-slate-700 bg-slate-800/40"}`}>
          <div className="text-[11px] sm:text-xs font-bold text-rose-300 flex items-center justify-center gap-1">
            <span>⚔️ P2 (RIGHT)</span>
            {!isHost && <span className="text-[8px] sm:text-[9px] bg-rose-400/20 px-1 rounded text-rose-200">YOU</span>}
          </div>
          <div className="text-[11px] sm:text-xs font-semibold mt-0.5 sm:mt-1">
            {!isHost
              ? myReadyState ? "✅ Ready!" : `Drafting (${myPicks.length}/5)`
              : oppReadyState ? "✅ Ready!" : `Drafting (${opponentPicks.length}/5)`}
          </div>
        </div>
      </div>

      {/* Picked Slots */}
      <div className="flex justify-center gap-1.5 sm:gap-2 px-3 py-2">
        {Array.from({ length: 5 }).map((_, i) => {
          const def = myPicks[i] ? WARRIORS.find((w) => w.id === myPicks[i]) : null;
          return (
            <div
              key={i}
              onClick={() => def && togglePick(def.id)}
              className={`w-11 h-11 sm:w-13 sm:h-13 rounded-xl flex items-center justify-center text-xl sm:text-2xl border-2 transition touch-manipulation ${
                def
                  ? "bg-violet-500/20 border-violet-400/60 cursor-pointer shadow-[0_0_12px_rgba(139,92,246,0.3)] active:scale-95"
                  : "bg-slate-800/50 border-dashed border-slate-600/60"
              }`}
            >
              {def ? def.emoji : <span className="text-slate-600 text-xs">{i + 1}</span>}
            </div>
          );
        })}
      </div>

      {/* Grid of warriors */}
      <div className="flex-1 overflow-y-auto px-2.5 sm:px-6 pb-28">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 max-w-5xl mx-auto">
          {WARRIORS.map((w) => {
            const sel = myPicks.includes(w.id);
            const full = myPicks.length >= 5 && !sel;
            return (
              <button
                key={w.id}
                onClick={() => togglePick(w.id)}
                disabled={myReady}
                className={`text-left rounded-xl p-2 border-2 transition active:scale-[0.97] touch-manipulation ${
                  sel
                    ? "bg-violet-500/20 border-violet-400 shadow-[0_0_12px_rgba(139,92,246,0.3)]"
                    : full
                    ? "bg-slate-800/40 border-slate-700/60 opacity-40"
                    : "bg-slate-800/70 border-slate-600/60 hover:border-slate-400"
                }`}
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-xl">{w.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate">{w.name}</div>
                    <span className={`text-[8px] px-1 py-px rounded-full border font-semibold ${ROLE_COLORS[w.role]}`}>
                      {w.role}
                    </span>
                  </div>
                  {!w.canCross && <span className="text-[10px]" title="Cannot cross rift">🚫</span>}
                </div>
                <div className="text-[9px] text-slate-300 flex justify-between">
                  <span>❤️ {w.hp}</span>
                  <span>⚔️ {w.dmg}</span>
                  <span>🏹 {w.range}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Ready Button */}
      <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-[#0d1322] via-[#0d1322]/95 to-transparent pb-[calc(env(safe-area-inset-bottom,12px)+0.75rem)]">
        <button
          disabled={myPicks.length !== 5}
          onClick={toggleReady}
          className={`w-full max-w-md mx-auto block rounded-2xl py-3 sm:py-3.5 text-base sm:text-lg font-black transition active:scale-95 touch-manipulation ${
            myPicks.length !== 5
              ? "bg-slate-800 text-slate-500 cursor-not-allowed"
              : myReady
              ? "bg-amber-400 text-amber-950 shadow-lg shadow-amber-500/30 animate-pulse"
              : "bg-gradient-to-b from-emerald-400 to-emerald-600 text-emerald-950 shadow-lg shadow-emerald-500/30"
          }`}
        >
          {myPicks.length !== 5
            ? `PICK ${5 - myPicks.length} MORE WARRIORS`
            : myReady
            ? "⏳ READY! WAITING FOR OPPONENT..."
            : "⚔️ LOCK IN & READY"}
        </button>
      </div>
    </div>
  );
}
