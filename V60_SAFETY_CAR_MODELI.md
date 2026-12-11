# VEKTOR GP v60 — yangi Safety car modeli

Versiya **2.5-v60**, **versionCode 16**. Promptda versionCode 15 deyilgan edi, lekin 15 v59.1 da ishlatilgan.
Android eski versiya ustidan faqat kattaroq versionCode bilan o'rnatadi, shuning uchun 16 qo'yildi. APK avvalgi kalit
bilan imzolangan (v2 + v3 imzo tekshirildi).

Model: "2021 | Aston Martin Vantage F1 Safety Car" — kevin, CC-BY-4.0. O'zgartirishlar: brend belgilari olib
tashlangan, Vektor GP rang sxemasi, soddalashtirilgan LOD lar. Bu yozuv Mualliflar ekranida va README da bor. O'yinning
o'zida mashina faqat **"Safety car"** deb ataladi.

## 1. Model qanday tayyorlandi

Manba fayl o'zgartirilmagan holda `scripts/src-models/safety_car_source.glb` da turibdi. O'yinga tushadigan fayllarni
`npm run model:safety-car` (`scripts/build-safety-car.mjs`, gltf-transform + meshoptimizer + Draco + sharp) yasaydi.

| | Manba | LOD0 (< 40 m) | LOD1 (40–120 m) | LOD2 (> 120 m) |
|---|---|---|---|---|
| Hajm | 8,4 MB | 253 KB | 112 KB | 39 KB |
| Uchburchak | 232 405 | 40 838 | 11 962 | 3 134 |
| Mesh / material | 86 / 61 | 23 / 17 | 12 / 9 | 9 / 9 |
| Tekstura | 17 ta, 1024–2048 px PNG | 4 ta, ≤ 512 px WebP | 1 ta, 256 px WebP | 1 ta, 128 px WebP |
| O'yinda draw call | — | 25 | 14 | 10 |

Uchala LOD birga **404 KB** (har biri 2 MB chegaradan ancha kichik).

**Yuklanish vaqti** brauzerda o'lchandi (GLTFLoader, Draco, birinchi kadrgacha; dasturiy WebGL, 3 o'lchovning
eng yaxshisi):

| | Yuklash + parse | Birinchi kadr |
|---|---|---|
| Manba GLB (8,4 MB) | 471 ms | 169 ms |
| Uchala LOD birga | 204 ms | 45 ms |
| Faqat LOD0 | 109 ms | 19 ms |

Model poyga yuklanganda fonda yuklanadi. U tayyor bo'lguncha (yoki yuklanmasa) eski qutili model chiziladi, shuning
uchun poyga kutib qolmaydi.

**Nimalar olib tashlandi:**
- **Brend:** `badges`, `emblems`, `Object_52` (badge), `number_plate`, `rear_wing_logo_strip`, 4 ta `centre_cap`
  (ularning teksturasida logo bor edi). Burun va yukxona qopqog'idagi qanotli nishonlar kuzov meshlarining ichida
  alohida bo'lak sifatida modellangan ekan: 1 090 uchburchak qirqib tashlandi. Chiroq atlasidagi kichik belgi
  bo'yab yopildi.
- **Ko'rinmaydigan qismlar:** salon, dvigatel bo'limi, kamarlar, gilam, panel, displeylar, osma, pastki qism.
  Oynalar qora tonlangan, shaffof emas, shuning uchun bo'sh salon ko'rinmaydi.

**Rang sxemasi:**
- Kuzov — marvarid-kumush `#d6dbe1`; ikkinchi ton grafit `#2a2f38`.
- Yon chiziq (oldin `side_stripe_lime`, yashil) Vektor qizili `#ff3b2f` ga o'zgardi.
- Eshiklarda **"SAFETY CAR"** yozuvi va qizil chiziq bor. Ular canvas tekstura bilan chizilib, kuzov shakliga
  decal qilib yopishtirilgan.

**LOD lar:**
- LOD0 da kuzov bo'yog'i uchburchaklarning katta qismini saqlab qoladi. Kapot silliq chiqadi, oldingi versiyada
  bo'rtiq bo'lib qolgan edi.
- LOD1 va LOD2 kichik qora detallarni bitta materialga birlashtiradi.

