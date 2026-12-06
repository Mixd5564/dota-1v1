// A 32-bit stream with an identical sequence in the client, server and simulations.
export function createSeededRandom(seed = 103) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}
