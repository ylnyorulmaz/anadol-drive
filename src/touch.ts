/** Parmak tuşun bu kadar dışına taşsa da basılı sayılır (px); daha uzağa kayınca bırakılır */
const SLACK = 26;

/**
 * Dokunmatik sürüş tuşları. Birkaç parmak aynı anda çalışır; parmak bir tuştan ötekine kayabilir
 * (direksiyonda soldan sağa, pedalda gazdan frene). İlk dokunuşta görünür, klavyeye basınca gizlenir.
 *
 * Basılı tuşlar her olayda ekrandaki parmakların tam listesinden (`touches`) baştan hesaplanır.
 * iOS bir parmağın kalktığını bildirmezse bile tuş takılı kalmaz: sıradaki dokunuş durumu düzeltir.
 */
export class TouchPad {
  /** Basılı tuşların klavye karşılıkları (KeyW, KeyA...) */
  readonly down = new Set<string>();
  private buttons: HTMLElement[];

  constructor(private root: HTMLElement) {
    this.buttons = [...root.querySelectorAll<HTMLElement>('[data-key]')];
    const read = (e: TouchEvent) => this.read(e.touches);
    // Yakalama aşaması: başka bir öğe olayı durdursa da parmak listesi kaçmasın
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
      addEventListener(type, read, { capture: true, passive: true });
    }
    // iOS'ta uzun basma, büyüteç ve kaydırma başlamasın
    for (const type of ['touchstart', 'touchmove'] as const) {
      root.addEventListener(type, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    }
    addEventListener('pagehide', () => this.release());

    const show = (on: boolean) => document.documentElement.classList.toggle('touch', on);
    show(matchMedia('(pointer: coarse)').matches);
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') show(true); }, true);
    addEventListener('keydown', () => show(false));

    // iOS Safari: iki parmakla yakınlaştırma ve uzun basma menüsü
    addEventListener('gesturestart', (e) => e.preventDefault());
    addEventListener('contextmenu', (e) => { if (TouchPad.active) e.preventDefault(); });
  }

  static get active() {
    return document.documentElement.classList.contains('touch');
  }

  release() {
    this.down.clear();
    this.paint();
  }

  private read(touches: TouchList) {
    this.down.clear();
    for (const t of Array.from(touches)) {
      // Kamerayı çeviren parmak tuşların üstünden geçince basmasın
      if (!this.root.contains(t.target as Node)) continue;
      const key = this.keyAt(t.clientX, t.clientY);
      if (key) this.down.add(key);
    }
    this.paint();
  }

  /** Parmağın altındaki ya da en yakınındaki tuş */
  private keyAt(x: number, y: number): string | null {
    let key: string | null = null, best = SLACK;
    for (const b of this.buttons) {
      const r = b.getBoundingClientRect();
      if (!r.width) continue; // gizli
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < best) {
        best = d;
        key = b.dataset.key!;
      }
    }
    return key;
  }

  private paint() {
    this.buttons.forEach((b) => b.classList.toggle('on', this.down.has(b.dataset.key!)));
  }
}
