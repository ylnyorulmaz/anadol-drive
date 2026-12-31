# CLAUDE.md

Claude Code bu dosyayı her oturumun başında okur. Ortak kurallar, mimari, tuzaklar ve iş tarifleri AGENTS.md içindedir ve buraya alınır:

@AGENTS.md

Ortak bir bilgiyi buraya kopyalama, AGENTS.md'yi güncelle. Burada yalnız Claude'un bu depoda nasıl çalışacağı durur.

## İşe başlarken

1. `git status` ve `git log --oneline -5`: hangi daldasın, `main` güncel mi.
2. Aşağıdaki tablodan işe uyan dosyaları oku. `package-lock.json` ve `.glb` dosyalarını bağlama alma.
3. `node_modules` yoksa `npm ci`.
4. İstenen kadarını yap. Küçük bir istek yeni bir sisteme dönüşecekse önce sor.

| İş | Önce oku | Sonra |
| --- | --- | --- |
| Sürüş hissi, takla, zangırdama | `src/carsConfig.ts` başındaki `CarConfig` tipi | `src/vehicle/CarPhysics.ts` |
| Yeni araba | AGENTS.md "Yeni araba eklemek", `napoliSprint` örneği | `src/vehicle/CarModel.ts` |
| Boya ve sticker | `src/vehicle/repaint.ts` | `src/vehicle/stickers.ts`, `src/settings.ts` |
| Yarış, rakip, tur | `src/race/Race.ts` | `src/race/AiDriver.ts` |
| Yol modu, trafik, sinyal | `src/road/Trip.ts` | `src/road/TrafficDriver.ts`, `src/vehicle/turnSignals.ts`, `src/vehicle/CarLights.ts` |
| Menü, gösterge | `index.html`, `src/menu.ts` | `src/hud.ts`, `src/style.css` |
| Telefon | `src/touch.ts` | `src/style.css` içinde `.touch` |
| Pist, çevre | `src/world/track.ts`, `src/world/World.ts` | `src/world/nature/` |
| Ses | `src/audio/engineProfiles.ts`, `src/audio/Effects.ts` başı | `src/audio/engine-worklet.js` |
| Radyo | AGENTS.md "Radyo", `src/audio/Radio.ts` | `src/main.ts` içinde `turnRadio`, `allowRadio` |
| Hata, günlük | AGENTS.md "Günlük ve hatalar", `src/log.ts` | `src/safe.ts`, `src/main.ts` içinde `guardedFrame` |
| Kare hızı | `src/main.ts` içinde `frame` ve `adaptResolution` | `DESKTOP` / `MOBILE` sınırları |

## Bitti demeden önce

1. `npm run build` geçti.
2. Değişen davranışı çalışırken gördün. `npm run dev` ile aç; konsolda `game` nesnesi var:

   ```js
   game.settings.car = 3              // Hacıağa 131; "Yeni sürüş" ekranı bu seçimle açılır
   game.car.physics.speed * 3.6       // km/h
   game.car.physics.upright           // 1 dik, 0 yan yatmış, -1 ters
   game.race?.standings().map((r) => r.name)
   game.renderer.info.render          // son karedeki çizim çağrısı ve üçgen sayısı
   await game.verifyAudio()           // motor sesleri; allPass doğru olmalı
   ```

3. Fiziğe dokunduysan sekiz arabayı da dene, bir de rakiplerle tam yarış. Tek araba için yapılan ayar ötekileri değiştirmemeli.
4. Arayüze dokunduysan klavyeyle gez, dar dik ekran ve kısa yatay ekranda da bak.
5. Modele, dokuya ya da yazıya dokunduysan gerçek marka adı kalmadığını kontrol et.
6. `git diff`: istenmeyen dosya, unutulmuş `console.log`, `dist/` yok.

**Tarayıcı WebGL 2 vermiyorsa** oyun 3B görüntüyü açamadığını söyleyen hata ekranını gösterir. Bulut ve başsız ortamlarda sık olur ve kodda hata olduğunu göstermez. O zaman tip denetimi ve kod okumasıyla yetin, neyi ekranda göremediğini açıkça yaz. Görmediğin bir şey için "çalışıyor" deme; telefon, kare hızı ve sesin nasıl duyulduğu ancak gerçek cihazda anlaşılır.

## Sormadan yapma

- `npm run deploy` ve `gh-pages` dalına her türlü push. "Merge et" sözü yayın izni değildir.
- `main`'e doğrudan push. Dal ve PR kullan; "Bitti demeden önce" listesi tamamsa PR'ı onay beklemeden merge et (depo sahibinin kuralı).
- Yeni paket eklemek ya da Three.js, Rapier, Vite, TypeScript sürümünü yükseltmek.
- "Oyunun hissi" bölümündeki kararları değiştirmek.
- Araba adı, `id`, sıra ya da `localStorage` anahtarı değiştirmek: oyuncuların kayıtlı seçimleri etkilenir.
- Model atıflarına dokunmak.

## Yanıt ve commit

- Kısa ve Türkçe yaz: ne değişti, nerede (`dosya:satır`), ne denendi, ne denenemedi.
- Yol üstünde başka bir hata görürsen düzeltmeye kalkma, bir satırla bildir.
- Commit ve PR başlığı İngilizce, içeriği AGENTS.md'deki sıraya göre.
