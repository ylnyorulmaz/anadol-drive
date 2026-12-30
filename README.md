# Anadolu Test Pisti

Tarayıcıda klasik araba sürüşü: Vite + TypeScript + Three.js + Rapier.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/
npm run deploy   # build edip gh-pages dalına gönderir (canlı site)
```

| Tuş | İşlev |
| --- | --- |
| W A S D / oklar | Sür (S: fren; otomatikte dururken geri vites) |
| Space | El freni |
| E / Q | Vites büyüt / küçült (basınca manuele geçer; geri vites 1'in altında) |
| M | Otomatik / manuel şanzıman |
| Esc / P | Menü: devam et, yeni yarış, baştan başla, ayarlar |
| 1 - 6 | Bozkır 66, Atmaca SLX, Poyraz Cup, Hacıağa 131, Bavyera 16V, Napoli Sprint (yalnız serbest sürüşte; yarışta araba değişmez) |
| R | Arabayı yola düzgün koy |
| N | Ses |
| C | Kamera: Takip, Kaput, Kokpit |

Dokunmatik ekranda sürüş tuşları kendiliğinden çıkar: solda direksiyon, sağda gaz ve fren, üstte "Yola dön" ve "Menü".

## Nerede ne var

- `src/carsConfig.ts`: bütün araç ayarları. Yeni araç eklemek için listeye bir `CarConfig` ekle.
- `src/vehicle/CarPhysics.ts`: Rapier araç denetleyicisi, lastik, süspansiyon, RWD/FWD, zangırdama, toprakta sarsıntı ve takla (zikzakta `rollover`, yan yan toprağa ya da bordüre girince `trip`).
- `src/vehicle/repaint.ts`: arabaları tarayıcıda boyar, ayrı model gerekmez. Boyası dokuya gömülü yeni araçta `paint.baked` ile kaportanın rengini ver; dokudaki boya yalnız kırmızı maskeyse `paint.keyed` yeter. Hazır renkler `src/settings.ts` içinde (`PAINTS`).
- `src/vehicle/stickers.ts`: hazır şeritler ve yarış numaraları; kaportaya shader'da izdüşürülür, doku gerekmez. Yeni araçta yerlerini `stickers` ile ver.
- `src/vehicle/Drivetrain.ts`: tork eğrisi, vites oranları, otomatik ve manuel şanzıman.
- `src/touch.ts`: telefon tuşları.
- `src/race/wrongWay.ts`: ters yön uyarısı ne zaman yanar, ne zaman söner.
- `src/menu.ts`: ana menü, duraklatma, yeni yarış, ayarlar, sonuç ekranı. `src/settings.ts`: tarayıcıda saklanan tercihler.
- `src/race/Race.ts`: varsayılan tur sayısı, rakip listesi ve zorluk (`RACE`). `AiDriver.ts`: rakip sürücü.
- `src/vehicle/CarModel.ts`: GLB yükleme, ölçekleme, tekerlek ve direksiyon bağlantısı.
- `src/vehicle/wheelFinder.ts`: tekerlekleri isimden bulur. `meshSplitter.ts`: tek parça mesh'ten ayırır.
- `src/vehicle/cupWheels.ts`: Poyraz Cup'ın prosedürel jantları. `tempWheels.ts`: geçici tekerlekler (`?tempWheels` ile denenir).
- `src/world/TyreEffects.ts`: lastik dumanı, toz ve lastik izleri. Üst sınırlar başta: `DESKTOP` ve `MOBILE`.
- `src/world/nature/`: pistin canlı çevresi, hepsi kodla çizilir. `flora.ts` çiçek, ot ve taş; `insects.ts` böcekler; `cowModel.ts` ineğin şekli ve renkleri; `Herds.ts` sürülerin yeri (`HERDS`) ve davranışı. Görüş uzaklığı ve telefondaki sıklık `Nature.ts` başında.
- `src/world/track.ts`: pistin kontrol noktaları ve geometrisi. `sky.ts`: güneş açısı ve ışık.

## Model kaynakları

- Atmaca SLX: DOGAN SLX by Filcomet, CC-BY 4.0: https://sketchfab.com/3d-models/dogan-slx-28f27606bd864611aaaa9dab90ba0ae7
  Değiştirildi: armalar, model yazıları, radyo ve lastik markası silindi, plakaya oyundaki ad yazıldı.
- Poyraz Cup: Fiat Palio 1997 by Fall0X / allydevs0, CC-BY 4.0: https://sketchfab.com/3d-models/fiat-palio-1997-8a3e71d4b4234110b59b09ef663e9448
  (GLB içindeki yazar bilgisi: allydevs0)
  Değiştirildi: armalar ve model yazıları kaldırıldı; tekerlekler oyunda çiziliyor.
- Hacıağa 131: murat 131 taksi by typhoon476, CC-BY 4.0: https://sketchfab.com/3d-models/murat-131-taksi-c7bfe8934a5044f5851026480aea482f
  Değiştirildi: taksi tabelası ve damalı şerit kaldırıldı, doku yeniden çizildi (kaporta boyanabilir), tekerlekler, camlar ve stoplar ayrıldı, basit bir kabin eklendi, üçgen sayısı azaltıldı, plaka ve bagaj yazısı oyundaki adla değiştirildi.
- Bavyera 16V: Low Poly Car - BMW E30 1985 White by ROH3D, CC-BY 4.0: https://sketchfab.com/3d-models/low-poly-car-bmw-e30-1985-white-9dea494b447e442fafbddfc7eccbf158
  (GLB içindeki yazar bilgisi: tedpermana)
  Değiştirildi: armalar, model yazıları ve plaka yazısı kaldırıldı, kaporta boyanabilir yapıldı, tekerlekler, direksiyon, stoplar ve camlar ayrıldı, dokular küçültüldü.
- Napoli Sprint: 1965 Alfa Romeo Giulia Sprint by dagtholander, CC-BY 4.0: https://sketchfab.com/3d-models/1965-alfa-romeo-giulia-sprint-3b30a0277a7b45a58496c843e6588212
  Değiştirildi: dosyadaki ikinci araba, motor, yarış numaraları, armalar ve plaka yazısı kaldırıldı, tek renge boyandı, direksiyon ve stoplar ayrıldı, üçgen sayısı ve dokular azaltıldı.
- Bozkır 66: Anadol A1 (1966) modeli, zip içinde lisans bilgisi yoktu.
  Değiştirildi: arma ve bagaj yazısı kaldırıldı, plakalara oyundaki ad yazıldı.
