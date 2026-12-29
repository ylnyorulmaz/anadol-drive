import { CanvasTexture, Color, SRGBColorSpace, type Texture, Vector2, Vector4 } from 'three';

/** Hazır şeritler. Sıra shader'daki uStripe değeridir. */
export const STRIPES = ['Yok', 'Çift', 'Yan', 'Dama'];
/** 0: numara yok */
export const NUMBERS = [0, 1, 6, 7, 16, 27, 34, 35, 42, 55, 61];

export interface Sticker {
  stripe: number;
  number: number;
}

/** Sticker'ların arabadaki yeri (araç ekseni, m) */
export interface StickerSpots {
  /** Ön kapıdaki numaranın merkezi (z, y) ve yarıçapı */
  door: { z: number; y: number; r: number };
  /** Tavan ve kaput numarasının boyuna yeri */
  roofZ: number;
  hoodZ: number;
  /** Yan şeridin yüksekliği */
  sillY: number;
}

/** Bir arabanın bütün kaporta malzemelerinin paylaştığı değerler */
export class StickerUniforms {
  readonly uStripe = { value: 0 };
  readonly uStripeColor = { value: new Color() };
  readonly uNumbered = { value: 0 };
  readonly uNumber: { value: Texture | null } = { value: null };
  readonly uDoor: { value: Vector4 };
  readonly uDeck: { value: Vector2 };

  constructor({ door, sillY, roofZ, hoodZ }: StickerSpots) {
    this.uDoor = { value: new Vector4(door.z, door.y, door.r, sillY) };
    this.uDeck = { value: new Vector2(roofZ, hoodZ) };
  }

  set({ stripe, number }: Sticker, paint: number) {
    this.uStripe.value = stripe;
    // Açık renkli arabaya koyu, koyu renkliye beyaz şerit
    const { r, g, b } = new Color(paint);
    this.uStripeColor.value.set(0.2126 * r + 0.7152 * g + 0.0722 * b > 0.35 ? 0x15161a : 0xf2f0e9);
    this.uNumbered.value = number ? 1 : 0;
    if (number) this.uNumber.value = plate(number);
  }
}

const plates = new Map<number, Texture>();

/** Beyaz yuvarlak içinde yarış numarası */
function plate(number: number): Texture {
  let t = plates.get(number);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#15161a';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#f5f3ec';
  g.beginPath();
  g.arc(128, 128, 117, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#15161a';
  g.font = `800 ${number > 9 ? 148 : 176}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  // Rakamların gerçek yüksekliğine göre ortala
  const m = g.measureText(String(number));
  g.fillText(String(number), 128, 128 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  plates.set(number, t);
  return t;
}

export const STICKER_PARS = `
uniform float uStripe, uNumbered;
uniform vec3 uStripeColor;
uniform vec4 uDoor;
uniform vec2 uDeck;
uniform sampler2D uNumber;
varying vec3 vCarNormal;
float band(float d, float half_) { float w = fwidth(d); return 1.0 - smoothstep(half_ - w, half_ + w, abs(d)); }
void stamp(inout vec3 color, vec2 at, float r, float on) {
  vec3 ink = texture2D(uNumber, at / r * 0.5 + 0.5).rgb;
  color = mix(color, ink, on * band(length(at), r * 0.97));
}`;

/** `color`: boyanmış kaporta, `p`: araç eksenindeki nokta. Yüzeyin baktığı yöne göre yandan ya da üstten izdüşüm. */
export const STICKER_MAIN = `
vec3 stick(vec3 color, vec3 p) {
  vec3 n = normalize(vCarNormal);
  float left = p.x > 0.0 ? 1.0 : -1.0;
  float side = smoothstep(0.55, 0.65, n.x * left), top = smoothstep(0.5, 0.6, n.y);
  if (uStripe > 0.5 && uStripe < 1.5) color = mix(color, uStripeColor, top * band(abs(p.x) - 0.17, 0.095));
  float up = p.y - uDoor.w;
  if (uStripe > 1.5 && uStripe < 2.5) color = mix(color, uStripeColor, side * max(band(up, 0.045), band(up - 0.075, 0.01)));
  if (uStripe > 2.5) {
    vec2 cell = vec2(p.z, up) / 0.07;
    float odd = mod(floor(cell.x) + floor(cell.y), 2.0);
    color = mix(color, mix(vec3(0.008), vec3(0.88), odd), side * band(up, 0.07));
  }
  if (uNumbered > 0.5) {
    // Yazı iki yandan da düz okunur; tavan ve kaputta arkadaki kameraya göre durur
    stamp(color, vec2((uDoor.x - p.z) * left, p.y - uDoor.y), uDoor.z, side);
    stamp(color, vec2(-p.x, p.z - uDeck.x), 0.36, top * step(p.z, uDeck.x + 0.5));
    stamp(color, vec2(-p.x, p.z - uDeck.y), 0.3, top * step(uDeck.x + 0.5, p.z));
  }
  return color;
}`;
