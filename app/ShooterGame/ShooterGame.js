// "use client";

// import { useRef, useEffect, useState, useCallback } from "react";

// const WIDTH = 800;
// const HEIGHT = 450;
// const GROUND_Y = HEIGHT - 40;
// const GRAVITY = 0.6;
// const JUMP_FORCE = -12;
// const MOVE_SPEED = 4;
// const BULLET_SPEED = 9;
// const PLAYER_W = 30;
// const PLAYER_H = 50;
// const MAX_HEALTH = 100;
// const BULLET_DAMAGE = 10;
// const SHOOT_COOLDOWN = 250; // ms

// function makePlayer(x, color, facing) {
//   return {
//     x,
//     y: GROUND_Y - PLAYER_H,
//     vx: 0,
//     vy: 0,
//     onGround: true,
//     facing, // 1 = right, -1 = left
//     health: MAX_HEALTH,
//     color,
//     lastShot: 0,
//   };
// }

// export default function ShooterGame() {
//   const canvasRef = useRef(null);
//   const keysRef = useRef({});
//   const bulletsRef = useRef([]);
//   const p1Ref = useRef(makePlayer(100, "#3b82f6", 1));
//   const p2Ref = useRef(makePlayer(WIDTH - 130, "#ef4444", -1));
//   const rafRef = useRef(null);

//   const [winner, setWinner] = useState(null);
//   const [, forceRender] = useState(0);

//   const resetGame = useCallback(() => {
//     p1Ref.current = makePlayer(100, "#3b82f6", 1);
//     p2Ref.current = makePlayer(WIDTH - 130, "#ef4444", -1);
//     bulletsRef.current = [];
//     setWinner(null);
//     forceRender((n) => n + 1);
//   }, []);

//   useEffect(() => {
//     const handleKeyDown = (e) => {
//       keysRef.current[e.code] = true;
//       if (
//         ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
//           e.code
//         )
//       ) {
//         e.preventDefault();
//       }
//     };
//     const handleKeyUp = (e) => {
//       keysRef.current[e.code] = false;
//     };
//     window.addEventListener("keydown", handleKeyDown);
//     window.addEventListener("keyup", handleKeyUp);
//     return () => {
//       window.removeEventListener("keydown", handleKeyDown);
//       window.removeEventListener("keyup", handleKeyUp);
//     };
//   }, []);

//   useEffect(() => {
//     const canvas = canvasRef.current;
//     const ctx = canvas.getContext("2d");

//     function updatePlayer(player, controls, keys) {
//       player.vx = 0;
//       if (keys[controls.left]) {
//         player.vx = -MOVE_SPEED;
//         player.facing = -1;
//       }
//       if (keys[controls.right]) {
//         player.vx = MOVE_SPEED;
//         player.facing = 1;
//       }
//       player.x += player.vx;
//       player.x = Math.max(0, Math.min(WIDTH - PLAYER_W, player.x));

//       if (keys[controls.jump] && player.onGround) {
//         player.vy = JUMP_FORCE;
//         player.onGround = false;
//       }

//       player.vy += GRAVITY;
//       player.y += player.vy;
//       if (player.y >= GROUND_Y - PLAYER_H) {
//         player.y = GROUND_Y - PLAYER_H;
//         player.vy = 0;
//         player.onGround = true;
//       }

//       const now = performance.now();
//       if (keys[controls.shoot] && now - player.lastShot > SHOOT_COOLDOWN) {
//         player.lastShot = now;
//         bulletsRef.current.push({
//           x: player.facing === 1 ? player.x + PLAYER_W : player.x,
//           y: player.y + PLAYER_H / 2,
//           vx: BULLET_SPEED * player.facing,
//           owner: controls.id,
//           color: player.color,
//         });
//       }
//     }

//     function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
//       return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
//     }

//     function loop() {
//       if (!winner) {
//         const keys = keysRef.current;
//         const p1 = p1Ref.current;
//         const p2 = p2Ref.current;

//         updatePlayer(
//           p1,
//           { left: "KeyA", right: "KeyD", jump: "KeyW", shoot: "KeyF", id: "p1" },
//           keys
//         );
//         updatePlayer(
//           p2,
//           {
//             left: "ArrowLeft",
//             right: "ArrowRight",
//             jump: "ArrowUp",
//             shoot: "Slash",
//             id: "p2",
//           },
//           keys
//         );

//         bulletsRef.current.forEach((b) => {
//           b.x += b.vx;
//         });
//         bulletsRef.current = bulletsRef.current.filter(
//           (b) => b.x > -20 && b.x < WIDTH + 20
//         );

//         bulletsRef.current = bulletsRef.current.filter((b) => {
//           const target = b.owner === "p1" ? p2 : p1;
//           const hit = rectsOverlap(
//             b.x - 4,
//             b.y - 4,
//             8,
//             8,
//             target.x,
//             target.y,
//             PLAYER_W,
//             PLAYER_H
//           );
//           if (hit) {
//             target.health = Math.max(0, target.health - BULLET_DAMAGE);
//           }
//           return !hit;
//         });

