/**
 * Pick-mode state for one HTML panel. It has no VS Code imports so the same
 * code runs in unit tests.
 *
 * The extension host is the requester and the webview is the executor. A
 * request bumps the epoch, stores the wanted state, and posts `set-picking`.
 * The webview answers with a `picking` message that carries the epoch it
 * applied. Until that answer arrives the host posts the request again, and it
 * posts the current state again when the webview says it is `ready`. A message
 * sent before the page script exists, or dropped on a reload, therefore cannot
 * leave the toolbar and the page in different states.
 */
export type SetPickingMessage = { type: 'set-picking'; on: boolean; epoch: number };

export type PickTimers = {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

export const PICK_RETRY_MS = 250;
export const PICK_MAX_RETRIES = 12;

const realTimers: PickTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class PickController {
  private wanted = false;
  private currentEpoch = 0;
  private acknowledged = true;
  private retries = 0;
  private timer: unknown;

  constructor(
    private readonly post: (message: SetPickingMessage) => void,
    private readonly onChange: (on: boolean) => void,
    private readonly timers: PickTimers = realTimers,
  ) {}

  /** The state the toolbar shows. */
  get on(): boolean {
    return this.wanted;
  }

  get epoch(): number {
    return this.currentEpoch;
  }

  /** True once the webview confirmed the latest request. */
  get confirmed(): boolean {
    return this.acknowledged;
  }

  /** Toolbar request. It always posts, even when the state already matches. */
  request(on: boolean): void {
    this.currentEpoch += 1;
    this.wanted = on;
    this.acknowledged = false;
    this.retries = 0;
    this.send();
    this.onChange(this.wanted);
  }

  /** A new document is loading. Pick mode starts off in it. */
  reset(): void {
    this.currentEpoch += 1;
    this.wanted = false;
    this.acknowledged = false;
    this.retries = 0;
    this.send();
    this.onChange(this.wanted);
  }

  /** Message from the webview. Returns true when this controller handled it. */
  handleWebviewMessage(message: unknown): boolean {
    if (!message || typeof message !== 'object') {
      return false;
    }
    const body = message as { type?: unknown; on?: unknown; epoch?: unknown };
    if (body.type === 'ready') {
      this.retries = 0;
      this.send();
      return true;
    }
    if (body.type !== 'picking') {
      return false;
    }
    if (typeof body.epoch !== 'number' || body.epoch !== this.currentEpoch) {
      return true;
    }
    this.acknowledged = true;
    this.cancelTimer();
    const next = body.on === true;
    if (next !== this.wanted) {
      this.wanted = next;
      this.onChange(this.wanted);
    }
    return true;
  }

  dispose(): void {
    this.cancelTimer();
  }

  private send(): void {
    this.cancelTimer();
    this.post({ type: 'set-picking', on: this.wanted, epoch: this.currentEpoch });
    if (this.acknowledged || this.retries >= PICK_MAX_RETRIES) {
      return;
    }
    const epoch = this.currentEpoch;
    this.timer = this.timers.set(() => {
      this.timer = undefined;
      if (this.acknowledged || epoch !== this.currentEpoch) {
        return;
      }
      this.retries += 1;
      this.send();
    }, PICK_RETRY_MS);
  }

  private cancelTimer(): void {
    if (this.timer !== undefined) {
      this.timers.clear(this.timer);
      this.timer = undefined;
    }
  }
}
