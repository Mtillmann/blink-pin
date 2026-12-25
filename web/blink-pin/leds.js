export const CELL = 8; // px

// Hues in degrees. Red to green is one group: only on and off matter here, and a yellow-green LED
// would otherwise jump between two groups and count as two lights
export const GROUPS = [
  { from: -30, to: 150 },
  { from: 210, to: 270 },
];

/**
 * Finds red, orange, yellow, green and blue lights in the cells from gpu.js.
 * Cells of one group that are close together count as one light.
 */
export function findLeds({ cells, columns, rows }, minPixels = 4) {
  const leds = [];
  GROUPS.forEach((group, number) => {
    const start = number * columns * rows, open = new Set();
    for (let key = 0; key < columns * rows; key++) if (cells[(start + key) * 4]) open.add(key);
    for (const first of open) {
      const stack = [first];
      let pixels = 0, sumX = 0, sumY = 0, sumHue = 0;
      while (stack.length) {
        const key = stack.pop();
        if (!open.delete(key)) continue;
        const column = key % columns, row = (key - column) / columns;
        const [count, x, y, hue] = cells.subarray((start + key) * 4, (start + key) * 4 + 4);
        pixels += count;
        sumX += count * (column + x / 255) * CELL;
        sumY += count * (row + y / 255) * CELL;
        sumHue += count * (group.from + hue / 255 * (group.to - group.from));
        for (let r = Math.max(0, row - 4); r <= Math.min(rows - 1, row + 4); r++) {
          for (let c = Math.max(0, column - 4); c <= Math.min(columns - 1, column + 4); c++) {
            if (open.has(r * columns + c)) stack.push(r * columns + c);
          }
        }
      }
      const hue = sumHue / pixels;
      if (pixels >= minPixels) leds.push({ group: number, hue, x: sumX / pixels, y: sumY / pixels, pixels });
    }
  });
  // A small spot of another color at the edge of a much larger light belongs to it
  return leds.filter((led) => !leds.some((other) => led.pixels < other.pixels * 0.3 && Math.hypot(led.x - other.x, led.y - other.y) < 30 + Math.sqrt(other.pixels)));
}

export const HISTORY = 20000; // ms, more than two rounds of the blink code

/**
 * How far the picture moved: the shift that brings at least two known LEDs onto LEDs of the same color.
 * Their positions to each other stay the same, so this also works for large jumps.
 */
function findMove(known, leds) {
  let best = null;
  for (const old of known) {
    for (const led of leds) {
      if (led.group !== old.group) continue;
      const x = led.x - old.x, y = led.y - old.y;
      const hits = leds.filter((other) => known.some((one) => one.group === other.group && Math.hypot(other.x - one.x - x, other.y - one.y - y) < 20)).length;
      const length = Math.hypot(x, y);
      if (hits >= 2 && (!best || hits > best.hits || (hits === best.hits && length < best.length))) best = { x, y, hits, length };
    }
  }
  return best;
}

/**
 * Recognizes every LED again while it moves or blinks.
 * motion: how far the picture moved, if known, so that LEDs are found again even if all were off.
 * Also returns LEDs that are off at the moment, because a code can contain long pauses. samples: [{ time, on }] of the last seconds.
 */
export function createTracker({ maxDistance = 80, keepMs = 10000, minFrames = 3 } = {}) {
  let known = [];
  return (leds, time, motion) => {
    if (motion) {
      for (const old of known) {
        old.x += motion.x;
        old.y += motion.y;
      }
    }
    known = known.filter((old) => time - old.time <= (old.frames >= minFrames ? keepMs : 300));
    const move = findMove(known, leds), reach = move ? 40 : maxDistance;
    const pairs = known.flatMap((old) => leds.filter((led) => led.group === old.group)
      .map((led) => ({ old, led, distance: Math.hypot(led.x - old.x - (move?.x ?? 0), led.y - old.y - (move?.y ?? 0)) })))
      .filter((pair) => pair.distance <= reach).sort((a, b) => a.distance - b.distance);
    const matches = new Map();
    for (const { old, led } of pairs) {
      if (!matches.has(led) && ![...matches.values()].includes(old)) matches.set(led, old);
    }
    // LEDs that are off right now move together with the others
    const seen = [...matches], average = (axis) => seen.reduce((sum, [led, old]) => sum + led[axis] - old[axis], 0) / (seen.length || 1);
    const x = average('x'), y = average('y'), found = new Set(matches.values());
    for (const old of known) {
      if (found.has(old)) continue;
      old.x += x;
      old.y += y;
    }
    for (const led of [...leds].sort((a, b) => a.x - b.x)) {
      let old = matches.get(led);
      if (!old) known.push(old = { frames: 0, samples: [] });
      Object.assign(old, led, { time, frames: old.frames + 1 });
    }
    for (const old of known) {
      old.samples.push({ time, on: old.time === time });
      while (time - old.samples[0].time > HISTORY) old.samples.shift();
    }
    return known.filter((old) => old.frames >= minFrames);
  };
}

/** Longer on than any code allows, like a lamp. */
function isSteady({ samples }, time) {
  const recent = samples.filter((sample) => time - sample.time <= 1500);
  return time - recent[0].time > 1400 && recent.filter(({ on }) => on).length > recent.length * 0.9;
}

/**
 * One LED can show up as several spots, for example when it shines out from under a display, and the tracker may confuse them.
 * So this joins all lights of a color group that are not steady: on if any of them is.
 * Returns one entry per group, like the ones from the tracker. leds: the result of the tracker.
 */
export function createJoiner() {
  const joined = GROUPS.map((_, group) => ({ group, samples: [], pixels: 0 }));
  return (leds, time) => {
    for (const all of joined) {
      const lights = leds.filter((led) => led.group === all.group && led.time === time && !isSteady(led, time));
      if (lights.length) {
        const { x, y, hue, pixels } = lights.reduce((a, b) => (b.pixels > a.pixels ? b : a));
        Object.assign(all, { x, y, hue, pixels, time });
      }
      all.samples.push({ time, on: lights.length > 0 });
      while (time - all.samples[0].time > HISTORY) all.samples.shift();
    }
    return joined.filter((all) => all.time !== undefined);
  };
}
