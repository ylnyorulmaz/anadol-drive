import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  const r = rng(7), img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const d = (r() - 0.5) * amount;
    img.data[i] += d;
    img.data[i + 1] += d;
    img.data[i + 2] += d;
  }
  g.putImageData(img, 0, 0);
}

/** 10 m genişlik x 12 m uzunluk: kenar çizgileri, kesik orta çizgi, tekerlek izleri */
export const asphaltTexture = () =>
  canvas(512, 512, (g) => {
    g.fillStyle = '#5e564d';
    g.fillRect(0, 0, 512, 512);
    for (const x of [90, 180, 330, 420]) {
      const grad = g.createLinearGradient(x - 34, 0, x + 34, 0);
      grad.addColorStop(0, 'rgba(30,28,28,0)');
      grad.addColorStop(0.5, 'rgba(30,28,28,.35)');
      grad.addColorStop(1, 'rgba(30,28,28,0)');
      g.fillStyle = grad;
      g.fillRect(x - 34, 0, 68, 512);
    }
    g.fillStyle = '#e4ddcd';
    g.fillRect(12, 0, 7, 512);
    g.fillRect(493, 0, 7, 512);
    g.fillRect(252, 90, 8, 210);
    speckle(g, 512, 512, 34);
  });

/** Gri tonlu ot dokusu; renk köşe renklerinden gelir */
export const grassTexture = () =>
  canvas(512, 512, (g) => {
    const r = rng(3);
    g.fillStyle = '#d6d6d6';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      const v = 150 + r() * 105, x = r() * 512, y = r() * 512;
      g.strokeStyle = `rgba(${v},${v},${v},.5)`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 7, y - 3 - r() * 8);
      g.stroke();
    }
  });

export const stripeTexture = (a: string, b: string) =>
  canvas(64, 64, (g) => {
    g.fillStyle = a;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = b;
    g.fillRect(0, 0, 32, 64);
  });

export const bannerTexture = (text: string) =>
  canvas(2048, 192, (g) => {
    g.fillStyle = '#7e1511';
    g.fillRect(0, 0, 2048, 192);
    g.fillStyle = '#f3e7cd';
    g.fillRect(0, 12, 2048, 6);
    g.fillRect(0, 174, 2048, 6);
    g.font = '700 116px "Avenir Next", "Segoe UI", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 1024, 100);
  }, false);

/** Viraj tabelaları, yan yana dört kare: sola bakan ok, 150, 100, 50. Sağa bakan ok aynalanır. */
export const signTexture = () =>
  canvas(1024, 256, (g) => {
    const arrow = (x: number, y: number, w: number, h: number) => { // sola bakan kalın ok
      g.beginPath();
      for (const [u, v] of [[0.62, 0], [1, 0], [0.38, 0.5], [1, 1], [0.62, 1], [0, 0.5]]) g.lineTo(x + u * w, y + v * h);
      g.fill();
    };
    g.fillStyle = '#c01a14';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#f6f1e4';
    arrow(48, 20, 160, 216);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    ['150', '100', '50'].forEach((label, i) => {
      const x = 256 * (i + 1);
      g.fillStyle = '#1b1918';
      g.fillRect(x, 0, 256, 256);
      g.fillStyle = '#ffc21f';
      g.fillRect(x + 10, 10, 236, 236);
      g.fillStyle = '#1b1918';
      g.font = '700 132px "Avenir Next", "Segoe UI", Arial, sans-serif';
      g.fillText(label, x + 128, 134, 220);
    });
  }, false);

export const checkerTexture = () =>
  canvas(768, 128, (g) => {
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 12; x++) {
        g.fillStyle = (x + y) % 2 ? '#1b1918' : '#ece6d8';
        g.fillRect(x * 64, y * 64, 64, 64);
      }
  }, false);
