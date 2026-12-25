import { constraintsFor, openCamera } from './camera.js';
import { DATA_BITS, PIN_BITS, ROUND_SECONDS, decode } from './decoder.js';
import { createGpu } from './gpu.js';
import { createJoiner, createTracker, findLeds } from './leds.js';

// Inside a shadow root "!important" beats every rule of the page, even its own "!important" ones.
// Sizes are in px, because rem depends on the page.
const TEMPLATE = `<style>
:host { all: initial !important; display: inline-block !important; direction: ltr !important; unicode-bidi: isolate !important; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.open, dialog { --back: #000; --front: #fff; --soft: #ccc; --edge: #000; }
:host([theme="light"]) :is(.open, dialog) { --back: #fff; --front: #000; --soft: #444; }
button { font: 600 17px/1.2 system-ui, sans-serif; min-height: 48px; padding: 12px 22px; border: 2px solid var(--front); border-radius: 12px; background: var(--front); color: var(--back); cursor: pointer; }
button:focus-visible { outline: 3px solid var(--front); outline-offset: 3px; }
.open { border-color: var(--edge); background: var(--back); color: var(--front); }
.open:focus-visible { outline-color: var(--edge); }
:host([no-button]) .open { display: none; }
.close { background: var(--back); color: var(--front); }
dialog { position: fixed; inset: 0; width: min(720px, 100% - 24px); height: fit-content; max-width: none; max-height: calc(100% - 24px); margin: auto; padding: 24px; border: 0; border-radius: 20px; overflow: auto; container-type: inline-size; background: var(--back); color: var(--front); font: 18px/1.4 system-ui, sans-serif; text-align: center; box-shadow: 0 16px 60px #000; }
dialog[open] { display: flex; flex-direction: column; align-items: center; gap: 20px; }
dialog::backdrop { background: rgb(0 0 0 / 0.55); }
:host([layout="fullscreen"]) dialog { width: 100%; height: 100%; max-height: none; border-radius: 0; justify-content: safe center; }
:host([layout="bottom"]) dialog { width: 100%; max-height: 100%; margin-bottom: 0; border-radius: 20px 20px 0 0; }
:host(:is([layout$="-left"], [layout$="-right"])) dialog { width: min(380px, 100% - 24px); margin: 12px; padding: 16px; gap: 14px; }
:host(:is([layout$="-left"], [layout$="-right"])) dialog::backdrop { background: rgb(0 0 0 / 0.2); }
:host([layout^="top-"]) dialog { margin-bottom: auto; }
:host([layout^="bottom-"]) dialog { margin-top: auto; }
:host([layout$="-left"]) dialog { margin-right: auto; }
:host([layout$="-right"]) dialog { margin-left: auto; }
.finder { --ratio: 1.7778; position: relative; flex: none; width: min(100%, (100vh - 305px) * var(--ratio)); aspect-ratio: var(--ratio); border-radius: 12px; overflow: hidden; background: #222; }
video, canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.text p { margin: 0; min-height: 26px; }
.step { font-weight: 700; font-size: 21px; }
.detail { color: var(--soft); font-size: 16px; font-variant-numeric: tabular-nums; }
.dots { display: grid; grid-template-columns: repeat(14, 12px); gap: 8px; }
.dots i { height: 12px; border: 2px solid var(--front); border-radius: 50%; }
.dots i.on { background: var(--front); }
.pin { font: 700 clamp(48px, 17cqw, 112px)/1.1 ui-monospace, monospace; user-select: all; }
.buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; }
/* Phone held upright: a square part of the picture fits better */
@media (orientation: portrait) and (max-width: 600px) {
  .finder { width: min(100%, 100vh - 305px); aspect-ratio: 1; }
}
/* Phone on its side: camera on the left, everything else on the right */
@media (max-height: 480px) and (min-width: 560px) {
  :host(:is([layout$="-left"], [layout$="-right"])) dialog { width: min(720px, 100% - 24px); }
  dialog[open]:not(:has(.finder[hidden])) { display: grid; grid-template-columns: 1fr 1fr; align-content: center; justify-items: center; gap: 12px 20px; }
  .finder { grid-row: 1 / 4; align-self: center; width: min(100%, (100vh - 72px) * var(--ratio)); }
}
</style>
<button class="open" type="button">Scan PIN</button>
<dialog aria-label="Scan PIN">
  <div class="finder"><video muted playsinline></video><canvas></canvas></div>
  <div class="dots" aria-hidden="true">${'<i></i>'.repeat(DATA_BITS)}</div>
  <div class="text"><p class="step" role="status"></p><p class="detail"></p></div>
  <div class="pin" hidden></div>
  <div class="buttons">
    <button class="action" type="button" hidden></button>
    <button class="copy" type="button" hidden>Copy</button>
    <button class="again" type="button" hidden>Scan again</button>
    <button class="close" type="button">Close</button>
  </div>
</dialog>`;

