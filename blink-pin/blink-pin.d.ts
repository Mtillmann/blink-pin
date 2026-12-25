/** Detail of the events "pin" and "action". */
export interface BlinkPinDetail {
  /** Always six digits, with leading zeros. */
  pin: string;
}

export interface BlinkPinEventMap extends HTMLElementEventMap {
  /** A PIN was read. The scanner stays open until close() is called or the user closes it. */
  pin: CustomEvent<BlinkPinDetail>;
  /** The button from the attribute "action-label" was clicked. Counts as a click, so the page may call navigator.bluetooth.requestDevice(). */
  action: CustomEvent<BlinkPinDetail>;
}

/**
 * <blink-pin>: button that opens a scanner for PINs blinked by an LED.
 *
 * Attributes: scan-label (text of the button, "Scan PIN" without it), action-label (text of an extra button after the scan), no-button (hides the button that opens the scanner),
 * layout (fullscreen, bottom, top-left, top-right, bottom-left, bottom-right; centered without it), theme (light; dark without it).
 */
export class BlinkPin extends HTMLElement {
  /** Opens the scanner and starts the camera. */
  open(): void;
  /** Closes the scanner and stops the camera. */
  close(): void;
  /** Subclasses can replace it to scan another picture than the camera's. */
  openStream(): MediaStream | Promise<MediaStream>;
  addEventListener<K extends keyof BlinkPinEventMap>(type: K, listener: (this: BlinkPin, event: BlinkPinEventMap[K]) => void, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
  removeEventListener<K extends keyof BlinkPinEventMap>(type: K, listener: (this: BlinkPin, event: BlinkPinEventMap[K]) => void, options?: boolean | EventListenerOptions): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void;
}

declare global {
  interface HTMLElementTagNameMap {
    'blink-pin': BlinkPin;
  }
}
