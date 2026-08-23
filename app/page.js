"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import { io } from "socket.io-client";

// Landscape arena — wide, meant to be played with the phone turned sideways.
const WIDTH = 800;
const HEIGHT = 450;
const GROUND_Y = HEIGHT - 40;
const GRAVITY = 0.6;
const JUMP_FORCE = -12;
const MOVE_SPEED = 4;
const BULLET_SPEED = 9;
const PLAYER_W = 30;
const PLAYER_H = 50;
const MAX_HEALTH = 100;
const BULLET_DAMAGE = 10;
const SHOOT_COOLDOWN = 250;
const STATE_SYNC_MS = 50;
const MAX_PLAYERS = 4;

const COLORS = ["#3b82f6", "#ef4444", "#22c55e", "#eab308"];
const SPAWN_X = [60, 280, 500, 700];

const OBSTACLE_LAYOUT = [
  { id: "o1", x: 180, y: GROUND_Y - 60, w: 24, h: 60, maxHealth: 60 },
  { id: "o2", x: 380, y: GROUND_Y - 90, w: 24, h: 90, maxHealth: 80 },
  { id: "o3", x: 580, y: GROUND_Y - 60, w: 24, h: 60, maxHealth: 60 },
];

function makePlayer(index) {
  return {
    index,
    x: SPAWN_X[index],
    y: GROUND_Y - PLAYER_H,
    vx: 0,
    vy: 0,
    onGround: true,
    facing: index % 2 === 0 ? 1 : -1,
    health: MAX_HEALTH,
    color: COLORS[index],
    lastShot: 0,
    eliminated: false,
  };
}

function makeObstacles() {
  const map = {};
  OBSTACLE_LAYOUT.forEach((o) => { map[o.id] = { ...o, health: o.maxHealth }; });
  return map;
}

function TouchButton({ label, keyCode, keysRef, style }) {
  const press = (e) => { e.preventDefault(); keysRef.current[keyCode] = true; };
  const release = (e) => { e.preventDefault(); keysRef.current[keyCode] = false; };
  return (
    <button
      onPointerDown={press}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
      style={{ ...styles.touchBtn, ...style }}
    >
      {label}
    </button>
  );
}

// Shown only when the phone is upright, since this game is meant for landscape
function RotateNotice() {
  return (
    <div style={styles.rotateOverlay}>
      <div style={styles.rotateIcon}>⤵</div>
      <div style={styles.rotateText}>Turn your phone sideways to play</div>
    </div>
  );
}

