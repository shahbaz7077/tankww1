"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import { io } from "socket.io-client";

const WIDTH = 800;
const HEIGHT = 500;
const TANK_SIZE = 28;
const ROTATE_SPEED = 0.06;
const MOVE_SPEED = 2.6;
const REVERSE_SPEED = 1.6;
const BULLET_SPEED = 7;
const MAX_HITS = 4;
const SHOOT_COOLDOWN = 400;
const STATE_SYNC_MS = 50;
const MAX_PLAYERS = 4;

const COLORS = ["#3b82f6", "#ef4444", "#22c55e", "#eab308"];

const SPAWNS = [
  { x: 70, y: 70, angle: Math.PI / 4 },
  { x: WIDTH - 70, y: 70, angle: (3 * Math.PI) / 4 },
  { x: 70, y: HEIGHT - 70, angle: -Math.PI / 4 },
  { x: WIDTH - 70, y: HEIGHT - 70, angle: (-3 * Math.PI) / 4 },
];

const OBSTACLE_LAYOUT = [
  { id: "o1", x: 190, y: 140, w: 40, h: 40, maxHealth: 3 },
  { id: "o2", x: 570, y: 140, w: 40, h: 40, maxHealth: 3 },
  { id: "o3", x: 380, y: 230, w: 60, h: 40, maxHealth: 4 },
  { id: "o4", x: 190, y: 340, w: 40, h: 40, maxHealth: 3 },
  { id: "o5", x: 570, y: 340, w: 40, h: 40, maxHealth: 3 },
];

