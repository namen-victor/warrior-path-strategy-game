import { joinRoom } from "trystero";
import type { Room } from "trystero";
import { WarriorDef } from "../game/data";

export interface SerializedUnit {
  uid: number;
  defId: string;
  team: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  dmg: number;
  facing: number;
  dead: boolean;
  flash: number;
  swing: number;
}

export interface SerializedSim {
  units: SerializedUnit[];
  projectiles: {
    kind: string;
    team: number;
    x: number;
    y: number;
    color: string;
  }[];
  floats: {
    x: number;
    y: number;
    text: string;
    color: string;
    big: boolean;
  }[];
  phase: "deploy" | "battle" | "gameover";
  winnerTeam: number | null;
  shakePower: number;
}

export type NetMessage =
  | { type: "LOBBY_UPDATE"; hostRoster: WarriorDef[]; guestRoster: WarriorDef[]; hostReady: boolean; guestReady: boolean }
  | { type: "MATCH_START"; hostRoster: WarriorDef[]; guestRoster: WarriorDef[] }
  | { type: "DEPLOY_UPDATE"; uid: number; x: number; y: number }
  | { type: "READY_FIGHT"; team: number }
  | { type: "ORDER"; uid: number; x: number; y: number }
  | { type: "SIM_SYNC"; sim: SerializedSim }
  | { type: "REMATCH" }
  | { type: "PING"; time: number }
  | { type: "PONG"; time: number };

export interface P2PCallbacks {
  onConnect?: () => void;
  onDisconnect?: () => void;
  onMessage?: (msg: NetMessage) => void;
  onError?: (err: Error) => void;
}

const APP_ID = "rift-warband-pvp-v2";

export class P2PNetwork {
  private room: Room | null = null;
  private sendAction: ((data: NetMessage) => void) | null = null;
  public isHost: boolean = false;
  public roomCode: string = "";
  public isConnected: boolean = false;
  public latency: number = 0;
  private callbacks: P2PCallbacks = {};

  constructor(callbacks: P2PCallbacks) {
    this.callbacks = callbacks;
  }

  public hostGame(): Promise<string> {
    return new Promise((resolve) => {
      this.isHost = true;
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      this.roomCode = code;
      this.initRoom(code);
      resolve(code);
    });
  }

  public joinGame(code: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.isHost = false;
      const cleanCode = code.trim().toUpperCase().replace(/^RIFT-/i, "").replace(/^RIFTWARBAND-/i, "");
      this.roomCode = cleanCode;

      this.initRoom(cleanCode);

      // Resolve when peer joins or after establishing presence
      let connected = false;
      const prevOnConnect = this.callbacks.onConnect;
      this.callbacks.onConnect = () => {
        connected = true;
        if (prevOnConnect) prevOnConnect();
        resolve();
      };

      // Timeout fallback if no peer in 15 seconds
      setTimeout(() => {
        if (!connected && !this.isConnected) {
          reject(
            new Error(
              `Could not find room "${cleanCode}". Make sure your friend has created this match and is currently on the lobby screen.`
            )
          );
        } else if (!connected) {
          resolve();
        }
      }, 15000);
    });
  }

  private initRoom(code: string) {
    if (this.room) {
      this.room.leave();
    }

    const room = joinRoom(
      {
        appId: APP_ID,
      },
      code
    );

    this.room = room;

    const netAction = room.makeAction<NetMessage>("net");
    this.sendAction = (data: NetMessage) => netAction.send(data);

    room.onPeerJoin = (peerId) => {
      this.isConnected = true;
      if (this.callbacks.onConnect) {
        this.callbacks.onConnect();
      }
      // Send greeting ping
      this.send({ type: "PING", time: performance.now() });
    };

    room.onPeerLeave = () => {
      this.isConnected = false;
      if (this.callbacks.onDisconnect) {
        this.callbacks.onDisconnect();
      }
    };

    netAction.onMessage = (data, peerId) => {
      if (data.type === "PING") {
        this.send({ type: "PONG", time: data.time });
        return;
      }
      if (data.type === "PONG") {
        this.latency = Math.max(1, Math.round((performance.now() - data.time) / 2));
        return;
      }
      if (this.callbacks.onMessage) {
        this.callbacks.onMessage(data);
      }
    };
  }

  public send(msg: NetMessage) {
    if (this.sendAction) {
      this.sendAction(msg);
    }
  }

  public setCallbacks(callbacks: P2PCallbacks) {
    this.callbacks = callbacks;
  }

  public disconnect() {
    if (this.room) {
      this.room.leave();
      this.room = null;
    }
    this.sendAction = null;
    this.isConnected = false;
  }
}
