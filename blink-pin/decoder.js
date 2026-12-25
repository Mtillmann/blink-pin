// Reads the blink code from the on/off history of one LED. Knows nothing about cameras.
// One round, 43 bits: start (6 on, 2 off), then PIN (20 bits) and CRC-8 (8 bits),
// highest bit first, with one "off" bit after every 4 bits.
export const BIT_MS = 200, PIN_BITS = 20, DATA_BITS = 28;
const START = [1, 1, 1, 1, 1, 1, 0, 0], ROUND_BITS = START.length + DATA_BITS + DATA_BITS / 4;
export const ROUND_SECONDS = Math.ceil(ROUND_BITS * BIT_MS / 1000);

/** CRC-8, polynomial 0x07, start value 255, over the PIN as 3 bytes, highest byte first. With start value 0, darkness would be a valid 000000. */
export function crc8(pin) {
  let crc = 255;
  for (const shift of [16, 8, 0]) {
    crc ^= (pin >> shift) & 255;
    for (let i = 0; i < 8; i++) crc = (crc & 128 ? (crc << 1) ^ 7 : crc << 1) & 255;
  }
  return crc;
}

/** All bits of one round, as the device blinks them. */
export function encode(pin) {
  const data = (pin * 256 + crc8(pin)).toString(2).padStart(DATA_BITS, '0');
  return [...START, ...[...data.replace(/.{4}/g, '$&0')].map(Number)];
}

/** What most pictures in the middle of a bit show, or null if there are none. strict: also null if they do not agree. */
function readBit(samples, start, strict) {
  let on = 0, all = 0;
  for (const sample of samples) {
    if (sample.time < start + BIT_MS * 0.15 || sample.time > start + BIT_MS * 0.85) continue;
    all++;
    if (sample.on) on++;
  }
  if (!all || (strict && Math.min(on, all - on) > all * 0.2)) return null;
  return Number(on * 2 >= all);
}

/** Reads the round that starts at the given time. Returns null if none does. */
function readRound(samples, start, now) {
  const data = [];
  for (let i = 0; i < ROUND_BITS; i++) {
    if (start + (i + 1) * BIT_MS > now) return i < START.length ? null : { received: data.length };
    const place = i - START.length, bit = readBit(samples, start + i * BIT_MS, place < 0);
    if (place < 0 ? bit !== START[i] : place % 5 === 4 && bit === 1) return null;
    if (place >= 0 && place % 5 !== 4) data.push(bit);
  }
  if (data.includes(null)) return { failed: true };
  const value = data.reduce((sum, bit) => sum * 2 + bit, 0), pin = value >> 8;
  if (pin > 999999 || crc8(pin) !== (value & 255)) return { failed: true };
  return { pin: String(pin).padStart(6, '0') };
}

/** Whether the light mostly changes after whole bits, looking at the last changes and ignoring single odd pictures. */
function hasRhythm(samples) {
  const smooth = samples.map(({ time, on }, i) => {
    const before = samples[i - 1]?.on ?? on, after = samples[i + 1]?.on ?? on;
    return { time, on: before === after ? before : on };
  });
  const changes = smooth.filter(({ on }, i) => i && on !== smooth[i - 1].on).slice(-13).map(({ time }) => time);
  const pauses = changes.slice(1).map((time, i) => time - changes[i]);
  const fitting = pauses.filter((ms) => ms > BIT_MS / 2 && Math.abs(ms - Math.round(ms / BIT_MS) * BIT_MS) <= BIT_MS / 4);
  return pauses.length >= 4 && fitting.length >= pauses.length * 0.75;
}

/**
 * samples: [{ time, on }] in ms, oldest first.
 * Returns what the LED is doing:
 * { state: 'done', pin } a round is complete and its checksum is right
 * { state: 'receiving', received } after a start: how many of the 28 data bits are there
 * { state: 'failed' } the last round just ended with a wrong checksum
 * { state: 'waiting' } it blinks in the rhythm of a code, but there is no start yet
 * { state: 'other' } it does not, like a lamp or a reflection of the screen
 */
export function decode(samples) {
  const now = samples.at(-1)?.time;
  let result = { state: hasRhythm(samples) ? 'waiting' : 'other' };
  for (let i = 1; i < samples.length; i++) {
    if (!samples[i].on || samples[i - 1].on) continue;
    // The LED went on somewhere between these two pictures
    const from = samples[i - 1].time, gap = samples[i].time - from;
    const rounds = [0.5, 0.2, 0.8].map((part) => readRound(samples, from + gap * part, now)).filter(Boolean);
    const done = rounds.find(({ pin }) => pin);
    if (done) return { state: 'done', pin: done.pin };
    if (!rounds.length) continue;
    const received = Math.max(...rounds.map((round) => round.received ?? -1));
    if (received >= 0) result = { state: 'receiving', received };
    // Not for long, because the next round has already begun
    else result = { state: now - from < (ROUND_BITS + 12) * BIT_MS ? 'failed' : 'waiting' };
  }
  return result;
}
