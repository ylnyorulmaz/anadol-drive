# Anadolu Test Pisti

Tarayıcıda oynanan klasik araba yarışı ve yol sürüşü. Eski arabalar zangırdar, ağır direksiyon çevirir, sert zikzakta takla atar. Kurulum yok, telefonda da çalışır.

**Oyna:** https://ylnyorulmaz.com/anadol-drive/

Vite, TypeScript, Three.js ve Rapier ile yazıldı. Sunucusu yok; çevre, dokular ve oyunun kendi sesleri kodla üretilir. Dışarıdan araba modelleri ve radyo açılırsa kanalın canlı yayını gelir.

## Oyunda ne var

- **Sekiz araba.** Rakipler de seçtiğin arabayla yarışır.
- **Yarış.** 5 rakip; kolay, normal ya da zor; 1, 2, 3 ya da 5 tur. Gridin sonundan başlarsın. En usta rakip her yarışta değişir. Yolun bir bölümünü çayırdan atlarsan tur sayılmaz; oyun söyler, R seni ayrıldığın yere koyar. Kısa bir çıkış ya da takla turu yakmaz.
- **Trafikli yol.** Sakin sürüş: sağ şeritte yavaş arabalar, sol şeritte karşıdan gelenler. Boşluk bulunca sollarsın. Karşı şeritte kalırsan gelen önce selektör yapar, sonra fren yapıp kenara çekilir. Varış 1,6, 4 ya da 6,5 km ileride; sonunda süren, solladığın ve çarptığın araba sayısı çıkar. Bu modda rampalar kalkar.
- **Serbest sürüş.** Boş pist.
- **Sinyaller.** 40 km/h'in altında direksiyonu kırınca, yolda da sollarken kendiliğinden yanar. Yarışta kapalıdır.
- **Pist.** Yaklaşık 2,5 km kapalı devre: 10 m genişlik, yanından geçilebilen iki rampa, arka düzlükte üç kasis, viraj dışlarında korkuluk ve yön okları, iki uzun düzlüğün sonunda 150 / 100 / 50 m fren tabelaları.
- **Rekor.** Her arabanın yarıştaki en iyi turu tarayıcıda saklanır. Çizgiyi geri geri geçmek ya da çimden kestirmek tur saydırmaz.
- **Boya ve sticker.** 12 hazır renk, renk seçici, üç şerit biçimi ve on yarış numarası. Seçimler araba başına tarayıcıda saklanır.
- **Sürüş.** Otomatik ya da manuel vites, el freni, yüksek hızda zangırdama, toprakta sarsıntı, takla.
- **Çevre.** Lastik dumanı, toz ve lastik izi (gazı kesmek tek başına iz bırakmaz, fren ve kayma bırakır); çiçekler, böcekler ve arabadan kaçan inekler.
- **Canlı radyo.** Tek düğme: her basışta caz, türkü, rock, klasik, kapalı. Araba zangırdayınca cızırdar, takla atınca başka türe kayar. Yarış radyo kapalı başlar. İnternet kullanır.
- **Üç kamera.** Takip, Kaput, Kokpit. Bir de vitrin modu. Yükçü 67 ile Bozkır 71'in içi gösterilecek gibi değil, onlarda Kokpit yok.
- **Siyah film.** Arabaların camı dışarıdan siyahtır, boş koltuklar görünmez; kokpitten bakınca saydamdır.
- **Kayıtlar.** Oyun takılırsa Ayarlar > Kayıtlar neyin olduğunu gösterir ve kopyalar. Kayıt yalnız o tarayıcıda durur, hiçbir yere gönderilmez.

