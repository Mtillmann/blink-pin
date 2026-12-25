// A drawn 3D board that blinks a random PIN, in place of the camera. Only for the demo.
// Everything except the LED is gray, because the scanner looks for colored light.
import { BIT_MS, encode } from './blink-pin/decoder.js';

const WIDTH = 800, HEIGHT = 600;
const LED = { x: 13, y: 5, z: 13 };

// Boxes on the board: center x and z, width, depth, bottom, height, brightness
const PARTS = [
  { x: 0, z: 0, w: 120, d: 56, y: 0, h: 3, gray: 46 }, // board
  { x: 0, z: -25, w: 104, d: 4, y: 3, h: 3, gray: 28 }, // pin headers
  { x: 0, z: 25, w: 104, d: 4, y: 3, h: 3, gray: 28 },
  { x: -33, z: 0, w: 46, d: 34, y: 3, h: 1.5, gray: 34 }, // radio module with its metal lid
  { x: -27, z: 0, w: 32, d: 30, y: 4.5, h: 4, gray: 205 },
  { x: 13, z: -8, w: 11, d: 11, y: 3, h: 2, gray: 24 }, // chips
  { x: 30, z: 6, w: 8, d: 6, y: 3, h: 2, gray: 24 },
  { x: 30, z: -14, w: 7, d: 7, y: 3, h: 3, gray: 150 }, // buttons
  { x: 30, z: 17, w: 7, d: 7, y: 3, h: 3, gray: 150 },
  { x: LED.x, z: LED.z, w: 6, d: 6, y: 3, h: 2, gray: 225 },
  { x: 55, z: 0, w: 17, d: 18, y: 3, h: 7, gray: 190 }, // USB socket
];
const FACES = [ // normal and corners, in halves of the size
  [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
  [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
  [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
  [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
  [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
];

/** Turns by the angle around the upright axis, then tilts towards the viewer. The new z is the distance towards the viewer. */
function rotate([x, y, z], turn, tilt) {
  const x1 = x * Math.cos(turn) + z * Math.sin(turn), z1 = z * Math.cos(turn) - x * Math.sin(turn);
  return [x1, y * Math.cos(tilt) - z1 * Math.sin(tilt), y * Math.sin(tilt) + z1 * Math.cos(tilt)];
}

function drawBoard(context, project, turn, tilt) {
  const [board, ...parts] = PARTS;
  const depth = ({ x, z }) => rotate([x, 0, z], turn, tilt)[2];
  // Far parts first, the module before its lid
  for (const { x, y, z, w, h, d, gray } of [board, ...parts.sort((a, b) => a.y - b.y || depth(a) - depth(b))]) {
    for (const [normal, corners] of FACES) {
      const points = corners.map(([a, b, c]) => project([x + a * w / 2, y + h / 2 + b * h / 2, z + c * d / 2]));
      const [p, q, r] = points;
      if ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) >= 0) continue; // faces away
      const [nx, ny, nz] = rotate(normal, turn, tilt), light = 0.45 + 0.55 * Math.max(0, nx * -0.35 + ny * 0.75 + nz * 0.55);
      const shade = Math.round(gray * light);
      context.fillStyle = context.strokeStyle = `rgb(${shade} ${shade} ${shade})`;
      context.lineWidth = 1;
      context.beginPath();
      for (const point of points) context.lineTo(...point);
      context.closePath();
      context.fill();
      context.stroke();
    }
  }
  // Antenna and pins
  const line = (points, width, color) => {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    for (const point of points) context.lineTo(...project(point));
    context.stroke();
  };
  line([-13, -9, -9, -5, -5, -1, -1, 3, 3, 7, 7, 11].map((z, i) => [i % 4 === 1 || i % 4 === 2 ? -46 : -53, 4.6, z]), 2, '#8a8a8a');
  for (let i = 0; i < 20; i++) for (const z of [-25, 25]) line([[-49.4 + i * 5.2, 6, z], [-49.4 + i * 5.2, 9, z]], 3, '#b5b5b5');
  // Writing on the lid
  const origin = project([-27, 8.6, 0]), right = project([-26, 8.6, 0]), down = project([-27, 8.6, 1]);
  context.save();
  context.transform(right[0] - origin[0], right[1] - origin[1], down[0] - origin[0], down[1] - origin[1], ...origin);
  context.fillStyle = '#555';
  context.font = '600 5.5px system-ui, sans-serif';
  context.fillText('ESP32', 0, 0);
  context.restore();
}

function drawLight(context, [x, y]) {
  const glow = context.createRadialGradient(x, y, 4, x, y, 46);
  glow.addColorStop(0, 'rgb(60 240 20 / 0.7)');
  glow.addColorStop(1, 'rgb(60 240 20 / 0)');
  context.fillStyle = glow;
  context.fillRect(x - 46, y - 46, 92, 92);
  context.fillStyle = '#3cf014';
  context.beginPath();
  context.arc(x, y, 12, 0, Math.PI * 2);
  context.fill();
}

/** Small sign with the PIN that floats above the LED. */
function drawSign(context, [x, y], text, seconds) {
  const top = y - 215 + Math.sin(seconds * 1.6) * 5;
  context.strokeStyle = 'rgb(255 255 255 / 0.45)';
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(x, top + 44);
  context.lineTo(x, y - 20);
  context.stroke();
  context.fillStyle = '#f5f5f5';
  context.beginPath();
  context.roundRect(x - 74, top, 148, 44, 22);
  context.fill();
  context.fillStyle = '#111';
  context.font = '600 25px system-ui, sans-serif';
  context.fillText(text, x, top + 23);
}

/** Returns a film of the board as a MediaStream, like a camera does. */
export function simulateDevice() {
  const pin = Math.floor(Math.random() * 1e6), bits = encode(pin), text = String(pin).padStart(6, '0');
  const begin = performance.now(), start = begin + 2000, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT }), context = canvas.getContext('2d');
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  const draw = () => {
    const now = performance.now(), seconds = still ? 0 : (now - begin) / 1000;
    const turn = -0.35 + Math.sin(seconds * 0.5) * 0.4, tilt = 0.85 + Math.sin(seconds * 0.37) * 0.08;
    const project = (point) => {
      const [x, y, z] = rotate(point, turn, tilt), scale = 2300 / (460 - z);
      return [WIDTH / 2 + x * scale, HEIGHT * 0.62 - y * scale];
    };
    const background = context.createRadialGradient(WIDTH / 2, HEIGHT * 0.55, 40, WIDTH / 2, HEIGHT * 0.55, 480);
    background.addColorStop(0, '#3a3a3a');
    background.addColorStop(1, '#161616');
    context.fillStyle = background;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    drawBoard(context, project, turn, tilt);
    const led = project([LED.x, LED.y, LED.z]), bit = Math.floor((now - start) / BIT_MS);
    // A short flash first, so that the scanner already knows the LED when the first round starts
    if (bit < 0 ? bit === -7 || bit === -6 : bits[bit % bits.length]) drawLight(context, led);
    drawSign(context, led, text, seconds);
  };
  draw();
  const stream = canvas.captureStream(30), [track] = stream.getTracks();
  const timer = setInterval(() => (track.readyState === 'ended' ? clearInterval(timer) : draw()), 1000 / 30);
  return stream;
}
