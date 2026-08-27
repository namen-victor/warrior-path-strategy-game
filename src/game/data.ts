// ── Warrior definitions & core constants ─────────────────────────────

export type ProjectileKind =
  | "none"
  | "arrow"
  | "bolt"
  | "magic"
  | "fire"
  | "frost"
  | "skull"
  | "rock";

export interface WarriorDef {
  id: string;
  name: string;
  emoji: string;
  role: "Tank" | "Melee" | "Ranged" | "Caster" | "Support" | "Siege";
  desc: string;
  hp: number;
  dmg: number; // damage per hit (or heal per pulse for Support)
  range: number; // attack range in world px
  speed: number; // movement px / sec
  cd: number; // seconds between attacks
  splash: number; // splash radius (0 = single target)
  canCross: boolean; // may cross the rift into enemy territory
  proj: ProjectileKind;
  radius: number; // body radius
  color: string; // accent color
  // perks
  regen?: number; // hp per second
  lifesteal?: number; // fraction of damage healed
  slows?: boolean; // applies slow on hit
}

export const WARRIORS: WarriorDef[] = [
  { id: "footman", name: "Footman", emoji: "⚔️", role: "Melee", desc: "Reliable frontline soldier.", hp: 250, dmg: 22, range: 36, speed: 78, cd: 0.9, splash: 0, canCross: true, proj: "none", radius: 15, color: "#94a3b8" },
  { id: "knight", name: "Knight", emoji: "🛡️", role: "Tank", desc: "Heavy armor, holds the line.", hp: 440, dmg: 24, range: 38, speed: 56, cd: 1.0, splash: 0, canCross: true, proj: "none", radius: 17, color: "#60a5fa" },
  { id: "spearman", name: "Spearman", emoji: "🔱", role: "Melee", desc: "Long reach, strikes first.", hp: 210, dmg: 28, range: 64, speed: 72, cd: 1.1, splash: 0, canCross: true, proj: "none", radius: 15, color: "#34d399" },
  { id: "berserker", name: "Berserker", emoji: "🪓", role: "Melee", desc: "Fast, furious, fragile rage.", hp: 280, dmg: 36, range: 36, speed: 102, cd: 0.8, splash: 0, canCross: true, proj: "none", radius: 15, color: "#f87171" },
  { id: "assassin", name: "Assassin", emoji: "🗡️", role: "Melee", desc: "Blinding speed, lethal blows.", hp: 140, dmg: 52, range: 32, speed: 138, cd: 0.7, splash: 0, canCross: true, proj: "none", radius: 13, color: "#c084fc" },
  { id: "valkyrie", name: "Valkyrie", emoji: "⚡", role: "Melee", desc: "Swift wings, storm blade.", hp: 250, dmg: 30, range: 40, speed: 116, cd: 0.85, splash: 0, canCross: true, proj: "none", radius: 15, color: "#fbbf24" },
  { id: "blademaster", name: "Blademaster", emoji: "🌪️", role: "Melee", desc: "A whirlwind of quick strikes.", hp: 300, dmg: 18, range: 44, speed: 92, cd: 0.35, splash: 0, canCross: true, proj: "none", radius: 15, color: "#22d3ee" },
  { id: "monk", name: "Monk", emoji: "🧘", role: "Melee", desc: "Disciplined fists, inner calm.", hp: 230, dmg: 26, range: 34, speed: 106, cd: 0.75, splash: 0, canCross: true, proj: "none", radius: 14, color: "#fb923c" },
  { id: "paladin", name: "Paladin", emoji: "✨", role: "Tank", desc: "Holy warrior. Regenerates.", hp: 380, dmg: 26, range: 38, speed: 62, cd: 1.0, splash: 0, canCross: true, proj: "none", radius: 16, color: "#fde047", regen: 6 },
  { id: "gladiator", name: "Gladiator", emoji: "⚒️", role: "Melee", desc: "Arena champion, crowd favorite.", hp: 330, dmg: 34, range: 40, speed: 82, cd: 1.05, splash: 0, canCross: true, proj: "none", radius: 16, color: "#e879f9" },
  { id: "archer", name: "Archer", emoji: "🏹", role: "Ranged", desc: "Steady volleys from afar.", hp: 130, dmg: 18, range: 270, speed: 62, cd: 1.0, splash: 0, canCross: false, proj: "arrow", radius: 13, color: "#4ade80" },
  { id: "crossbow", name: "Arbalest", emoji: "🎯", role: "Ranged", desc: "Slow, piercing, devastating.", hp: 140, dmg: 36, range: 320, speed: 55, cd: 1.7, splash: 0, canCross: false, proj: "bolt", radius: 13, color: "#a3e635" },
  { id: "hunter", name: "Hunter", emoji: "🐺", role: "Ranged", desc: "Quick shots, wild instinct.", hp: 160, dmg: 22, range: 230, speed: 76, cd: 0.85, splash: 0, canCross: false, proj: "arrow", radius: 13, color: "#38bdf8" },
  { id: "mage", name: "Mage", emoji: "🔮", role: "Caster", desc: "Arcane blasts, splash damage.", hp: 105, dmg: 26, range: 250, speed: 50, cd: 1.6, splash: 44, canCross: false, proj: "magic", radius: 13, color: "#818cf8" },
  { id: "pyromancer", name: "Pyromancer", emoji: "🔥", role: "Caster", desc: "Fireballs that scorch groups.", hp: 115, dmg: 32, range: 220, speed: 50, cd: 1.9, splash: 58, canCross: false, proj: "fire", radius: 13, color: "#fb7185" },
  { id: "frost", name: "Frost Witch", emoji: "❄️", role: "Caster", desc: "Chills and slows enemies.", hp: 120, dmg: 18, range: 240, speed: 50, cd: 1.35, splash: 38, canCross: false, proj: "frost", radius: 13, color: "#7dd3fc", slows: true },
  { id: "necro", name: "Necromancer", emoji: "💀", role: "Caster", desc: "Drains life with cursed bolts.", hp: 135, dmg: 24, range: 235, speed: 50, cd: 1.25, splash: 0, canCross: false, proj: "skull", radius: 13, color: "#a78bfa", lifesteal: 0.8 },
  { id: "giant", name: "Giant", emoji: "🗿", role: "Siege", desc: "Hurls boulders across the rift.", hp: 780, dmg: 55, range: 290, speed: 36, cd: 2.6, splash: 62, canCross: false, proj: "rock", radius: 24, color: "#d6d3d1" },
  { id: "catapult", name: "Catapult", emoji: "💣", role: "Siege", desc: "Massive blast radius, slow reload.", hp: 270, dmg: 72, range: 390, speed: 26, cd: 3.4, splash: 88, canCross: false, proj: "rock", radius: 18, color: "#f59e0b" },
  { id: "healer", name: "Healer", emoji: "💚", role: "Support", desc: "Mends the wounded from safety.", hp: 160, dmg: 24, range: 210, speed: 58, cd: 1.2, splash: 0, canCross: false, proj: "none", radius: 13, color: "#86efac" },
];

export const byId = (id: string) => WARRIORS.find((w) => w.id === id)!;

// ── World constants ──────────────────────────────────────────────────
export const WORLD_W = 960;
export const WORLD_H = 540;
export const RIFT_L = 435;
export const RIFT_R = 525;
export const FIELD_TOP = 70;
export const FIELD_BOT = WORLD_H - 26;

export const TEAM_PLAYER = 0;
export const TEAM_ENEMY = 1;

export function rand(a: number, b: number) {
  return a + Math.random() * (b - a);
}
export function pickRandom<T>(arr: T[], n: number): T[] {
  const pool = [...arr];
  const out: T[] = [];
  while (out.length < n && pool.length) {
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}