## 2. Brend tekshiruvi — tayyor modeldagi hamma nom

`npm run test:sc-model` har bir nomni maker nomlariga qarab tekshiradi: aston, martin, vantage, AM, F1, badge,
emblem, logo, plate. Shunday nom qolsa, build ham, test ham xato beradi. To'liq ro'yxat
`scripts/src-models/safety_car_build.json` da.

| | Nomlar |
|---|---|
| LOD0 meshlar | sc_carbon, sc_paint_dark, sc_lens, sc_grille, sc_trim, sc_chrome, sc_window, sc_paint, sc_tail, sc_bar, sc_lamp_glass, sc_stripe, sc_disc, sc_lights, sc_lamp, sc_wheel_FL/FR/RL/RR_tyre, sc_wheel_FL/FR/RL/RR_rim |
| LOD0 materiallar | sc_paint, sc_paint_dark, sc_stripe, sc_carbon, sc_trim, sc_grille, sc_chrome, sc_window, sc_lens, sc_lights, sc_tail, sc_disc, sc_lamp, sc_lamp_glass, sc_bar, sc_tyre, sc_rim |
| LOD0 teksturalar | sc_carbon_tex 256², sc_grille_tex 512², sc_lights_tex 512², sc_disc_tex 512² (hammasi WebP) |
| LOD0 tugunlar | yuqoridagi meshlar + sc_wheel_FL, sc_wheel_FR, sc_wheel_RL, sc_wheel_RR, sc_root |
| LOD1 meshlar / materiallar | sc_trim, sc_paint_dark, sc_paint, sc_window, sc_tail, sc_lamp, sc_stripe, sc_lights, sc_wheel_XX_tyre ×4 / 9 ta sc_* material |
| LOD1 tekstura | sc_lights_tex 256² WebP |
| LOD2 meshlar / materiallar | sc_trim, sc_paint_dark, sc_paint, sc_window, sc_tail, sc_lamp, sc_stripe, sc_lights, sc_tyre / 9 ta sc_* material |
| LOD2 tekstura | sc_lights_tex 128² WebP |
| O'yinda qo'shiladi | sc_lamp_L, sc_lamp_R (chiroq paneli ikki yarmi), sc_lettering ("SAFETY CAR" yozuvi) |

Qolgan teksturalarni ko'zdan kechirdim:
- karbon naqshi, panjara, tormoz diski — logo yo'q;
- chiroq atlasidagi bitta kichik belgi bo'yab yopildi.

## 3. O'yinda

Kod `src/game/safetyCarModel.ts` va `RaceControlFX.tsx` ichidagi `SafetyCarModel` da.

- **Qachon qaysi model:** Medium va High da 3D model ishlatiladi. Low grafikada yoki model yuklanmasa, eski qutili
  model chiziladi. U endi material bo'yicha birlashtirilgan: 24 mesh o'rniga 11 draw call.
- **Holat:** SC ning o'z interpolyatsiya qilingan holatidan olinadi (v59.1). Pitch yo'l qiyaligidan, tormoz va
  tezlanishdan hisoblanadi. Roll trassa qiyaligi (banking) va burilishdagi kuzov og'ishidan hisoblanadi. G'ildirak
  pastki nuqtasi asfaltda turadi (y = 0).
- **G'ildiraklar:** tezlik bilan aylanadi. Old g'ildiraklar burilish tezligiga qarab buriladi:
  atan(baza × yaw rate / v).
- **Chiroq paneli:**
  - SC trassada bo'lganda chap va o'ng yarmi navbatma-navbat sariq yonadi;
  - "SC bu aylana pitga kiradi" paytida o'chadi;
  - tunda Medium va High da tepasida kichik sariq nuqtali yorug'lik bor. Bu yorug'lik butun tungi poyga davomida
    sahnada turadi, SC chiqmaganda quvvati 0 bo'ladi. Shunday qilinmasa, SC chiqqanda hamma materiallar qayta
    kompilyatsiya bo'lib, o'yin bir zum qotib qolardi.
- **Old va orqa chiroqlar:** tunda yonadi. Kunduzi orqa chiroqlar xira yonadi.
- **LOD:** kameragacha 40 m dan yaqin bo'lsa LOD0, 120 m gacha LOD1, undan uzoqda LOD2.
- **Mantiq o'zgarmagan:** pitdan chiqish, trassaga qo'shilish va pitga kirish avvalgidek. Faqat ko'rinish
  almashdi.