/** A bit darker, so that LEDs keep their color; not every camera can do it. */
async function darken(track) {
  const caps = track.getCapabilities?.() ?? {};
  const name = ['exposureCompensation', 'brightness'].find((key) => caps[key]?.min < caps[key]?.max);
  if (!name) return;
  const { min, max } = caps[name];
  await track.applyConstraints({ ...constraintsFor(track.getSettings().deviceId), advanced: [{ [name]: min + (max - min) * 0.1 }] }).catch(console.warn);
}

// There are no elements on a server, but frameworks load the file there, too
const Base = globalThis.HTMLElement ?? class {};

/**
 * Button that opens a scanner for PINs blinked by an LED.
 * It only scans; what happens with the PIN is up to the page.
 * Event "pin": a PIN was read, it is in detail.pin. The scanner stays open and shows it, unless the page calls close().
 * Attribute "scan-label": text of the button that opens the scanner, "Scan PIN" without it.
 * Attribute "action-label": text of an extra button below the PIN, for example "Connect".
 * Event "action": that button was clicked, the PIN is in detail.pin. Counts as a click for the browser, so the page may open its Bluetooth dialog.
 * Attribute "layout": "fullscreen", "bottom", "top-left", "top-right", "bottom-left" or "bottom-right"; centered without it.
 * Attribute "theme": "light"; dark without it.
 * Methods open() and close(): the page can use its own button to scan, and close the scanner at any time.
 * Attribute "no-button": leaves out the "Scan PIN" button, for pages that call open() themselves.
 * Subclasses can replace openStream() to use another picture than the camera's.
 * With the attribute "debug" it also fires "debug" for every picture: what the detection sees, but no picture.
 */
