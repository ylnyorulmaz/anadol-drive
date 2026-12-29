/**
 * Dokunmatik sürüş tuşları. Birkaç parmak aynı anda çalışır; parmak bir tuştan ötekine kayabilir
 * (direksiyonda soldan sağa, pedalda gazdan frene). İlk dokunuşta görünür, klavyeye basınca gizlenir.
 */
export class TouchPad {
  /** Basılı tuşların klavye karşılıkları (KeyW, KeyA...) */
  readonly down = new Set<string>();
  private fingers = new Map<number, HTMLElement | null>();
  private buttons: HTMLElement[];

  constructor(root: HTMLElement) {
    this.buttons = [...root.querySelectorAll<HTMLElement>('[data-key]')];
    const place = (e: PointerEvent) => {
      const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-key]');
      // Parmak tuşun dışına taşarsa son tuş basılı kalsın; yalnızca başka bir tuşa geçince değişsin
      this.fingers.set(e.pointerId, under ?? this.fingers.get(e.pointerId) ?? null);
      this.apply();
    };
    root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      place(e);
    });
    root.addEventListener('pointermove', (e) => { if (this.fingers.has(e.pointerId)) place(e); });
    const lift = (e: PointerEvent) => { if (this.fingers.delete(e.pointerId)) this.apply(); };
    addEventListener('pointerup', lift);
    addEventListener('pointercancel', lift);

    const show = (on: boolean) => document.documentElement.classList.toggle('touch', on);
    show(matchMedia('(pointer: coarse)').matches);
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') show(true); }, true);
    addEventListener('keydown', () => show(false));

    // iOS Safari: iki parmakla yakınlaştırma, uzun basınca menü ve büyüteç çıkmasın
    addEventListener('gesturestart', (e) => e.preventDefault());
    addEventListener('contextmenu', (e) => { if (TouchPad.active) e.preventDefault(); });
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  }

  static get active() {
    return document.documentElement.classList.contains('touch');
  }

  release() {
    this.fingers.clear();
    this.apply();
  }

  private apply() {
    this.down.clear();
    for (const b of this.fingers.values()) if (b) this.down.add(b.dataset.key!);
    this.buttons.forEach((b) => b.classList.toggle('on', this.down.has(b.dataset.key!)));
  }
}