| # | Araba | Menüdeki güç ve ağırlık | Çekiş | Vites | Düz yolda son hız | Zangırdama başlar |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Bozkır 66 | 49 bg, 920 kg | Arkadan itiş | 4 | ~130 km/h | 105 km/h |
| 2 | Atmaca SLX | 82 bg, 970 kg | Arkadan itiş | 5 | ~145 km/h | 118 km/h |
| 3 | Poyraz Cup | 118 bg, 950 kg | Önden çekiş | 5 | ~155 km/h | 135 km/h |
| 4 | Hacıağa 131 | 65 bg, 965 kg | Arkadan itiş | 4 | ~140 km/h | 112 km/h |
| 5 | Bavyera 16V | 197 bg, 1260 kg | Arkadan itiş | 5 | ~235 km/h | 185 km/h |
| 6 | Napoli Sprint | 104 bg, 1010 kg | Arkadan itiş | 5 | ~180 km/h | 135 km/h |
| 7 | Yükçü 67 | 47 bg, 1100 kg | Arkadan itiş | 4 | ~105 km/h | 85 km/h |
| 8 | Bozkır 71 | 53 bg, 1050 kg | Arkadan itiş | 4 | ~130 km/h | 106 km/h |

## Kontroller

| Tuş | İşlev |
| --- | --- |
| W A S D / oklar | Sür (S: fren; otomatikte dururken geri vites) |
| Space | El freni |
| E / Q | Vites büyüt / küçült (basınca manuele geçer; geri vites 1'in altında) |
| M | Otomatik / manuel şanzıman |
| R | Arabayı yola düzgün koy; yolu kestiysen ayrıldığın yere (geri sayımda çalışmaz) |
| C | Kamera: Takip, Kaput, Kokpit (iki kamyonette Kokpit atlanır) |
| Z / X / V | Basılı tut: arabaya soldan, sağdan, önden bak (kaput ve kokpitte sola, sağa, arkaya) |
| Fare | Sürükleyince etrafa bak, tekerlekle yakınlaş |
| F | Vitrin: kamera arabanın çevresinde döner |
| 1 - 8 | Araba değiştir (yalnız serbest sürüşte) |
| N | Ses aç / kapat |
| T | Radyo: caz, türkü, rock, klasik, kapalı |
| Esc / P | Menü |

Menüde oklar ya da W A S D gezer, Enter seçer, Esc geri döner.

Dokunmatik ekranda sürüş tuşları kendiliğinden çıkar: solda direksiyon, sağda gaz ve fren, onların üstünde el freni, yukarıda radyo, "Yola dön" ve "Menü". Orada vites hep otomatik başlar.

## Radyo

| Tür | İlk kanal | Yedek |
| --- | --- | --- |
| Caz | Radio Swiss Jazz | Joy Jazz |
| Türkü | TRT Türkü | TürküRadyo |
| Rock | JoyTürk Rock | Radio Paradise Rock |
| Klasik | Borusan Klasik | Radio Swiss Classic |

Kanal 9 saniyede açılmazsa ya da koparsa yedeğe geçer. İkisi de açılmazsa aynı türden bir kanal [Radio Browser](https://www.radio-browser.info/) rehberinde aranır. Oyun kanalın kendi yayınını açar, müziği kaydetmez ve dağıtmaz; kanal da her dinleyicide olduğu gibi IP adresini görür. Radyo kapalıyken hiçbir yere bağlanılmaz.

iPhone sayfaların ses düzeyini değiştirmesine izin vermez: orada radyonun sesi telefonun ses tuşuyla, motorla birlikte ayarlanır.

## Bilgisayarında çalıştır

Node 20.19+ (20 serisi) ya da 22.12+ gerekir.

```bash
npm install
npm run dev      # http://localhost:5173
```

| Komut | Ne yapar |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Tip denetimi, sonra `dist/` içine derleme |
| `npm run preview` | `dist/` içindeki derlemeyi yerelde açar |
| `npm run deploy` | Derler ve **canlı siteyi değiştirir** (aşağıya bak) |

Oyun WebGL 2 ister. Açılmazsa tarayıcıda donanım hızlandırmanın açık olduğuna bak. AudioWorklet desteklenmiyorsa oyun sessiz çalışır, ayarlarda sesin yanında "Açılamadı" yazar; telefondan yerel ağdaki `http://` adresine bağlanınca olan da budur.

Geliştirmeye yarayan adres ekleri:

- `?sounds`: motor seslerini canlı ayarlama paneli (yalnız `npm run dev`).
- `?log`: günlüğün bütün satırlarını konsola da yazar (yoksa yalnız uyarı ve hatalar düşer).
- `?tempWheels`: modelin tekerlekleri yerine geçici tekerlekler.

`npm run dev` sırasında tarayıcı konsolunda `game` nesnesi durur: `game.car`, `game.race`, `game.trip`, `game.world`, `game.settings`...

## Yayınlama

Canlı site `gh-pages` dalından yayınlanır. **`main`'e merge etmek siteyi değiştirmez.** Güncel `main` üzerindeyken:

```bash
npm run deploy
```

Bu komut o an klasöründe ne varsa onu derler, commit edilmemiş değişiklikler dahil, ve `gh-pages` dalının üstüne zorla yazar. Depoya yazma iznin olmalı. Geri almak için eski bir commit'e geçip yeniden çalıştır.

## Neyi nerede değiştirirsin

| İstediğin | Dosya |
| --- | --- |
| Araba ayarı, yeni araba | `src/carsConfig.ts` |
| Rakip sayısı, ustalığı, isimleri | `src/race/Race.ts` (`RACE`, favoriyi seçen `drawForm`) |
| Zorluk seviyeleri | `src/race/Race.ts` (`DIFFICULTIES`) |
| Yol modunun trafiği ve uzunlukları | `src/road/Trip.ts` (`TRAFFIC`, `SPACING`, `ROUTES`) |
| Sinyalin ne zaman yandığı | `src/vehicle/turnSignals.ts` |
| Viraj okları, fren tabelaları | `src/world/signs.ts` |
| Hazır renkler, tur seçenekleri | `src/settings.ts` (`PAINTS`, `LAP_CHOICES`) |
| Şeritler ve numaralar | `src/vehicle/stickers.ts` |
| Pistin biçimi | `src/world/track.ts` (`CONTROL_POINTS`) |
| Rampalar, kasisler, ağaçlar | `src/world/World.ts` |
| Güneşin yüksekliği, ışık | `src/world/sky.ts` |
| Duman, toz ve iz miktarı | `src/world/TyreEffects.ts` (`DESKTOP`, `MOBILE`) |
| İnek sürüleri | `src/world/nature/Herds.ts` (`HERDS`) |
| Motor sesleri | `src/audio/engineProfiles.ts` |
| Radyo kanalları, sesi, cızırtısı | `src/audio/Radio.ts` (`GENRES`, `LEVEL`, `HISS`, `CUT`) |
| Lastik, rüzgâr, yol sesi düzeyi | `src/audio/Effects.ts` (dosyanın başı) |
| Hata olunca ne yapılacağı | `src/main.ts` (`guardedFrame`), `src/safe.ts` |
| Menü ve gösterge yazıları | `index.html`, `src/menu.ts`, `src/hud.ts` |

Dosyaların tamamı, kodun kuralları ve yeni araba ekleme adımları [AGENTS.md](AGENTS.md) içinde. Claude Code kullanıyorsan [CLAUDE.md](CLAUDE.md) kendiliğinden okunur.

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
- Yükçü 67: Škoda 1202 pick-up 1967 by grupogreen, CC-BY 4.0: https://sketchfab.com/3d-models/skoda1202pick-up1967-a7b9bd066b544e2885eda958fe8be4bd
  Değiştirildi: tek parça, dokusuz model yaklaşık 934 bin üçgenden 49 bin üçgene indirildi; tekerlekler, camlar, stop lambaları, sinyaller, tamponlar, ızgara, branda ve alt gövde ayrıldı; boya, cam ve stop malzemeleri eklendi; kabin içi (arka duvar, torpido, bank, direksiyon simidi) eklendi.
- Bozkır 71: Anadol P2 kamyoneti modeli; oyunun sahibi, görselden 3B model üreten bir sitede kendisi üretti. Sitenin adı ve kullanım koşulları burada kayıtlı değil.
  Değiştirildi: tekerlekler ayrıldı, gövde boyası dokuda maskeye çevrildi, camlar dokuya gömüldü, kabin içi ve stop lambaları eklendi.
- Bozkır 66: Anadol A1 (1966) modeli, zip içinde lisans bilgisi yoktu.
  Değiştirildi: arma ve bagaj yazısı kaldırıldı, plakalara oyundaki ad yazıldı.
