import type { TouchPad } from './touch';
import type { DriveInput } from './vehicle/CarPhysics';

const DRIVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

export interface LookInput {
  left: boolean; // Z
  right: boolean; // X
  front: boolean; // V
  /** Bu karede fare sürükleme hareketi (px) */
  dragX: number;
  dragY: number;
  /** Fare sol tuşu şu an basılı mı */
  dragging: boolean;
  /** Bu karede tekerlek değişimi (+ = uzaklaş, - = yakınlaş) */
  wheel: number;
}

export interface Actions {
  reset: () => void;
  camera: () => void;
  car: (index: number) => void;
  shift: (dir: 1 | -1) => void;
  toggleGearbox: () => void;
  toggleSound: () => void;
  radio: () => void;
  toggleShowcase: () => void;
  /** Esc: önce vitrinden çıkar, değilse duraklatır */
  escape: () => void;
  pause: () => void;
  /** Menü açıksa tuşu o alır ve true döner */
  menuKey: (e: KeyboardEvent) => boolean;
}

export class Input {
  private keys = new Set<string>();
  private smooth = { throttle: 0, brake: 0 };
  private dragging = false;
  private dragPointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private dragX = 0;
  private dragY = 0;
  private wheelDelta = 0;

  constructor(actions: Actions, canvas: HTMLCanvasElement, private touch: TouchPad) {
    const once: Record<string, () => void> = {
      KeyR: actions.reset,
      KeyC: actions.camera,
      KeyE: () => actions.shift(1),
      KeyQ: () => actions.shift(-1),
      KeyM: actions.toggleGearbox,
      KeyN: actions.toggleSound,
      KeyT: actions.radio,
      KeyF: actions.toggleShowcase,
      Escape: actions.escape,
      KeyP: actions.pause,
    };
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; // tarayıcı kısayolları
      if (actions.menuKey(e)) return;
      if (DRIVE_KEYS.includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        once[e.code]?.();
        const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
        if (digit) actions.car(Number(digit[1]) - 1);
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));

    // Fare sürükleme ve tekerlek yalnızca canvas üzerinde başlar; HUD düğmelerini bozmaz
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    addEventListener('pointermove', (e) => {
      if (!this.dragging || (this.dragPointerId !== null && e.pointerId !== this.dragPointerId)) return;
      this.dragX += e.clientX - this.lastX;
      this.dragY += e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    const endDrag = (e: PointerEvent) => {
      if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return;
      this.dragging = false;
      this.dragPointerId = null;
    };
    addEventListener('pointerup', endDrag);
    addEventListener('pointercancel', endDrag);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.wheelDelta += Math.sign(e.deltaY) * Math.min(1.5, Math.abs(e.deltaY) / 100);
    }, { passive: false });

    // Pencere odağı kaybolunca tuşlar ve fare sürükleme takılı kalmasın
    addEventListener('blur', () => this.release());
  }

  /** Basılı tuşları ve fareyi bırakılmış sayar (odak kaybı, menü açılışı) */
  release() {
    this.keys.clear();
    this.touch.release();
    this.smooth.throttle = this.smooth.brake = 0;
    this.dragging = false;
    this.dragPointerId = null;
    this.dragX = 0;
    this.dragY = 0;
    this.wheelDelta = 0;
  }

  /** Klavyenin aç/kapa sinyalini pedal gibi yumuşatır. */
  read(dt: number): DriveInput {
    const k = (...codes: string[]) => (codes.some((c) => this.keys.has(c) || this.touch.down.has(c)) ? 1 : 0);
    const ease = (cur: number, target: number) => cur + Math.max(-dt * 8, Math.min(dt * 5, target - cur));
    this.smooth.throttle = ease(this.smooth.throttle, k('KeyW', 'ArrowUp'));
    this.smooth.brake = ease(this.smooth.brake, k('KeyS', 'ArrowDown'));
    return {
      ...this.smooth,
      steer: k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight'),
      handbrake: k('Space') === 1,
    };
  }

  /** Kamera bakış tuşları (Z/X/V) ve fare sürükleme / tekerlek girdisi */
  readLook(): LookInput {
    const look: LookInput = {
      left: this.keys.has('KeyZ'),
      right: this.keys.has('KeyX'),
      front: this.keys.has('KeyV'),
      dragX: this.dragX,
      dragY: this.dragY,
      dragging: this.dragging,
      wheel: this.wheelDelta,
    };
    this.dragX = 0;
    this.dragY = 0;
    this.wheelDelta = 0;
    return look;
  }
}
