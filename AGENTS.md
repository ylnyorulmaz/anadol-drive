# AGENTS.md

Bu depoda çalışan yapay zekâ araçları ve yeni gelen geliştiriciler için. Oyunun tanıtımı, tuşlar ve model atıfları [README.md](README.md) içinde; burada kodun nasıl kurulduğu, neyin bozulmaması gerektiği ve işlerin nasıl yapıldığı var.

Kod ile bu dosya çelişirse kod doğrudur; bu dosyayı aynı PR'da düzelt.

## Proje bir bakışta

- Tarayıcıda klasik araba yarışı ve trafikli yol sürüşü. Tek sayfa, sunucu yok, hesap yok.
- Vite 8, TypeScript 7 (`strict`), Three.js 0.188, Rapier 0.21 (`@dimforge/rapier3d-compat`), meshoptimizer. Arayüz düz HTML ve CSS, çatı (framework) yok.
- WebGL 2 şart. Ses AudioWorklet ister; o da yalnız `https` ya da `localhost` üzerinde vardır, yoksa oyun sessiz sürer.
- Depo herkese açık: anahtar, kişisel bilgi ve iç yazışma koyma.
- Kod yorumları, ekrandaki yazılar ve belgeler Türkçe; değişken, fonksiyon ve dosya adları İngilizce.

## Komutlar

```bash
npm ci            # kilit dosyasındaki sürümlerle kur (Node 20.19+ ya da 22.12+)
npm run dev       # http://localhost:5173
npm run build     # tsc --noEmit, sonra vite build --base=./ -> dist/
npm run preview   # dist/ içini yerelde açar
npm run deploy    # CANLIYA ALIR, aşağıdaki kurala bak
```

Test, lint ve CI yok. Tek otomatik denetim `npm run build`; her değişiklikten sonra geçmeli. `tsc` kullanılmayan değişken ve parametreyi de hata sayar. `src/audio/engine-worklet.js` düz JavaScript olduğu için tip denetimine girmez, onu elle dikkatle oku.

## Değişmez kurallar