function makePlayer(index) {
  const s = SPAWNS[index];
  return {
    index,
    x: s.x,
    y: s.y,
    angle: s.angle,
    hits: 0,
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

export default function TankGame() {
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
      me.hits = Math.min(MAX_HITS, me.hits + damage);
      if (me.hits >= MAX_HITS && !eliminatedSelfRef.current) {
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
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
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

    const HS = TANK_SIZE / 2;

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

    function blockedAt(cx, cy) {
      if (cx - HS < 0 || cx + HS > WIDTH || cy - HS < 0 || cy + HS > HEIGHT) return true;
      for (const o of aliveObstacles()) {
        if (rectsOverlap(cx - HS, cy - HS, TANK_SIZE, TANK_SIZE, o.x, o.y, o.w, o.h)) return true;
      }
      return false;
    }

    function loop(ts) {
      const myIndex = myIndexRef.current;
      const me = playersRef.current[myIndex];

      if (winnerIndex === undefined && me && !me.eliminated) {
        const keys = keysRef.current;

        if (keys["KeyA"]) me.angle -= ROTATE_SPEED;
        if (keys["KeyD"]) me.angle += ROTATE_SPEED;

        let dx = 0, dy = 0;
        if (keys["KeyW"]) {
          dx = Math.cos(me.angle) * MOVE_SPEED;
          dy = Math.sin(me.angle) * MOVE_SPEED;
        } else if (keys["KeyS"]) {
          dx = -Math.cos(me.angle) * REVERSE_SPEED;
          dy = -Math.sin(me.angle) * REVERSE_SPEED;
        }

        if (dx !== 0 && !blockedAt(me.x + dx, me.y)) me.x += dx;
        if (dy !== 0 && !blockedAt(me.x, me.y + dy)) me.y += dy;

        const now = performance.now();
        if (keys["KeyF"] && now - me.lastShot > SHOOT_COOLDOWN) {
          me.lastShot = now;
          const bullet = {
            x: me.x + Math.cos(me.angle) * HS,
            y: me.y + Math.sin(me.angle) * HS,
            vx: Math.cos(me.angle) * BULLET_SPEED,
            vy: Math.sin(me.angle) * BULLET_SPEED,
            owner: myIndex,
            color: me.color,
          };
          bulletsRef.current.push(bullet);
          socket.emit("bullet-spawn", bullet);
        }

        if (ts - lastSyncRef.current > STATE_SYNC_MS) {
          lastSyncRef.current = ts;
          socket.emit("player-state", { x: me.x, y: me.y, angle: me.angle, hits: me.hits });
        }
      }

      bulletsRef.current.forEach((b) => { b.x += b.vx; b.y += b.vy; });
      bulletsRef.current = bulletsRef.current.filter(
        (b) => b.x > -20 && b.x < WIDTH + 20 && b.y > -20 && b.y < HEIGHT + 20
      );

      bulletsRef.current = bulletsRef.current.filter((b) => {
        const prevX = b.x - b.vx, prevY = b.y - b.vy;
        for (const o of aliveObstacles()) {
          if (segmentHitsRect(prevX, prevY, b.x, b.y, o.x, o.y, o.w, o.h)) {
            if (b.owner === myIndex) {
              o.health = Math.max(0, o.health - 1);
              socket.emit("obstacle-hit", { id: o.id, health: o.health });
            }
            return false;
          }
        }
        return true;
      });

      bulletsRef.current = bulletsRef.current.filter((b) => {
        const prevX = b.x - b.vx, prevY = b.y - b.vy;
        for (const idx in playersRef.current) {
          const target = playersRef.current[idx];
          if (Number(idx) === b.owner || target.eliminated) continue;
          if (segmentHitsRect(prevX, prevY, b.x, b.y, target.x - HS, target.y - HS, TANK_SIZE, TANK_SIZE)) {
            if (b.owner === myIndex) {
              socket.emit("hit", { targetIndex: Number(idx), damage: 1 });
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
      ctx.fillStyle = "#1c2b1f";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);

      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < WIDTH; gx += 40) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, HEIGHT); ctx.stroke();
      }
      for (let gy = 0; gy < HEIGHT; gy += 40) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(WIDTH, gy); ctx.stroke();
      }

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
      all.forEach((p) => {
        if (p.eliminated) return;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        ctx.fillRect(-HS, -HS, TANK_SIZE, TANK_SIZE);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, -3, HS + 10, 6);
        ctx.restore();

        for (let i = 0; i < MAX_HITS; i++) {
          ctx.fillStyle = i < p.hits ? "#475569" : p.color;
          ctx.fillRect(p.x - HS + i * 10, p.y - HS - 12, 7, 5);
        }
      });

      bulletsRef.current.forEach((b) => {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.font = "12px sans-serif";
      all.sort((a, b) => a.index - b.index).forEach((p, i) => {
        const label = p.index === myIndex ? "You" : `P${p.index + 1}`;
        const remaining = p.eliminated ? 0 : MAX_HITS - p.hits;
        ctx.fillStyle = p.color;
        ctx.fillText(`${label}: ${remaining}/${MAX_HITS}`, 10, 16 + i * 16);
      });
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
        <h1 style={styles.title}>Top-Down Tank Battle (up to {MAX_PLAYERS})</h1>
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

      {/* Left control panel — cross-shaped pad: forward/reverse/steer, sits
          beside the canvas instead of floating on top of the arena */}
      <div style={styles.sidePanelLeft}>
        <TouchButton label="▲" keyCode="KeyW" keysRef={keysRef} style={styles.padBtn} />
        <div style={styles.hRow}>
          <TouchButton label="◀" keyCode="KeyA" keysRef={keysRef} style={styles.padBtn} />
          <TouchButton label="▶" keyCode="KeyD" keysRef={keysRef} style={styles.padBtn} />
        </div>
        <TouchButton label="▼" keyCode="KeyS" keysRef={keysRef} style={styles.padBtn} />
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

      {/* Right control panel — FIRE, also outside the canvas */}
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
  // Height-driven — width follows the aspect ratio, leaving side panels
  // their own space instead of the canvas covering the whole viewport.
  gameArea: {
    position: "relative",
    height: "92dvh",
    aspectRatio: `${WIDTH} / ${HEIGHT}`,
    flexShrink: 0,
  },
  canvas: { width: "100%", height: "100%", display: "block", border: "1px solid #475569", borderRadius: "8px", background: "#1c2b1f" },
  button: { padding: "10px 18px", background: "#2563eb", color: "#fff", border: "none", borderRadius: "6px", fontWeight: 600, fontSize: "14px", cursor: "pointer" },
  joinRow: { display: "flex", gap: "8px" },
  input: { padding: "10px 12px", borderRadius: "6px", border: "1px solid #475569", background: "#1e293b", color: "#f1f5f9", fontSize: "14px", width: "160px", textTransform: "uppercase" },
  error: { color: "#f87171", fontSize: "14px" },
  codeBox: { fontSize: "36px", fontWeight: 700, letterSpacing: "6px", padding: "12px 24px", background: "#1e293b", borderRadius: "8px", border: "1px solid #475569" },
  playerChip: { padding: "6px 12px", borderRadius: "6px", fontWeight: 700, color: "#0f172a", fontSize: "13px" },
  winnerOverlay: { position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", background: "rgba(15,23,42,0.9)" },
  winnerText: { fontSize: "24px", fontWeight: 700, color: "#facc15" },
  // Side panels — plain flex columns beside the canvas, not overlapping it
  sidePanelLeft: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    flexShrink: 0,
  },
  sidePanelRight: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  hRow: { display: "flex", gap: "30px" },
  padBtn: {
    width: "clamp(38px, 8vw, 50px)",
    height: "clamp(38px, 8vw, 50px)",
    borderRadius: "10px",
    border: "1px solid rgba(148,163,184,0.5)",
    background: "rgba(30,41,59,0.6)",
    color: "#f1f5f9",
    fontSize: "clamp(14px, 3vw, 16px)",
    fontWeight: 700,
    userSelect: "none",
    touchAction: "none",
    cursor: "pointer",
  },
  fireBtn: {
    width: "clamp(64px, 12vw, 84px)",
    height: "clamp(64px, 12vw, 84px)",
    borderRadius: "50%",
    background: "rgba(127,29,29,0.65)",
    border: "1px solid rgba(153,27,27,0.7)",
    color: "#f1f5f9",
    fontSize: "clamp(11px, 2.4vw, 13px)",
    fontWeight: 700,
    userSelect: "none",
    touchAction: "none",
    cursor: "pointer",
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