export default function Home() {
  const canvasRef = useRef(null);
  const keysRef = useRef({});
  const bulletsRef = useRef([]);
  const playersRef = useRef({});
  const obstaclesRef = useRef(makeObstacles());
  const rafRef = useRef(null);
  const socketRef = useRef(null);
  const myIndexRef = useRef(null);
  const lastSyncRef = useRef(0);
  const eliminatedSelfRef = useRef(false);

  const [phase, setPhase] = useState("menu");
  const [roomCode, setRoomCode] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [isHost, setIsHost] = useState(false);
  const [lobbyPlayers, setLobbyPlayers] = useState([]);
  const [winnerIndex, setWinnerIndex] = useState(undefined);
  const [isPortrait, setIsPortrait] = useState(false);
  const [, forceRender] = useState(0);
  const bump = () => forceRender((n) => n + 1);

  const setupPlayers = useCallback((indices) => {
    const map = {};
    indices.forEach((i) => { map[i] = makePlayer(i); });
    playersRef.current = map;
    bulletsRef.current = [];
    obstaclesRef.current = makeObstacles();
    eliminatedSelfRef.current = false;
    setWinnerIndex(undefined);
    bump();
  }, []);

  useEffect(() => {
    const check = () => setIsPortrait(window.innerHeight > window.innerWidth);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    const socket = io(process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000");
    socketRef.current = socket;

    socket.on("room-created", ({ code, index, isHost }) => {
      myIndexRef.current = index;
      setRoomCode(code);
      setIsHost(isHost);
      setPhase("lobby");
    });

    socket.on("room-joined", ({ code, index, isHost }) => {
      myIndexRef.current = index;
      setRoomCode(code);
      setIsHost(isHost);
      setPhase("lobby");
    });

    socket.on("join-error", (msg) => setErrorMsg(msg));
    socket.on("lobby-update", ({ players }) => setLobbyPlayers(players));

    socket.on("game-start", ({ playerIndices }) => {
      setupPlayers(playerIndices);
      setPhase("playing");
    });

    socket.on("opponent-state", ({ index, state }) => {
      const p = playersRef.current[index];
      if (p) Object.assign(p, state);
    });

    socket.on("opponent-bullet", (bullet) => {
      bulletsRef.current.push(bullet);
    });

    socket.on("hit", ({ targetIndex, damage }) => {
      if (targetIndex !== myIndexRef.current) return;
      const me = playersRef.current[myIndexRef.current];
      if (!me || eliminatedSelfRef.current) return;
      me.health = Math.max(0, me.health - damage);
      if (me.health <= 0 && !eliminatedSelfRef.current) {
        eliminatedSelfRef.current = true;
        me.eliminated = true;
        socketRef.current.emit("player-eliminated", { index: myIndexRef.current });
      }
    });

    socket.on("obstacle-hit", ({ id, health }) => {
      const o = obstaclesRef.current[id];
      if (o) o.health = health;
    });

    socket.on("full-sync", ({ obstacles }) => {
      Object.entries(obstacles).forEach(([id, health]) => {
        const o = obstaclesRef.current[id];
        if (o) o.health = health;
      });
    });

    socket.on("player-eliminated", ({ index }) => {
      const p = playersRef.current[index];
      if (p) p.eliminated = true;
      bump();
    });

    socket.on("game-over", ({ winnerIndex }) => setWinnerIndex(winnerIndex));
    socket.on("reset-game", ({ playerIndices }) => setupPlayers(playerIndices));

    socket.on("opponent-left", ({ index }) => {
      const p = playersRef.current[index];
      if (p) { p.eliminated = true; p.disconnected = true; }
      bump();
    });

    return () => socket.disconnect();
  }, [setupPlayers]);

  useEffect(() => {
    const down = (e) => {
      keysRef.current[e.code] = true;
      if (["Space", "ArrowUp"].includes(e.code)) e.preventDefault();
    };
    const up = (e) => { keysRef.current[e.code] = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  useEffect(() => {
    if (phase !== "playing") return;
    const socket = socketRef.current;
    if (!socket || myIndexRef.current !== 0) return;

    const interval = setInterval(() => {
      socket.emit("full-sync", {
        obstacles: Object.fromEntries(
          Object.entries(obstaclesRef.current).map(([id, o]) => [id, o.health])
        ),
      });
    }, 2000);

    return () => clearInterval(interval);
  }, [phase]);

  useEffect(() => {
    if (phase !== "playing") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const socket = socketRef.current;
    if (!socket) return;

    function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
      return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
    }

    function segmentHitsRect(x0, y0, x1, y1, rx, ry, rw, rh) {
      const steps = 4;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = x0 + (x1 - x0) * t;
        const py = y0 + (y1 - y0) * t;
        if (px >= rx - 4 && px <= rx + rw + 4 && py >= ry - 4 && py <= ry + rh + 4) return true;
      }
      return false;
    }

    function aliveObstacles() {
      return Object.values(obstaclesRef.current).filter((o) => o.health > 0);
    }

    function resolveObstacles(player, prevX, prevY) {
      const obstacles = aliveObstacles();

      for (const o of obstacles) {
        const vOverlap = player.y < o.y + o.h && player.y + PLAYER_H > o.y;
        if (!vOverlap) continue;
        const overlapsNow = rectsOverlap(player.x, player.y, PLAYER_W, PLAYER_H, o.x, o.y, o.w, o.h);
        if (overlapsNow) {
          if (player.x + PLAYER_W / 2 < o.x + o.w / 2) {
            player.x = o.x - PLAYER_W;
          } else {
            player.x = o.x + o.w;
          }
        }
      }

      for (const o of obstacles) {
        const hOverlap = player.x < o.x + o.w && player.x + PLAYER_W > o.x;
        if (!hOverlap) continue;
        const overlapsNow = rectsOverlap(player.x, player.y, PLAYER_W, PLAYER_H, o.x, o.y, o.w, o.h);
        if (overlapsNow) {
          if (player.vy >= 0 && prevY + PLAYER_H <= o.y + 1) {
            player.y = o.y - PLAYER_H;
            player.vy = 0;
            player.onGround = true;
          } else if (player.vy < 0 && prevY >= o.y + o.h - 1) {
            player.y = o.y + o.h;
            player.vy = 0;
          }
        }
      }
    }

    function loop(ts) {
      const myIndex = myIndexRef.current;
      const me = playersRef.current[myIndex];

      if (winnerIndex === undefined && me && !me.eliminated) {
        const keys = keysRef.current;
        const prevX = me.x;
        const prevY = me.y;

        me.vx = 0;
        if (keys["KeyA"]) { me.vx = -MOVE_SPEED; me.facing = -1; }
        if (keys["KeyD"]) { me.vx = MOVE_SPEED; me.facing = 1; }
        me.x = Math.max(0, Math.min(WIDTH - PLAYER_W, me.x + me.vx));

        if (keys["KeyW"] && me.onGround) {
          me.vy = JUMP_FORCE;
          me.onGround = false;
        }
        me.vy += GRAVITY;
        me.y += me.vy;

        me.onGround = false;
        if (me.y >= GROUND_Y - PLAYER_H) {
          me.y = GROUND_Y - PLAYER_H;
          me.vy = 0;
          me.onGround = true;
        }

        resolveObstacles(me, prevX, prevY);

        const now = performance.now();
        if (keys["KeyF"] && now - me.lastShot > SHOOT_COOLDOWN) {
          me.lastShot = now;
          const bullet = {
            x: me.facing === 1 ? me.x + PLAYER_W : me.x,
            y: me.y + PLAYER_H / 2,
            vx: BULLET_SPEED * me.facing,
            owner: myIndex,
            color: me.color,
          };
          bulletsRef.current.push(bullet);
          socket.emit("bullet-spawn", bullet);
        }

        if (ts - lastSyncRef.current > STATE_SYNC_MS) {
          lastSyncRef.current = ts;
          socket.emit("player-state", {
            x: me.x, y: me.y, vx: me.vx, vy: me.vy,
            facing: me.facing, onGround: me.onGround, health: me.health,
          });
        }
      }

      bulletsRef.current.forEach((b) => { b.x += b.vx; });
      bulletsRef.current = bulletsRef.current.filter((b) => b.x > -20 && b.x < WIDTH + 20);

      bulletsRef.current = bulletsRef.current.filter((b) => {
        const prevBX = b.x - b.vx;
        for (const o of aliveObstacles()) {
          if (segmentHitsRect(prevBX, b.y, b.x, b.y, o.x, o.y, o.w, o.h)) {
            if (b.owner === myIndex) {
              o.health = Math.max(0, o.health - BULLET_DAMAGE);
              socket.emit("obstacle-hit", { id: o.id, health: o.health });
            }
            return false;
          }
        }
        return true;
      });

      bulletsRef.current = bulletsRef.current.filter((b) => {
        const prevBX = b.x - b.vx;
        for (const idx in playersRef.current) {
          const target = playersRef.current[idx];
          if (Number(idx) === b.owner || target.eliminated) continue;
          if (segmentHitsRect(prevBX, b.y, b.x, b.y, target.x, target.y, PLAYER_W, PLAYER_H)) {
            if (b.owner === myIndex) {
              socket.emit("hit", { targetIndex: Number(idx), damage: BULLET_DAMAGE });
            }
            return false;
          }
        }
        return true;
      });

      draw(ctx, myIndex);
      rafRef.current = requestAnimationFrame(loop);
    }

    function draw(ctx, myIndex) {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = "#334155"; ctx.fillRect(0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y);

      aliveObstacles().forEach((o) => {
        ctx.fillStyle = "#78350f";
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.strokeStyle = "#451a03";
        ctx.strokeRect(o.x, o.y, o.w, o.h);
        const pct = o.health / o.maxHealth;
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(o.x, o.y - 8, o.w, 4);
        ctx.fillStyle = "#f59e0b";
        ctx.fillRect(o.x, o.y - 8, o.w * pct, 4);
      });

      const all = Object.values(playersRef.current);
      all.forEach((player) => {
        if (player.eliminated) return;
        ctx.fillStyle = player.color;
        ctx.fillRect(player.x, player.y, PLAYER_W, PLAYER_H);
        ctx.fillStyle = "#f8fafc";
        const gunX = player.facing === 1 ? player.x + PLAYER_W : player.x - 8;
        ctx.fillRect(gunX, player.y + PLAYER_H / 2 - 3, 8, 6);
      });

      bulletsRef.current.forEach((bullet) => {
        ctx.fillStyle = bullet.color;
        ctx.beginPath();
        ctx.arc(bullet.x, bullet.y, 4, 0, Math.PI * 2);
        ctx.fill();
      });

      if (all.length > 0) {
        const barW = WIDTH / all.length - 10;
        all.sort((a, b) => a.index - b.index).forEach((player, i) => {
          const x = 10 + i * (barW + 10);
          drawHealthBar(ctx, x, 15, barW, player.eliminated ? 0 : player.health, player.color, player.index === myIndex ? "You" : `P${player.index + 1}`);
        });
      }
    }

    function drawHealthBar(ctx, x, y, w, health, color, label) {
      const h = 16;
      ctx.fillStyle = "#1e293b"; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = color; ctx.fillRect(x, y, (health / MAX_HEALTH) * w, h);
      ctx.strokeStyle = "#f8fafc"; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = "#f8fafc"; ctx.font = "11px sans-serif";
      ctx.fillText(`${label}: ${health}`, x + 2, y - 3);
    }

    rafRef.current = requestAnimationFrame(loop);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [phase, winnerIndex]);

  const createRoom = () => { setErrorMsg(""); socketRef.current.emit("create-room"); };
  const joinRoom = () => {
    setErrorMsg("");
    if (joinInput.trim()) socketRef.current.emit("join-room", joinInput.trim().toUpperCase());
  };
  const startGame = () => socketRef.current.emit("start-game");
  const playAgain = () => socketRef.current.emit("reset-game");

  if (phase === "menu") {
    return (
      <div style={styles.menuPage}>
        <h1 style={styles.title}>Multiplayer Shooter (up to {MAX_PLAYERS})</h1>
        <button style={styles.button} onClick={createRoom}>Create Room</button>
        <div style={styles.joinRow}>
          <input style={styles.input} placeholder="Room code" value={joinInput} onChange={(e) => setJoinInput(e.target.value)} />
          <button style={styles.button} onClick={joinRoom}>Join Room</button>
        </div>
        {errorMsg && <div style={styles.error}>{errorMsg}</div>}
      </div>
    );
  }

  if (phase === "lobby") {
    return (
      <div style={styles.menuPage}>
        <h1 style={styles.title}>Lobby</h1>
        <div style={styles.codeBox}>{roomCode}</div>
        <div style={{ color: "#94a3b8" }}>{lobbyPlayers.length} / {MAX_PLAYERS} players joined</div>
        <div style={styles.joinRow}>
          {lobbyPlayers.map((i) => (
            <div key={i} style={{ ...styles.playerChip, background: COLORS[i] }}>P{i + 1}</div>
          ))}
        </div>
        {isHost ? (
          <button style={styles.button} disabled={lobbyPlayers.length < 2} onClick={startGame}>
            {lobbyPlayers.length < 2 ? "Waiting for players…" : "Start Game"}
          </button>
        ) : (
          <div style={{ color: "#94a3b8" }}>Waiting for host to start…</div>
        )}
      </div>
    );
  }

  const winnerLabel =
    winnerIndex === undefined ? null :
    winnerIndex === null ? "Draw" :
    winnerIndex === myIndexRef.current ? "You win!" : `Player ${winnerIndex + 1} wins`;

  return (
    <div style={styles.page}>
      {isPortrait && <RotateNotice />}

      {/* Left control panel — sits beside the canvas, not on top of it */}
      <div style={styles.sidePanelLeft}>
        <TouchButton label="▲" keyCode="KeyW" keysRef={keysRef} style={styles.jumpBtn} />
        <div style={styles.hRow}>
          <TouchButton label="◀" keyCode="KeyA" keysRef={keysRef} />
          <TouchButton label="▶" keyCode="KeyD" keysRef={keysRef} />
        </div>
      </div>

      <div style={styles.gameArea}>
        <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} style={styles.canvas} />

        {winnerLabel && (
          <div style={styles.winnerOverlay}>
            <div style={styles.winnerText}>{winnerLabel}</div>
            {isHost && <button style={styles.button} onClick={playAgain}>Play Again</button>}
          </div>
        )}
      </div>

      {/* Right control panel — FIRE button, also outside the canvas */}
      <div style={styles.sidePanelRight}>
        <TouchButton label="FIRE" keyCode="KeyF" keysRef={keysRef} style={styles.fireBtn} />
      </div>
    </div>
  );
}

const styles = {
  page: {
    position: "relative",
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: "10px",
    width: "100vw",
    height: "100dvh",
    padding: "6px",
    background: "#0f172a",
    color: "#f1f5f9",
    fontFamily: "system-ui, sans-serif",
    touchAction: "none",
    overflow: "hidden",
    boxSizing: "border-box",
  },
  menuPage: { display: "flex", flexDirection: "column", alignItems: "center", gap: "16px", padding: "24px", minHeight: "100dvh", justifyContent: "center", background: "#0f172a", color: "#f1f5f9", fontFamily: "system-ui, sans-serif" },
  title: { fontSize: "20px", fontWeight: 700, margin: 0, textAlign: "center" },
  // Height-driven — width follows the aspect ratio automatically, leaving
  // the side panels their own space instead of the canvas covering everything.
  gameArea: {
    position: "relative",
    height: "92dvh",
    aspectRatio: `${WIDTH} / ${HEIGHT}`,
    flexShrink: 0,
  },
  canvas: { width: "100%", height: "100%", display: "block", border: "1px solid #475569", borderRadius: "8px", background: "#0f172a" },
  button: { padding: "10px 18px", background: "#2563eb", color: "#fff", border: "none", borderRadius: "6px", fontWeight: 600, fontSize: "14px", cursor: "pointer" },
  joinRow: { display: "flex", gap: "8px" },
  input: { padding: "10px 12px", borderRadius: "6px", border: "1px solid #475569", background: "#1e293b", color: "#f1f5f9", fontSize: "14px", width: "160px", textTransform: "uppercase" },
  error: { color: "#f87171", fontSize: "14px" },
  codeBox: { fontSize: "36px", fontWeight: 700, letterSpacing: "6px", padding: "12px 24px", background: "#1e293b", borderRadius: "8px", border: "1px solid #475569" },
  playerChip: { padding: "6px 12px", borderRadius: "6px", fontWeight: 700, color: "#0f172a", fontSize: "13px" },
  winnerOverlay: { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", background: "rgba(15,23,42,0.85)" },
  winnerText: { fontSize: "22px", fontWeight: 700, color: "#facc15" },
  // Side panels — plain flex columns beside the canvas, sized by their
  // own content, never overlapping the game itself.
  sidePanelLeft: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "10px",
    flexShrink: 0,
  },
  sidePanelRight: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  hRow: { display: "flex", gap: "8px" },
  touchBtn: {
    width: "clamp(40px, 8vw, 54px)",
    height: "clamp(40px, 8vw, 54px)",
    borderRadius: "10px",
    border: "1px solid rgba(148,163,184,0.5)",
    background: "rgba(30,41,59,0.6)",
    color: "#f1f5f9",
    fontSize: "clamp(14px, 3vw, 18px)",
    fontWeight: 700,
    userSelect: "none",
    touchAction: "none",
    cursor: "pointer",
  },
  jumpBtn: { background: "rgba(37,99,235,0.5)" },
  fireBtn: {
    width: "clamp(64px, 12vw, 84px)",
    height: "clamp(64px, 12vw, 84px)",
    borderRadius: "50%",
    background: "rgba(127,29,29,0.65)",
    borderColor: "rgba(153,27,27,0.7)",
    fontSize: "clamp(11px, 2.4vw, 13px)",
  },
  rotateOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 50,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "12px",
    background: "#0f172a",
  },
  rotateIcon: { fontSize: "40px" },
  rotateText: { fontSize: "16px", color: "#f1f5f9", fontWeight: 600 },
};