//         if (p1.health <= 0) setWinner("Player 2");
//         else if (p2.health <= 0) setWinner("Player 1");
//       }

//       draw(ctx);
//       rafRef.current = requestAnimationFrame(loop);
//     }

//     function draw(ctx) {
//       const p1 = p1Ref.current;
//       const p2 = p2Ref.current;

//       ctx.clearRect(0, 0, WIDTH, HEIGHT);

//       ctx.fillStyle = "#0f172a";
//       ctx.fillRect(0, 0, WIDTH, HEIGHT);

//       ctx.fillStyle = "#334155";
//       ctx.fillRect(0, GROUND_Y, WIDTH, HEIGHT - GROUND_Y);

//       [p1, p2].forEach((p) => {
//         ctx.fillStyle = p.color;
//         ctx.fillRect(p.x, p.y, PLAYER_W, PLAYER_H);
//         ctx.fillStyle = "#f8fafc";
//         const gunX = p.facing === 1 ? p.x + PLAYER_W : p.x - 8;
//         ctx.fillRect(gunX, p.y + PLAYER_H / 2 - 3, 8, 6);
//       });

//       bulletsRef.current.forEach((b) => {
//         ctx.fillStyle = b.color;
//         ctx.beginPath();
//         ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
//         ctx.fill();
//       });

//       drawHealthBar(ctx, 20, 20, p1.health, "#3b82f6", "Player 1");
//       drawHealthBar(ctx, WIDTH - 220, 20, p2.health, "#ef4444", "Player 2");
//     }

//     function drawHealthBar(ctx, x, y, health, color, label) {
//       const w = 200;
//       const h = 18;
//       ctx.fillStyle = "#1e293b";
//       ctx.fillRect(x, y, w, h);
//       ctx.fillStyle = color;
//       ctx.fillRect(x, y, (health / MAX_HEALTH) * w, h);
//       ctx.strokeStyle = "#f8fafc";
//       ctx.lineWidth = 1;
//       ctx.strokeRect(x, y, w, h);
//       ctx.fillStyle = "#f8fafc";
//       ctx.font = "13px sans-serif";
//       ctx.fillText(`${label}: ${health}`, x, y - 5);
//     }

//     rafRef.current = requestAnimationFrame(loop);
//     return () => cancelAnimationFrame(rafRef.current);
//   }, [winner]);

//   return (
//     <div style={styles.page}>
//       <h1 style={styles.title}>2-Player Canvas Shooter</h1>

//       <canvas
//         ref={canvasRef}
//         width={WIDTH}
//         height={HEIGHT}
//         style={styles.canvas}
//       />

//       {winner && (
//         <div style={styles.winnerBox}>
//           <div style={styles.winnerText}>{winner} wins!</div>
//           <button onClick={resetGame} style={styles.button}>
//             Play Again
//           </button>
//         </div>
//       )}

//       <div style={styles.controls}>
//         <div>
//           <div style={{ ...styles.controlHeader, color: "#60a5fa" }}>
//             Player 1
//           </div>
//           <div>Move: A / D</div>
//           <div>Jump: W</div>
//           <div>Shoot: F</div>
//         </div>
//         <div>
//           <div style={{ ...styles.controlHeader, color: "#f87171" }}>
//             Player 2
//           </div>
//           <div>Move: Left / Right</div>
//           <div>Jump: Up</div>
//           <div>Shoot: / (slash)</div>
//         </div>
//       </div>
//     </div>
//   );
// }

// const styles = {
//   page: {
//     display: "flex",
//     flexDirection: "column",
//     alignItems: "center",
//     gap: "16px",
//     padding: "24px",
//     minHeight: "100vh",
//     background: "#0f172a",
//     color: "#f1f5f9",
//     fontFamily: "system-ui, sans-serif",
//   },
//   title: {
//     fontSize: "22px",
//     fontWeight: 700,
//     margin: 0,
//   },
//   canvas: {
//     border: "1px solid #475569",
//     borderRadius: "8px",
//   },
//   winnerBox: {
//     display: "flex",
//     flexDirection: "column",
//     alignItems: "center",
//     gap: "8px",
//   },
//   winnerText: {
//     fontSize: "24px",
//     fontWeight: 700,
//     color: "#facc15",
//   },
//   button: {
//     padding: "10px 18px",
//     background: "#2563eb",
//     color: "#fff",
//     border: "none",
//     borderRadius: "6px",
//     fontWeight: 600,
//     fontSize: "14px",
//     cursor: "pointer",
//   },
//   controls: {
//     display: "flex",
//     gap: "32px",
//     fontSize: "14px",
//     color: "#cbd5e1",
//   },
//   controlHeader: {
//     fontWeight: 600,
//     marginBottom: "4px",
//   },
// };
