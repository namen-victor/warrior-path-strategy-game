import { Peer, DataConnection } from "peerjs";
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
  winnerTeam: number | null; // 0 for host (Left), 1 for guest (Right)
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

const PEER_PREFIX = "riftwarband-";

export class P2PNetwork {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  public isHost: boolean = false;
  public roomCode: string = "";
  public peerId: string = "";
  public isConnected: boolean = false;
  public latency: number = 0;
  private callbacks: P2PCallbacks = {};

  constructor(callbacks: P2PCallbacks) {
    this.callbacks = callbacks;
  }

  public hostGame(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.isHost = true;
      // 6-digit random code for zero ID collision
      const randomCode = Math.floor(100000 + Math.random() * 900000).toString();
      this.roomCode = randomCode;
      const fullId = `${PEER_PREFIX}${randomCode}`;

      let settled = false;
      const timeoutId = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error("Failed to connect to signaling server. Please check your network."));
        }
      }, 10000);

      this.peer = new Peer(fullId, {
        debug: 1,
        config: {
          iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
            { urls: "stun:stun2.l.google.com:19302" },
            { urls: "stun:stun3.l.google.com:19302" },
            { urls: "stun:stun4.l.google.com:19302" },
            { urls: "stun:global.stun.twilio.com:3478" },
          ],
        },
      });

      this.peer.on("open", (id) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutId);
          this.peerId = id;
          resolve(this.roomCode);
        }
      });

      this.peer.on("connection", (connection) => {
        this.conn = connection;
        this.setupConnection();
      });

      this.peer.on("error", (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutId);
          reject(err);
        }
        if (this.callbacks.onError) this.callbacks.onError(err);
      });
    });
  }

  public joinGame(code: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.isHost = false;
      this.roomCode = code.trim().toUpperCase().replace(/^RIFT-/i, "").replace(/^RIFTWARBAND-/i, "");
      const fullTargetId = `${PEER_PREFIX}${this.roomCode}`;

      let settled = false;
      const timeoutId = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(
            new Error(
              `Connection timed out for room "${this.roomCode}". Ensure your friend has created the match and is waiting on the lobby screen.`
            )
          );
        }
      }, 12000);

      this.peer = new Peer({
        debug: 1,
        config: {
          iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
            { urls: "stun:stun2.l.google.com:19302" },
            { urls: "stun:stun3.l.google.com:19302" },
            { urls: "stun:stun4.l.google.com:19302" },
            { urls: "stun:global.stun.twilio.com:3478" },
          ],
        },
      });

      this.peer.on("open", () => {
        const connection = this.peer!.connect(fullTargetId, {
          reliable: true,
        });
        this.conn = connection;
        this.setupConnection();

        if (connection.open) {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            resolve();
          }
        } else {
          connection.on("open", () => {
            if (!settled) {
              settled = true;
              clearTimeout(timeoutId);
              resolve();
            }
          });
        }

        connection.on("error", (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            reject(err);
          }
        });
      });

      this.peer.on("error", (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutId);
          if (err.type === "peer-unavailable") {
            reject(
              new Error(
                `Room "${this.roomCode}" was not found. Please confirm the room code with your friend and ensure they are waiting in the lobby.`
              )
            );
          } else {
            reject(err);
          }
        }
        if (this.callbacks.onError) this.callbacks.onError(err);
      });
    });
  }

  private setupConnection() {
    if (!this.conn) return;

    const handleOpen = () => {
      this.isConnected = true;
      if (this.callbacks.onConnect) this.callbacks.onConnect();
    };

    if (this.conn.open) {
      handleOpen();
    } else {
      this.conn.on("open", handleOpen);
    }

    this.conn.on("data", (data) => {
      const msg = data as NetMessage;
      if (msg.type === "PING") {
        this.send({ type: "PONG", time: msg.time });
        return;
      }
      if (msg.type === "PONG") {
        this.latency = Math.round((performance.now() - msg.time) / 2);
        return;
      }
      if (this.callbacks.onMessage) {
        this.callbacks.onMessage(msg);
      }
    });

    this.conn.on("close", () => {
      this.isConnected = false;
      if (this.callbacks.onDisconnect) this.callbacks.onDisconnect();
    });

    this.conn.on("error", (err) => {
      if (this.callbacks.onError) this.callbacks.onError(err as Error);
    });
  }

  public send(msg: NetMessage) {
    if (this.conn && this.conn.open) {
      this.conn.send(msg);
    }
  }

  public setCallbacks(callbacks: P2PCallbacks) {
    this.callbacks = callbacks;
  }

  public disconnect() {
    if (this.conn) {
      this.conn.close();
      this.conn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    this.isConnected = false;
  }
}