export class BlinkPin extends Base {
  static observedAttributes = ['scan-label'];
  #parts = {};
  #analyze = null;
  #run = 0; // changes with every start and stop, so that older callbacks notice that they are outdated
  #scanning = false;
  #onVisibility = () => {
    // Phones can only open one camera at a time, so a hidden page must not keep it from others
    if (document.hidden) this.#stop();
    else if (this.#scanning) this.#start();
  };

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'closed' });
    root.innerHTML = TEMPLATE;
    for (const name of ['open', 'step', 'detail', 'finder', 'dots', 'pin', 'action', 'copy', 'again', 'close']) this.#parts[name] = root.querySelector(`.${name}`);
    for (const name of ['dialog', 'video', 'canvas']) this.#parts[name] = root.querySelector(name);
    const { open, close, again, copy, action, dialog } = this.#parts;
    open.addEventListener('click', () => this.open());
    again.addEventListener('click', () => this.#scan());
    close.addEventListener('click', () => this.close());
    action.addEventListener('click', () => this.#fire('action'));
    copy.addEventListener('click', () => this.#copy());
    dialog.addEventListener('close', () => {
      this.#scanning = false;
      this.#stop();
    });
  }

  attributeChangedCallback(name, before, label) {
    const { open, dialog } = this.#parts;
    open.textContent = label || 'Scan PIN';
    dialog.setAttribute('aria-label', open.textContent);
  }

  connectedCallback() {
    document.addEventListener('visibilitychange', this.#onVisibility);
  }

  disconnectedCallback() {
    document.removeEventListener('visibilitychange', this.#onVisibility);
    this.#scanning = false;
    this.#stop();
    this.close();
  }

  /** Returns a promise for the MediaStream to scan. Its tracks are stopped when it is no longer needed. */
  openStream() {
    return openCamera();
  }

  open() {
    if (this.#parts.dialog.open) return;
    this.#parts.dialog.showModal();
    this.#scan();
  }

  close() {
    this.#parts.dialog.close();
  }

  #fire(name) {
    this.dispatchEvent(new CustomEvent(name, { detail: { pin: this.#parts.pin.textContent } }));
  }

  /** Shows either the camera or the result. */
  #show(step, detail, { pin = '', again = false } = {}) {
    const { finder, dots, action } = this.#parts, label = this.getAttribute('action-label');
    this.#say(step, detail);
    finder.hidden = dots.hidden = Boolean(pin) || again;
    this.#parts.pin.hidden = this.#parts.copy.hidden = !pin;
    this.#parts.pin.textContent = pin;
    action.hidden = !pin || !label;
    action.textContent = label;
    this.#parts.copy.textContent = 'Copy';
    this.#parts.again.hidden = !pin && !again;
  }

  #scan() {
    this.#scanning = true;
    this.#start();
  }

  #stop() {
    this.#run++;
    const { video } = this.#parts;
    for (const track of video.srcObject?.getTracks() ?? []) track.stop();
    video.srcObject = null;
  }

  async #start() {
    this.#stop();
    const run = this.#run, { video } = this.#parts;
    this.#showProgress(0);
    this.#show('Starting camera…', 'Your browser may ask for permission.');
    try {
      this.#analyze ??= createGpu(() => {
        // Phones may take the GPU away; only this component starts again, not the page
        this.#analyze = null;
        // A hidden page starts again when it is visible
        if (this.#scanning && !document.hidden) this.#start();
      });
      const stream = await this.openStream();
      if (run !== this.#run) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      video.srcObject = stream;
      await video.play();
      this.#parts.finder.style.setProperty('--ratio', video.videoWidth / video.videoHeight);
      darken(stream.getVideoTracks()[0]);
      this.#watch(run, this.#analyze, createTracker());
    } catch (error) {
      if (run !== this.#run) return;
      this.#stop();
      this.#scanning = false;
      console.warn(error);
      const denied = error.name === 'NotAllowedError';
      this.#show(denied ? 'Camera not allowed' : 'Camera does not work', denied ? 'Allow the camera in your browser, then scan again.' : error.message, { again: true });
    }
  }

  /** Looks at every camera picture until the PIN is there. */
  #watch(run, analyze, track) {
    const { video } = this.#parts;
    const join = createJoiner();
    let leds = [];
    const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(look) : requestAnimationFrame((now) => look(now)));
    const look = (now, picture) => {
      if (run !== this.#run) return;
      next();
      if (!video.videoWidth) return;
      const time = picture?.captureTime ?? now;
      const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.round(video.videoWidth * scale), height = Math.round(video.videoHeight * scale);
      analyze(video, width, height, false, leds, (result) => {
        if (run !== this.#run) return;
        const view = this.#view(width, height);
        // What is cut off on the screen does not count, or a light nobody sees could be read
        const visible = findLeds(result).filter(({ x, y }) => Math.abs(x - width / 2) <= view.width / 2 && Math.abs(y - height / 2) <= view.height / 2);
        leds = track(visible, time, result.motion);
        // The LED that got furthest; the largest of several, because reflections are smaller
        const order = ['other', 'waiting', 'failed', 'receiving', 'done'];
        let best = { state: 'none' }, target;
        for (const led of [...leds, ...join(leds, time)]) {
          const code = decode(led.samples), lead = order.indexOf(code.state) - order.indexOf(best.state);
          if (lead > 0 || (lead === 0 && ((code.received ?? 0) - (best.received ?? 0) || led.pixels - (target?.pixels ?? 0)) > 0)) [best, target] = [code, led];
        }
        if (this.hasAttribute('debug')) {
          const seen = leds.map((led) => ({ x: Math.round(led.x), y: Math.round(led.y), hue: Math.round(led.hue), pixels: led.pixels, on: led.samples.at(-1).on, count: led.samples.length, state: decode(led.samples).state }));
          this.dispatchEvent(new CustomEvent('debug', { detail: { run, time, now, best: best.state, leds: seen, camera: video.srcObject.getVideoTracks()[0].getSettings() } }));
        }
        if (best.pin) return this.#finish(best.pin);
        const sure = !['none', 'other'].includes(best.state);
        this.#mark(sure ? [target] : leds.filter((led) => time - led.time < 1500), sure ? best.received ?? 0 : null, view, width, height);
        this.#showProgress(best.received ?? 0);
        this.#say(...this.#describe(best));
      });
    };
    next();
  }

  /** What is going on, as a headline and a detail. */
  #describe({ state, received }) {
    if (state === 'none') return ['Looking for an LED…', 'Point the camera at the blinking LED.'];
    if (state === 'other') return ['Is this the LED?', `There is a light. It can take up to ${ROUND_SECONDS} seconds for the start sequence to occur.`];
    if (state === 'waiting') return ['Waiting for start sequence…', `LED found. This can take up to ${ROUND_SECONDS} seconds, just hold still.`];
    if (state === 'failed') return ['Checksum does not match', 'Something was misread. Trying again with the next round.'];
    if (received < PIN_BITS) return ['Receiving PIN…', `Start sequence found. Bit ${received} of ${PIN_BITS}`];
    return ['Receiving checksum…', `PIN complete, now checking it. Bit ${received - PIN_BITS} of ${DATA_BITS - PIN_BITS}`];
  }

  /** Changes only what is new, so that screen readers do not repeat the headline. */
  #say(step, detail) {
    for (const [node, text] of [[this.#parts.step, step], [this.#parts.detail, detail]]) if (node.textContent !== text) node.textContent = text;
  }

  #finish(pin) {
    this.#scanning = false;
    this.#stop();
    this.#show('PIN received', 'The checksum matches.', { pin });
    (this.#parts.action.hidden ? this.#parts.copy : this.#parts.action).focus();
    this.#fire('pin');
  }

  #showProgress(received) {
    [...this.#parts.dots.children].forEach((dot, i) => dot.classList.toggle('on', i < received));
  }

  /** The part of the picture that is on the screen, and how many of its pixels one px on the screen is. */
  #view(width, height) {
    const { clientWidth, clientHeight } = this.#parts.finder;
    const unit = Math.min(width / clientWidth, height / clientHeight);
    return { unit, width: clientWidth * unit, height: clientHeight * unit };
  }

  /**
   * Ring around the LED that is being read, with one segment per bit that fills up when the bit is there.
   * received: null if it is not sure yet, then dashed rings with question marks around all lights that may be it.
   */
  #mark(leds, received, view, width, height) {
    const { canvas } = this.#parts, context = canvas.getContext('2d'), { unit } = view;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    context.clearRect(0, 0, width, height);
    context.font = `700 ${24 * unit}px system-ui, sans-serif`;
    context.textBaseline = 'middle';
    context.setLineDash(received === null ? [7 * unit, 6 * unit] : []);
    const arc = (x, y, radius, from, to, color, line) => {
      context.strokeStyle = color;
      context.lineWidth = line * unit;
      context.beginPath();
      context.arc(x, y, radius, from, to);
      context.stroke();
    };
    for (const { x, y, pixels } of leds) {
      if (received !== null) {
        const radius = 34 * unit + Math.sqrt(pixels), step = Math.PI * 2 / DATA_BITS;
        arc(x, y, radius, 0, Math.PI * 2, 'rgb(0 0 0 / 0.75)', 12);
        // Clockwise from the top
        for (let i = 0; i < DATA_BITS; i++) {
          const from = i * step - Math.PI / 2;
          arc(x, y, radius, from + step * 0.14, from + step * 0.86, i < received ? '#fff' : 'rgb(255 255 255 / 0.35)', i < received ? 8 : 3);
        }
        continue;
      }
      const radius = 18 * unit + Math.sqrt(pixels), left = x + radius + 30 * unit > (width + view.width) / 2;
      const at = x + (left ? -1 : 1) * (radius + 6 * unit);
      context.textAlign = left ? 'right' : 'left';
      arc(x, y, radius, 0, Math.PI * 2, '#000', 6);
      context.strokeText('?', at, y);
      arc(x, y, radius, 0, Math.PI * 2, '#fff', 3);
      context.fillStyle = '#fff';
      context.fillText('?', at, y);
    }
  }

  async #copy() {
    const { copy, pin } = this.#parts;
    try {
      await navigator.clipboard.writeText(pin.textContent);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Copying does not work here';
    }
  }
}

globalThis.customElements?.define('blink-pin', BlinkPin);
