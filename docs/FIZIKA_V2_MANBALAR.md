# Fizika v2 — manbalar va litsenziyalar

Fizika v2 kodi `src/physics/v2/` papkasida va `src/physics/carPhysics.ts` ichidagi `LEVEL.model === 2` blokida.
Sozlamalarda: **Fizika darajasi → v2 (yangi)**.

## Repolar (LICENSE fayllari 2026-11-29 da tekshirildi)

| Repo | Litsenziya | Nima olindi |
|---|---|---|
| [loganoz/fastest-lap](https://github.com/loganoz/fastest-lap) | MIT (© 2021 Juan Manzanero) | **Kod ko‘chirildi**: `Pacejka_simple_model` (kombinatsiyalangan slip, `src/core/tire/tire_pacejka.hpp`) → `src/physics/v2/tyreMF.ts` `simpleCombined()`. **Ma’lumot**: Limebeer 2014 F1 balon cho‘qqi qiymatlari (κmax 0.11→0.10, αmax 9°→8°, 2000→6000 N). Litsenziya matni: `licenses/fastest-lap-MIT.txt` |
| [pzimbrod/apexsim](https://github.com/pzimbrod/apexsim) | Apache-2.0 | O‘rganildi (Pacejka yon kuchi + yuklamaga sezgirlik tuzilishi). Kod ko‘chirilmadi. Matn: `licenses/apexsim-Apache-2.0.txt` |
| [TUMFTM/Open-Car-Dynamics](https://github.com/TUMFTM/Open-Car-Dynamics) | Apache-2.0 | O‘rganildi (ikki izli model, g‘ildirak aylanishi holatlari). Kod ko‘chirilmadi |
| [TUMFTM/laptime-simulation](https://github.com/TUMFTM/laptime-simulation) | LGPL-3.0 | Faqat ilhom manbai — LGPL bo‘lgani uchun kod ko‘chirilmadi |

## Kitob, maqola, reglament

- H. B. Pacejka, *Tire and Vehicle Dynamics* — Magic Formula: `F = D·sin(C·atan(B·x − E·(B·x − atan(B·x))))`.
- A. J. Tremlett, D. J. N. Limebeer, “Optimal tyre usage for a formula one car”, *Vehicle System Dynamics* 54(10), 2016 —
  balon harorati / yeyilishi g‘oyalari (o‘yindagi harorat modeli `src/data/tyres.ts` da qoladi).
- FIA 2026 Formula 1 Technical Regulations, Section C, Issue 17 (2026-04-28) — massa, o‘lchamlar, tormoz disklari, ERS.
- Ochiq matbuot (FIA, F1, Pirelli, Brembo, 2024–2026): 768 kg; baza 3400 mm; kenglik 1900 mm; balonlar oldda 25 mm,
  orqada 30 mm torroq; MGU-K 350 kW; aylanada ≈ 8.5 MJ yig‘ish; prijim −30 %, qarshilik −55 %; old disk 325–345 mm,
  orqa 260–280 mm; old — gidravlik, orqa — brake-by-wire.

## Parametrlar va ularning manbai

| Parametr | Qiymat | Manba |
|---|---|---|
| Massa (haydovchi + nominal balon) | 768 kg (+ yoqilg‘i) | FIA / matbuot |
| Baza / kenglik | 3.40 m / 1.90 m | FIA C |
| G‘ildirak radiusi | 0.3475 m old, 0.345 m orqa | 18″ disk, 2026 balonlar (taxmin) |
| ICE + MGU-K | ≈ 380–400 kW + 350 kW | matbuot |
| Batareya / yig‘ish | 4 MJ / 525 kW tormozda | o‘yin qiymati (≈ 8–9 MJ aylanada) |
| Prijim / qarshilik (clA / cdA) | 3.74 / 0.86 | taxmin (2025 dan −30 % / −55 % g‘oyasi) |
| G‘ildirak inersiyasi | 1.1 (old) / 1.25 (orqa) kg·m² | taxmin |
| Dvigatel inersiyasi | 0.032 kg·m² (× uzatma²) | taxmin |
| Balon cho‘qqi slip | κ 0.11→0.10, α 9°→8° (orqa ×0.92) | fastest-lap (Limebeer 2014) / orqa — taxmin |
| Balon shakli Q | 1.6 | taxmin (bazada 1.9) |
| μ bo‘ylama / yon | tormozda ×1.30, tortishda ×0.81 (o‘yin μ dan) | taxmin, 2026 tormoz va 0–100 / 0–200 maqsadlariga moslangan |
| Tormoz balansi | 58 % old (sozlamada 50–64) | o‘yin, F1 odatiy 55–60 % |
| ABS / TC maqsadi | ρ ≤ 1.0 (ABS), 0.75 (TC to‘liq), 0.85 (TC o‘rta) | taxmin |
| Diff | preload 60 N·m + lock × |T| (sozlama) | taxmin |
| Sub-qadam | 8 × 1/60 s, g‘ildirak tezligi implicit Euler | — |

## Nima o‘zimiz yozildi

G‘ildirak aylanishi (4 holat, implicit Euler, Fx slip bo‘yicha chiziqlashtirilgan), LSD diff, brake-by-wire (orqa kaliperlar
motor tormoziga joy beradi), slip bo‘yicha ABS va TC (kombinatsiyalangan slip ichida), past tezlikda kinematik modelga o‘tish,
v1 bilan bir xil interfeys (`driveCar`, `CarState`) — HUD, AI, multiplayer, replay o‘zgarmagan holda ishlaydi.
