// Render one server interval behind the newest pose. Keep entity identities for Three.js.
export function createInterpolator() {
  let tracks = [],
    received = 0,
    duration = 1000 / 30,
    lastTime;
  const previous = new Map();
  return {
    receive(groups, serverTime, now) {
      duration = Math.max(16, Math.min(100, serverTime - (lastTime ?? serverTime - 1000 / 30)));
      received = now;
      lastTime = serverTime;
      tracks = [];
      const live = new Set();
      for (const group of groups)
        for (const unit of group) {
          const key = unit;
          const to = { x: unit.x, y: unit.y, angle: unit.angle ?? 0, teleport: unit.teleportSequence };
          const from = previous.get(key);
          if (from && from.teleport === to.teleport && Math.hypot(to.x - from.x, to.y - from.y) < 90) {
            const delta = to.angle - from.angle;
            tracks.push({ unit, from, to, turn: Math.atan2(Math.sin(delta), Math.cos(delta)) });
          }
          live.add(key);
          previous.set(key, to);
        }
      for (const key of previous.keys()) if (!live.has(key)) previous.delete(key);
    },
    draw(now) {
      const t = Math.max(0, Math.min(1, (now - received) / duration));
      for (const { unit, from, to, turn } of tracks) {
        unit.x = from.x + (to.x - from.x) * t;
        unit.y = from.y + (to.y - from.y) * t;
        unit.angle = from.angle + turn * t;
      }
    },
  };
}