## 4. Draw call va uchburchaklar (SC ning o'zi, alohida chizib aniq o'lchangan)

| | Draw call | Uchburchak | Soya chizadigan mesh |
|---|---|---|---|
| v59 eski protsedurali model | 24 | ~650 | 24 |
| v60 qutili model (Low / zaxira) | **11** | 652 | 11 |
| v60 LOD0, Medium | 25 | 42 429 | 0 |
| v60 LOD0, High | 25 | 42 429 | **7** (kuzov, oyna, shinalar) |
| v60 LOD1 | **14** | 12 459 | 0 |
| v60 LOD2 | **10** | 3 134 | 0 |

Low grafikada SC **11 draw call** qo'shadi (talab: ≤ 20).

Optimallashtirish o'tishida:
- LOD1 25 calldan 14 ga tushdi;
- High da soya chizadigan meshlar 25 tadan 7 taga tushdi;
- qutili model 24 calldan 11 ga tushdi.

Butun kadr bo'yicha o'lchov (SC ko'rinib turgan kadr, Chorsu, Medium, simulyatsiya to'xtatilgan) taxminiy, chunki
kadrdan kadrga ±10 call tebranadi:
- model ko'rinmaganda ~358 call;
- LOD0 bilan ~388 call;
- uzoqda (LOD2) farq 10 calldan oshmaydi.

## 5. Skrinshotlar (`docs/v60/`)

| Fayl | Nima ko'rsatadi |
|---|---|
| chorsu-1-sc-chiqishi.png | SC pitdan chiqdi; chiroq paneli sariq yonmoqda |
| chorsu-2-sc-orqasidagi-navbat.png, oydin-tun-2-… | SC va orqasida yig'ilgan navbat (10 mashina SC ortida) |
| chorsu-6-tv-kamera-safety-car.png, oydin-tun-6-… | Kuzatish rejimi, "Safety car" tugmasi, TV kamera |
| oydin-tun-1/3/4/5 | Oydin ko'rfaz tunda: chiroq paneli tom va yo'lni yoritadi, old va orqa chiroqlar yongan |
| chorsu-3-yaqin-korinish.png | Yaqindan (LOD0): yozuv, g'ildiraklar, panel |
| chorsu-4-orqadan-kokpit-balandligi.png | Orqadagi mashinaning kokpit balandligidan ko'rinish |
| chorsu-5-uzoqdan-lod2.png | Uzoqdan (LOD2, ~150 m) |
| chorsu-7-low-grafika.png | Low grafika: qutili zaxira model |

## 6. Testlar

| Test | Natija |
|---|---|
| test:sc-model (yangi: hajm, uchburchak, nomlarda brend, teksturalar, tugunlar, yerda turishi) | 38/38 OK |
| rc-test: sariq / VSC / SC × 9 trassa (uzatma cheklovi bilan) | 162/162 OK |
| test:v59 | OK |
| test:session, test:race, test:physics-v2, test:controls | OK |
| test:pit, test:start, test:stands, test:terrain | OK |
| TypeScript (tsc --noEmit) | xatosiz |
| APK: aapt2 badging | uz.vektorgp.game, versionCode 16, versionName 2.5-v60 |
| APK imzosi | v2 va v3 verified (avvalgi kalit) |

Alp Halqasi o'zgartirilmadi. U faqat rc-testda tekshirildi.

## 7. Bilib qo'yish kerak

- LOD1 va LOD2 kuchli soddalashtirilgan. 120 m dan uzoqda old oyna atrofida bir-ikkita kichik teshik ko'rinishi
  mumkin, lekin u masofada mashina bir necha piksel xolos.
- Fara nuri yo'lni yoritmaydi: chiroqlar faqat o'zi yonadi. Yo'lni chiroq paneli yoritadi. Fara uchun alohida
  spot yorug'lik qo'shsam, o'yin sekinlashadi.
- Mualliflar ekranida manba havolasi umumiy Sketchfab sahifasiga qo'yilgan. Modelning aniq sahifa manzili menda
  yo'q, shuni yuborsangiz to'g'rilab qo'yaman.
