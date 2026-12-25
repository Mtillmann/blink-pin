// node --test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIT_MS, decode, encode } from './decoder.js';

let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** What a camera sees that starts somewhere in the middle of a round. */
function film(pin, { fps, seconds, lost = 0, wrong = 0 }) {
  const bits = encode(pin), offset = random() * bits.length * BIT_MS, samples = [];
  for (let time = 0; time < seconds * 1000; time += 1000 / fps) {
    if (random() < lost) continue;
    const seen = time + (random() - 0.5) * 10;
    const on = Boolean(bits[Math.floor((seen + offset) / BIT_MS + bits.length) % bits.length]);
    samples.push({ time, on: random() < wrong ? !on : on });
  }
  return samples;
}

test('same pattern as the ESP32 sends', () => {
  assert.equal(encode(739214).join(''), '1111110010110010000111010000111000101001000');
});

test('reads PINs within two rounds', () => {
  for (const pin of [0, 7, 739214, 999999]) {
    assert.deepEqual(decode(film(pin, { fps: 30, seconds: 17.5 })), { state: 'done', pin: String(pin).padStart(6, '0') });
  }
});

test('mostly reads a slow camera that loses pictures, and never reads a wrong PIN', () => {
  let read = 0;
  for (let i = 0; i < 300; i++) {
    const pin = Math.floor(random() * 1e6), result = decode(film(pin, { fps: 15, seconds: 17.5, lost: 0.03 }));
    if (!result.pin) continue;
    read++;
    assert.equal(Number(result.pin), pin);
  }
  assert.ok(read >= 285, `only ${read} of 300`);
});

test('counts the received bits of an unfinished round', () => {
  const samples = [{ time: 0, on: false }], bits = encode(739214);
  for (let time = 33; time < 33 + 18.5 * BIT_MS; time += 33) samples.push({ time, on: Boolean(bits[Math.floor((time - 33) / BIT_MS)]) });
  assert.deepEqual(decode(samples), { state: 'receiving', received: 8 });
});

test('finds nothing in a steady, evenly blinking or flickering light', () => {
  const steady = Array.from({ length: 600 }, (_, i) => ({ time: i * 33, on: true }));
  const even = steady.map(({ time }) => ({ time, on: Math.floor(time / 500) % 2 === 0 }));
  assert.deepEqual(decode(steady), { state: 'other' });
  assert.deepEqual(decode(even), { state: 'other' });
  for (let i = 0; i < 100; i++) assert.equal(decode(steady.map(({ time }) => ({ time, on: random() < 0.5 }))).state, 'other');
});

test('notices a wrong checksum', () => {
  const bits = encode(739214), samples = [{ time: 0, on: false }];
  bits[9] = 1 - bits[9];
  for (let time = 33; time < 33 + 44 * BIT_MS; time += 33) samples.push({ time, on: Boolean(bits[Math.floor((time - 33) / BIT_MS) % 43]) });
  assert.deepEqual(decode(samples), { state: 'failed' });
});

test('does not take an LED that is lost after the start for PIN 000000', () => {
  const samples = [{ time: 0, on: false }];
  for (let time = 33; time < 33 + 44 * BIT_MS; time += 33) samples.push({ time, on: time < 33 + 6 * BIT_MS });
  assert.deepEqual(decode(samples), { state: 'failed' });
});

test('recognizes the rhythm before the first start', () => {
  const bits = encode(739214).slice(8), samples = [];
  for (let time = 0; time < bits.length * BIT_MS; time += 33) samples.push({ time, on: Boolean(bits[Math.floor(time / BIT_MS)]) });
  assert.deepEqual(decode(samples), { state: 'waiting' });
});
