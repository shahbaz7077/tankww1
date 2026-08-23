const { Server } = require("socket.io");

const PORT = process.env.PORT || 4000;
const MAX_PLAYERS = 4;
const io = new Server(PORT, { cors: { origin: "*" } });

// roomCode -> { players: [{id, index}], started: false, alive: Set<index> }
const rooms = {};

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function lobbyPayload(room) {
  return { players: room.players.map((p) => p.index), started: room.started };
}

io.on("connection", (socket) => {
  socket.on("create-room", () => {
    let code = makeRoomCode();
    while (rooms[code]) code = makeRoomCode();
    rooms[code] = { players: [{ id: socket.id, index: 0 }], started: false, alive: new Set() };
    socket.join(code);
    socket.data.room = code;
    socket.data.index = 0;
    socket.emit("room-created", { code, index: 0, isHost: true });
    io.to(code).emit("lobby-update", lobbyPayload(rooms[code]));
  });

  socket.on("join-room", (code) => {
    const room = rooms[code];
    if (!room) return socket.emit("join-error", "Room not found");
    if (room.started) return socket.emit("join-error", "Game already started");
    if (room.players.length >= MAX_PLAYERS) return socket.emit("join-error", "Room is full");

    const index = room.players.length;
    room.players.push({ id: socket.id, index });
    socket.join(code);
    socket.data.room = code;
    socket.data.index = index;
    socket.emit("room-joined", { code, index, isHost: false });
    io.to(code).emit("lobby-update", lobbyPayload(room));
  });

  socket.on("start-game", () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || socket.data.index !== 0) return; // only host starts
    if (room.players.length < 2) return;
    room.started = true;
    room.alive = new Set(room.players.map((p) => p.index));
    io.to(code).emit("game-start", { playerIndices: room.players.map((p) => p.index) });
  });

  socket.on("player-state", (state) => {
    const code = socket.data.room;
    if (code) socket.to(code).emit("opponent-state", { index: socket.data.index, state });
  });

  socket.on("bullet-spawn", (bullet) => {
    const code = socket.data.room;
    if (code) socket.to(code).emit("opponent-bullet", bullet);
  });

  socket.on("hit", ({ targetIndex, damage }) => {
    const code = socket.data.room;
    if (code) socket.to(code).emit("hit", { targetIndex, damage });
  });

  // obstacle-hit carries the resulting health, not a damage delta —
  // relaying it twice is harmless (idempotent) on the receiving client
  socket.on("obstacle-hit", ({ id, health }) => {
    const code = socket.data.room;
    if (code) socket.to(code).emit("obstacle-hit", { id, health });
  });

  // periodic full-state correction — only the host (index 0) is trusted
  // to send this; the server just relays it to everyone else in the room
  socket.on("full-sync", (state) => {
    const code = socket.data.room;
    if (code && socket.data.index === 0) socket.to(code).emit("full-sync", state);
  });

  socket.on("player-eliminated", ({ index }) => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room) return;
    room.alive.delete(index);
    io.to(code).emit("player-eliminated", { index });
    if (room.alive.size === 1) {
      const winnerIndex = [...room.alive][0];
      io.to(code).emit("game-over", { winnerIndex });
    } else if (room.alive.size === 0) {
      io.to(code).emit("game-over", { winnerIndex: null }); // draw
    }
  });

  socket.on("reset-game", () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room || socket.data.index !== 0) return; // only host resets
    room.alive = new Set(room.players.map((p) => p.index));
    io.to(code).emit("reset-game", { playerIndices: room.players.map((p) => p.index) });
  });

  socket.on("disconnect", () => {
    const code = socket.data.room;
    const room = rooms[code];
    if (!room) return;
    const idx = socket.data.index;
    room.players = room.players.filter((p) => p.id !== socket.id);
    socket.to(code).emit("opponent-left", { index: idx });
    if (room.started) {
      room.alive.delete(idx);
      if (room.alive.size === 1) {
        io.to(code).emit("game-over", { winnerIndex: [...room.alive][0] });
      }
    } else {
      io.to(code).emit("lobby-update", lobbyPayload(room));
    }
    if (room.players.length === 0) delete rooms[code];
  });
});

console.log(`Socket server running on port ${PORT}`);