1. **`npm run deploy` yalnız depo sahibi açıkça isterse.** Canlı siteyi (https://ylnyorulmaz.com/anadol-drive/) anında değiştirir: çalışma klasöründe ne varsa derler, commit edilmemiş olanlar dahil, ve `gh-pages` dalını zorla (`push -f`) ezer. Güncel ve temiz `main` üzerinden çalıştır.
2. **`main`'e merge yayın değildir.** Merge edilen iş, `deploy` çalışana kadar canlıda görünmez. "Merge edildi" ile "yayında" sözlerini karıştırma.
3. **Oyuncunun gördüğü hiçbir yerde gerçek araba markası ya da modeli yok.** Menü, plaka, arma, doku, dosya adı, araba kimliği, ekrandaki atıflar ve konsol çıktısı dahil. Gerçek adlar yalnız README'deki model atıflarında ve veri kaynağını gösteren kod yorumlarında durur. Depo adındaki, sayfa adresindeki ve `localStorage` anahtarlarındaki `anadol-drive` olduğu gibi kalıyor, sormadan değiştirme.
4. **Model atıfları silinmez.** Altı model CC-BY 4.0: README'de özgün başlık, yazar, lisans, bağlantı ve ne değiştirildiği, `carsConfig.ts` içinde de `credit` bulunur. Modeli değiştirirsen README'deki "Değiştirildi" satırını güncelle. Bozkır 66 modelinin lisansı bilinmiyor. Bozkır 71 görselden üretildi, üretildiği sitenin koşulları kayıtlı değil. İkisine de bilinen bir lisansı varmış gibi yazma.
5. **`gh-pages` dalını elle düzenleme.** İçeriği derleme çıktısıdır.

## Oyunun hissi

Bunlar hata değil, bilerek verilmiş kararlar. "Düzeltme".

- İlk dört araba düz yolda 130-155 km/h'te tavan yapar; hava direnci bunun için yüksek yazıldı. Bavyera 16V ve Napoli Sprint bilerek daha hızlıdır.
- Yükçü 67 ve Bozkır 71 yavaştır, freni ve kalkışı da öyle: güç, vites ve son hız gerçek kamyonetlerin verisinden gelir, kaynakları `carsConfig.ts` yorumlarında. Bozkır 71'in kaynaklarda geçen 63-65 bg'ı brüt güçtür, 54'ü yükseltme.
- Araba son hızına yaklaşınca zangırdar (`shake`; Bozkır 66'da 105, Hacıağa 131'de 112, Atmaca SLX'te 118 km/h'ten sonra): gövde, direksiyon, görüntü ve ses birlikte.
- Hidrolik direksiyon hissi yok: dururken ağır, hızlandıkça hafif (`steering.parkingRate`).
- Sert ve hızlı zikzak takla attırır (`rollover`). Yan yan toprağa ya da bordüre girmek de (`trip`). Tek yöne viraj asfaltta tek başına devirmez.
- Gazı kesmek fren gibi görünmez ve duyulmaz: motor freni iz, duman ya da ötme çıkarmaz (`CarPhysics.coasting`, `COAST_SLACK`), egzoz patlamaları kısa sürer (`POP_WINDOW`). Fren, el freni ve gerçek savrulma çıkarır.
- Toprak ve çimen arabayı sarsar, direksiyonu çeker. Tam gaz orada da arabayı yürütür: klavyede yarım gaz olmadığı için patinaj çekişi yiyip bitirmez (`GRASS`, `CarPhysics.ts`). Çimdeki son hızı `grassGrip` ile `resistance.grass` belirler. Yükçü 67 dik yokuşu yine çıkamaz, orada eksik olan motor gücüdür.
- Rakiplerin kaza yapması ve bazen geride kalması normaldir. Takılan rakip 3 saniye sonra yola konur.
- Yol modu sakin bir sürüştür: süre baskısı ve ceza yok. Karşıdan gelen affeder, selektör yapar, `SCARE` saniye kala frenle kenara çekilir; yine de üstüne sürersen çarpar.
- Sinyal kendiliğinden yanar, tuşu yoktur ve yarışta kapalıdır.
- Camlar dışarıdan siyah filmlidir, çünkü içeride şoför yok ve kabinlerin çoğu basit (`CarModel.setInsideView`). Kokpit kamerasında saydamlaşır. Yükçü 67 ve Bozkır 71'de Kokpit kamerası yoktur (`cameras.cockpit: null`); seçimi Kokpit olan oyuncu onlarda Kaput'u görür, öbür arabada yine Kokpit'i.
- Radyo yarışta kapalı başlar; yolda ve serbestte son seçilen tür açılır. Zangırdayınca kesilip cızırdaması ve taklada başka türe kayması bilerek.
- İneklerin çarpışması yoktur, kenara sıçrarlar: yarışın fiziği değişmesin diye.

## Mimari

### Açılış ve kare döngüsü

Her şey `src/main.ts` içindeki `start()` fonksiyonunda bağlanır. Sekiz model de baştan yüklenir (`loadCars`; inen pay yükleme çubuğunda görünür, inmeyen araba menüde kapalı kalır), sonra sahne, fizik dünyası, pist, ses, menü ve girdi kurulur; bütün arabalarla bir kare çizilir ki gölgelendiriciler hazır olsun.

Fizik sabit 120 Hz (`PHYSICS_DT`), çizim ekranın hızında. Her karede sırayla:

1. `input.read()`: klavye ve dokunmatik, yumuşatılmış pedal.
2. Her fizik adımı için: `race.step()` ya da `trip.step()` (ikisi de yoksa `car.physics.step()`), `physics.step()`, `race.measure()` / `trip.measure()`, arabaların `capture()`'ı.
3. `draw(alpha)`: son iki fizik pozunun arası çizilir, kamera ve gölge alanı taşınır.
4. `tyres`, `nature`, sinyaller ve `lights`, `audio`, `hud` güncellenir.

Menü açıkken bu zincir çalışmaz: yarış da duman da öylece donar, yalnız sahne ve menüdeki araba tanıtımı çizilir. Tek istisna sonuç ekranıdır: arkada yarış ya da yol sürer.

Üç mod var (`Settings.mode`): `race`, `road`, `free`. `Race` ile `Trip` ortak `Session` arayüzünü (durum, süre, yer) uygular; ses ve menü ona bakar. İkisi aynı anda var olmaz, öteki arabalar iki modda da `rivals` dizisindedir.

`race.step()` ile `physics.step()` sırası önemlidir: araba kuvvetleri dünya adımından hemen önce verilir, tur hesabı hemen sonra yapılır.

### Günlük ve hatalar

Günlük `src/log.ts` içindedir: `log.debug / info / warn / error(yer, ileti, veri?)`. Son 400 satır bellekte, bir kopyası önceki açılışlarla birlikte `localStorage`'da durur; oyuncu Ayarlar > Kayıtlar'dan okur. **Hiçbir yere gönderilmez**, dışarıdan bir hata servisi ekleme.

- Olay başına yaz, kare başına yazma. Yinelenen uyarı ve hata yeni satır açmaz, sayısı artar.
- `console.log` kullanma. Sessiz `catch` bırakma: ya günlüğe yaz ya da neden önemsiz olduğunu yorumda söyle.
- Kişisel bilgi, gerçek araba adı yazma: oyuncu bu metni kopyalayıp başkasına gönderir.

Hatada sıra şudur; yeni bir parça eklerken hangisine girdiğine karar ver:

| Ne bozulursa | Ne olur |
| --- | --- |
| Süs: duman, çevre, sinyal | `safe()` ile sarılıdır. Yalnız o parça atlanır, 30 kare düzelmezse kapanır |
| Ses | `AudioEngine` kendisi yakalar: açılamazsa 3 dokunuş dener, çöken motor sesini yeniden kurar, olmazsa oyun sessiz sürer. Ayarlardan kapatıp açmak yeniden dener |
| Radyo kanalı | `Radio` 9 s bekler, yedeğe geçer, sonra rehberde arar; o da olmazsa radyo kapanır, oyuncuya bir kez söylenir |
| Kayıt (ayar, rekor) | `storage.ts`: oyun varsayılanla sürer, yazılamıyorsa oyuncuya bir kez söylenir |
| Bir model | 3 kez denenir, sonra oyun o araba olmadan açılır (`models` içinde yeri `null`). Trafikte yerine başka araba gelir |
| Fizik, yarış, çizim | `guardedFrame`: tek kare geçilir; 3 kare sürerse (araba sayıları NaN ise hemen) `leaveDrive()` ana menüye döner; menüde de sürerse ya da Rapier çöktüyse `stopGame()` hata ekranını açar |
| WebGL bağlamı | Oyun duraklar, 8 s beklenir. Dönerse `sky.paintSky()` ile kaldığı yerden sürer, dönmezse hata ekranı |
| Açılış | Oyuncuya söylenecek neden `PlayerError` ile atılır, `showError()` gösterir |
| Oyun dosyasının kendisi | `index.html` içindeki küçük betik gösterir; `main.ts` çalışınca (`data-started`) devreden çıkar |

Kısa haber için `showNotice()` var. Ekran kartında üretilip bir daha çizilmeyen her şey (yansıma, bulut dokusu gibi) bağlam dönünce yeniden kurulmalı; öyle bir şey eklersen `webglcontextrestored` içine de ekle.

### Eksenler ve birimler

- SI: metre, kg, saniye, Newton, radyan. Ekrandaki hız `* 3.6`. `shake` ve `rollover.from` km/h, `trip.from` m/s'dir.
- Araba ekseni: +Z ileri, +X **sol**, +Y yukarı. Orijin dingillerin ortasında, yer seviyesinde.
- Tekerlek sırası: ön sol, ön sağ, arka sol, arka sağ (FL, FR, RL, RR).
- `steer`: + sola. Pistte `offset`: + orta çizginin solu. Eğrilik `k`: + sola viraj.
- Pist örnekleri yaklaşık 1,2 m aralıklı, tur yaklaşık 2460 m, start çizgisi 125. metrede (`World.startLine`).

### Dosyalar

| Yer | Görev |
| --- | --- |
| `index.html` | Bütün arayüzün HTML'i: gösterge, menü ekranları, dokunmatik tuşlar. `hud.ts` ve `menu.ts` öğeleri id ile bulur |
| `src/main.ts` | Açılış, kare döngüsü, araba değiştirme, yarış başlatma, çözünürlük ayarı |
| `src/log.ts`, `src/safe.ts`, `src/storage.ts` | Günlük; süs parçaları saran `safe()` ve `PlayerError`; `localStorage` okuma yazma |
| `src/loadCars.ts` | Modelleri indirir, yeniden dener, takılan indirmeyi oyuncuya söyler |
| `src/carsConfig.ts` | Sekiz arabanın bütün ayarları ve `CarConfig` tipi. Sıra, 1-8 tuşlarının sırasıdır |
| `src/settings.ts` | Tarayıcıda saklanan tercihler ve rekorlar, hazır renkler, tur seçenekleri |
| `src/input.ts`, `src/touch.ts` | Klavye ve fare; telefon tuşları |
| `src/menu.ts`, `src/hud.ts`, `src/style.css` | Menü ekranları, sürüş göstergesi, görünüm |
| `src/cameras.ts` | Takip, Kaput, Kokpit, vitrin; engel koruması. Ayarlar `LOOK` içinde |
| `src/race/Race.ts` | Grid, geri sayım, tur ve sıralama, rakip listesi (`RACE`), zorluk (`DIFFICULTIES`), takılanı kurtarma |
| `src/race/AiDriver.ts` | Rakip sürücü: viraj hızı, çizgi, sollama |
| `src/race/wrongWay.ts` | Ters yön uyarısı |
| `src/road/Trip.ts` | Yol modu: varış, trafik listesi (`TRAFFIC`), aralıklar (`SPACING`), arabaların ileride yeniden yola konması, sollama ve çarpma sayımı |
| `src/road/TrafficDriver.ts` | Trafikteki sürücü: şeridinde gider, önündekini bekler, üstüne gelenden kaçar |
| `src/vehicle/CarPhysics.ts` | Rapier araç denetleyicisi, lastik, süspansiyon, zangırdama, takla (`updateSwing`, `updateTrip`) |
| `src/vehicle/Drivetrain.ts` | Tork eğrisi, vites, otomatik şanzıman |
| `src/vehicle/Car.ts` | Fizik ile görseli birleştirir, pozlar arasını yumuşatır |
| `src/vehicle/CarModel.ts` | GLB yükleme, ölçek, tekerlek ve direksiyon bağlantısı, boyalı rakip kopyası |
| `src/vehicle/turnSignals.ts`, `CarLights.ts` | Sinyalin ne zaman yandığı; far ve sinyallerin çizimi (tek çizim çağrısı) |
| `src/vehicle/wheelFinder.ts`, `meshSplitter.ts` | Tekerleği isimden bulur; tek parça mesh'ten ayırır |
| `src/vehicle/cupWheels.ts`, `tempWheels.ts` | Poyraz Cup'ın kodla çizilen jantları; yedek geçici tekerlek |
| `src/vehicle/repaint.ts`, `stickers.ts` | Boyama ve sticker, gölgelendiricide |
| `src/vehicle/paintedGlass.ts`, `simplify.ts`, `contactShadow.ts` | Dokuya boyalı camı açar; rakip geometrisini hafifletir; araba altı gölgesi |
| `src/world/track.ts` | Pistin kontrol noktaları ve geometrisi; çizim ve fizik aynı veriyi kullanır |
| `src/world/World.ts`, `colliders.ts` | Zemin, korkuluk, rampa, kasis, tak, ağaç, dağ ve çarpışmaları |
| `src/world/signs.ts` | Viraj okları ve fren tabelaları; yerleri `barrierRuns()` sonucundan çıkar, tek mesh, çarpışması yok |
| `src/world/sky.ts`, `textures.ts` | Gökyüzü, güneş, gölge; kodla çizilen dokular ve `rng()` |
| `src/world/TyreEffects.ts` | Duman, toz, lastik izi |
| `src/world/nature/` | `Nature.ts` hepsini bağlar; `flora.ts` bitki ve taş, `insects.ts` böcek, `cowModel.ts` ineğin şekli, `Herds.ts` sürülerin yeri ve davranışı |
| `src/audio/AudioEngine.ts` | Ses bağlamı, ana kazanç, dinleyici, en yakın 3 rakibin sesi |
| `src/audio/EngineVoice.ts`, `engine-worklet.js`, `engineProfiles.ts` | Tek motor sesi; sentezleyici; araba başına ses ayarı |
| `src/audio/Effects.ts` | Lastik, yol, rüzgâr, çim, zangırdama, çarpma, geri sayım, bitiş melodisi |
| `src/audio/Radio.ts` | Araba radyosu: kanal listesi (`GENRES`), yedeğe geçiş, cızırtı ve takla. Cızırtının sesi `AudioEngine.setHiss` |
| `src/audio/SoundPanel.ts`, `offlineVerify.ts` | Yalnız geliştirmede: `?sounds` paneli ve ses denetimi |
| `public/models/<kimlik>/<kimlik>.glb` | Araba modelleri |

### Tarayıcıda saklananlar

- `anadol-drive.settings`: araba (listedeki **sırası**), mod, tur, zorluk, yol uzunluğu, vites, kamera, radyo türü; renk ve sticker (araba **kimliğine** göre).
- `anadol-drive.sound`: ses açık mı.
- `anadol-drive.log`: günlük, düz yazı; önceki açılışların sonu da içindedir (en çok ~24 bin karakter).
- `anadol-drive.records`: araba **kimliği** başına yarıştaki en iyi tur (s). Tur biter bitmez yazılır. Serbest sürüşte ve yolda tur tutulmaz.

Arabanın `id`'sini değiştirmek oyuncunun o arabadaki boyasını ve rekorunu sıfırlar. `carsConfig` listesinin ortasına araba eklemek kayıtlı araba seçimini kaydırır; yeni arabayı sona ekle.

## Sık yapılan işler

### Yeni araba eklemek

1. Modelin lisansını doğrula. Armaları, model yazılarını ve plakayı temizle, oyuna uydurma bir ad bul.
2. GLB'yi `public/models/<kimlik>/<kimlik>.glb` olarak koy. Bütün modeller açılışta indiği için küçük tut; şu ankiler 1,2-3,7 MB.
3. Kodun tanıdığı adlar:
   - Tekerlek: `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` (`tire`, `teker`, `lastik` de olur). Bulunamazsa mesh'ten ayırmayı dener, o da olmazsa geçici tekerlek takar.
   - Direksiyon: `Steering_Rim`, `Steering_Hub`, `Steering_Spoke...`
   - Stop lambası: adında `tail_lens` geçen mesh.
   - Cam: pencere camının malzemesini `glassMaterials`'a yaz ki siyah filmlensin. Far camı aynı parçadaysa `lampGlassBelow` ver, yoksa farlar da siyah olur. Adında `glass` geçen öbür malzemeler (`mirror` hariç) saydam kalır.
4. `src/carsConfig.ts`: `CarConfig` ekle ve listenin **sonuna** koy. `model.forward` burnun baktığı eksendir. Ölçü tutmuyorsa `model.length` ver. Hangi sayı gerçek veri, hangisi tahmin, yorumda yaz.
5. Boya: `paint.materials` ve `paint.factory` şart. Boya dokuya gömülüyse `paint.baked`, dokudaki kırmızı yalnız maskeyse `paint.keyed`. Sticker yerleri `stickers`, far ve sinyal yerleri `lamps` içinde (sol yan, araç ekseni).
6. `src/audio/engineProfiles.ts`: aynı `id` ile profil yaz ve `ENGINE_PROFILES` içine ekle. Unutursan hata çıkmaz, araba sessizce Atmaca SLX sesiyle çalışır.
7. `index.html` içindeki "1 - 8" yazısını ve README'deki tabloları, tuşları ve atıfları güncelle.
8. Denetle: tekerlekler yere basıyor mu, rakip kopyaları boyanıyor mu, kokpit kamerası nerede (içi kötüyse `cockpit: null`), dışarıdan içi görünüyor mu, dört köşeden bakınca gerçek marka kalmış mı.

### Sürüşü ayarlamak

Önce `carsConfig.ts` içindeki sayıyı dene; `CarPhysics.ts` bütün arabaları birden etkiler. Bir arabayı düzeltirken ötekilerin değişmediğinden emin ol. Rakipler de aynı fiziği kullanır, yani tutunmayı değiştirmek yarışın zorluğunu da değiştirir.

| Şikâyet | Bak |
| --- | --- |
| Çok kolay ya da zor takla | `rollover.minG`, `hardG`, `lift`; toprağa girişte `trip.from`, `time`, `force` |
| Zangırdama az ya da çok | `shake.from`, `shake.full` |
| Son hız | `resistance.drag`, sonra vites oranları. Modelin tekeri gerçeğinden büyükse oranları değil `gearbox.final`'ı büyüt (Napoli Sprint, Yükçü 67) |
| Arkası çok kayıyor | `tyres.gripRear`, `powerSlide`, `steering.counterSteer` |
| Topraktaki sarsıntı | `CarPhysics.ts` başındaki `BUMP`, `TUG` |

### Zorluk ve rakipler

`src/race/Race.ts` içinde iki tablo var. `RACE.skills` beş ustalığı en iyiden başlayarak tutar; 0.95 üstü hata yaptırır. Hangi rakibe hangisinin düştüğünü her yarışta `drawForm` çeker, favori üst üste aynı çıkmaz. Grid hep ustalık sırasıdır: usta rakibi geriden başlatınca yavaşların arkasında kalıyor ve oyuncunun Normal'deki yeri denemede ortalama 3,7'den 2,6'ya iniyordu. `DIFFICULTIES` bunu üç seviyeye uyarlar:

- `skill`: en iyi rakibin ustalık çarpanı. `spread`: rakiplerin ona uzaklığının çarpanı; büyüdükçe sondakiler yavaşlar.
- `wait`: oyuncunun önündeki rakibin, fark 150 m'ye açılınca virajda kestiği pay. `chase`: arkadakinin eklediği pay.
- **Zor, zorluk seçeneği gelmeden önceki oyunun aynısıdır** (`skill` ve `spread` 1, ikisi de 0.06). Onu ölçü olarak sabit tut, kolaylığı öbür ikisinde ayarla.
- Yalnız ustalığı düşürmek işe yaramaz: öndeki beklemezse yarış ilk turda kopar. Yalnız bekletmek de yaramaz: beşi oyuncunun hemen önünde toplanır, yer hep sonunculuk olur.

Tur ancak ilk geçişte sayılır (`Racer.laps`), çizgiden geri çıkıp yeniden geçmek artırmaz. Oyuncunun turunun sayılması için pistin 8 bölümüne (`SECTORS`, ~300 m) sırayla, en az bir an yoldan (20 m'den yakın) girilmiş olmalı; atlanırsa `cut` açılır ve oyuncuya söylenir, çizgiden öyle geçilirse tur geri alınır (`voided`). R o zaman `kept` yerine, yoldan ayrıldığı noktaya koyar. Sıralama atlanan yolu saymaz (`reached`). Rakibe bu kural uygulanmaz: kazada savrulan da yarışı bitirsin. Rakip **sayısını** değiştirirsen "5 rakip" yazısı (`menu.ts`) ile arabalık yerler (`TyreEffects.ts` içinde `slots`, `Herds.ts` içinde `movers`, `CarLights.ts` içinde `CARS`) de değişmeli; yoksa fazla arabalar iz bırakmaz, inekler onları görmez, farları çizilmez. Yarışta 6, yolda 8 araba var.

### Yol modunu ayarlamak

`src/road/Trip.ts` başındaki sayılar:

- `TRAFFIC`: hangi modeller, hangi yönde, hangi hızla. Toplam 7'yi geçmesin: oyuncuyla birlikte 8 arabalık yerlerdir (iz, inekler, farlar).
- `SPACING.open` ve `BUNCHED`: karşıdan gelenlerin arasındaki boşluk, yani sollama fırsatı. Zorluğu asıl bu belirler. Gelen tek tek ve eşit aralıkla gelirse yavaş araba hiç sollanamıyor; o yüzden bir kısmı öbeklenir, araları açılır.
- `SPAWN`, `SPAWN_AIR`: arabaların belirdiği yer. Kısaltırsan göz önünde ortaya çıkarlar. Farlar `CarLights.ts` içindeki `FADE` ile yavaşça belirir; `HEAD.least` telefonda uzaktan görünmeyi sağlar, küçültme.

Araba geride kalınca silinmez, ileride yeni renkle yola konur. Rampalar bu modda `World.showRamps(false)` ile hem görüntüden hem çarpışmadan kalkar; mod bitince `clearRace()` geri koyar.

### Radyo

Kanallar `src/audio/Radio.ts` içinde `GENRES`'te. Kanal eklerken:

- Adres `https` olmalı ve kanalın kendi yayını olmalı; MP3 ya da AAC düz yayın her tarayıcıda çalar, `m3u8` Firefox'ta çalmaz.
- Tarayıcıda aç, gerçekten çaldığını gör. Her türde en az bir düz yayın kalsın.
- Oyun ticari olacaksa önce kanallardan izin ve yayın haklarına bak.

Yayını Web Audio'ya bağlama (`createMediaElementSource`): izin vermeyen kanal (CORS) sessiz kalır, iOS'ta `m3u8` de susar. iOS `volume` yazmayı da yok sayar ve değeri kısa süre doğruymuş gibi gösterir; `volumeWorks` bunu `playing` olayında ölçer, kesikler orada `muted` ile yapılır. Yayın yalnız `radio.allow(true)` iken çalar (sürüş var, ses açık, sekme önde); menü açılınca bağlantı da kapanır.

### Pisti değiştirmek

`CONTROL_POINTS` değişince korkuluk, bordür, viraj tabelaları ve arazi kendiliğinden uyar. Metreyle verilen yerler uymaz: start çizgisi, yol modunun varışı, ana düzlükteki rampa ve kavak sırası (`World.ts`), sürüler (`HERDS`). Arka düzlük `(0, 300)` noktasından bulunur.

### Ses

`npm run dev` ile `?sounds` panelini aç, ayarla, JSON'u kopyala, `engineProfiles.ts` içine yaz. Sonra konsolda `await game.verifyAudio()` çalıştır; `allPass` doğru olmalı. Profildeki `idleRpm` ve `limitRpm`, `carsConfig.ts` içindeki `idle` ve `limit` ile aynı kalmalı. Ses dosyası ekleme, radyo yayını dışında bütün sesler sentezlenir.

Zincir: motor ve efektler, ana kazanç, yankı (`createRoom`, bas girmez), EQ, limitleyici, yumuşak kırpma. Seviyeleri yükseltirsen tepe 1'i geçmesin; yankının payı `ROOM`, hırıltı `RASP`.

## Tuzaklar

- **Gölgelendirici yamaları.** `repaint.ts`, `flora.ts` ve `cowModel.ts`, Three.js'in kendi kodunda `#include <...>` satırlarını bulup değiştirir. Three.js sürümü yükselince bir satır kaybolursa hata çıkmaz, boya ya da rüzgâr sessizce durur. Yükseltmeden sonra gözle bak. Yamaya yeni bir dal eklersen `customProgramCacheKey` de ayrı olmalı.
- **Rastgelelik tohumlu.** Ağaç, ot ve inek yerleri `rng(tohum)` sırasına bağlı. Araya bir `r()` çağrısı eklemek sonrakilerin hepsini kaydırır; ağaçların çarpışması olduğu için sürüşü de etkiler.
- **`offroad` ve `kerbs`.** Araba nerede olduğunu bu çarpışma listelerinden anlar. Yeni bir toprak ya da bordür yüzeyi eklersen listeye de ekle.
- **Çarpışma ile görüntü.** Zemin, rampa ve kasislerde ikisi aynı veriden çıkar; birini ayrı değiştirme.
- **Bellek.** Kare döngüsünde nesne yaratmaktan kaçın, var olan geçici vektörleri kullan. Rapier gövdesini `dispose()` ile bırak.
- **Yükleme ekranı.** Çizimi ve yazısı `index.html` içinde, biçimi `style.css` başında. Yalnız `transform` oynat: modeller kurulurken sayfa donar, başka animasyon da donar.
- **Yollar.** Site `/anadol-drive/` altında durur. Kodda model yolunu `import.meta.env.BASE_URL` ile kur, `/models/...` diye yazma.
- **Geliştirme kodu.** `game` nesnesi ve `?sounds` paneli `import.meta.env.DEV` arkasında kalmalı. `?tempWheels` canlıda da çalışır.
- **Telefon.** Dokunmatik ekran `html.touch` sınıfıyla ayrılır, efekt sınırları `(pointer: coarse)` ile seçilir. Arayüz değişikliğini dik ve yatay ekranda da düşün. Vites tuşu olmadığı için dokunmatikte sürüş otomatik başlar.
- **iOS.** `touch.ts` basılı tuşları her olayda parmakların tam listesinden hesaplar; kalkan parmağı bildirmeyen iOS'ta fren takılı kalmasın diye. Gazdaki parmak öbür pedala ancak `GRAZE` kadar içine girince geçer, gazı bırakırken fren yanmasın. Tek tek basıldı/bırakıldı saymaya dönme.
- **Çözünürlük.** Kareler yavaşlarsa `pixelRatio` 0.75'e kadar düşer ve kendiliğinden geri çıkmaz.

## Bilinen eksikler

- Tabelaların çarpışması yok, yoldan çıkan araba içinden geçer.
- Oyun kolu desteği ve ikinci pist yok. Yol modu da aynı kapalı pistte sürer, gerçek bir A'dan B'ye yol değildir.
- Yol modunda bütün trafik tek motor sesi kullanır (`AudioEngine`, `rivals[0]`).
- Sekiz modelin hepsi (yaklaşık 15 MB) menüden önce iner.
- Depoda kod için bir `LICENSE` dosyası yok.

Birini düzeltirsen satırını buradan sil.

## Yazım biçimi

- 2 boşluk, tek tırnak, noktalı virgül. Biçimlendirici yok, çevredeki koda uy.
- Yorum neden öyle yapıldığını anlatır. Sayının birimini yaz: `// m`, `(s)`, `(rad)`.
- Ayarlanabilir sayılar dosyanın başında ya da `carsConfig.ts` içinde adıyla durur, kodun içine gömülmez.
- Ekrandaki yazılar kısa ve günlük Türkçe.
- Yeni bağımlılık eklemeden önce sor. Bu proje az paketle ve dışarıdan ses ya da doku almadan yürür.

## Dal, commit ve PR

- `main`'den dal aç: `feat/...`, `fix/...`, `docs/...`.
- Commit ve PR başlığı İngilizce, emir kipinde: "Add tyre smoke, dust and skid marks". Bir PR bir iş yapar ve squash ile merge edilir.
- PR açıklaması: önce ne vardı, şimdi ne var, nasıl yapıldı, ne denendi, **ne denenmedi**.
- PR açmadan önce `npm run build`. Oyuncunun gördüğü ya da bir geliştiricinin bildiği bir şey değiştiyse README ve bu dosya aynı PR'da güncellenir.
