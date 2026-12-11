/** Third-party assets and libraries used by the game (shown on the Credits screen). */
export const MODEL_CREDIT = {
  title: 'NEW F1 CAR 2026 redesign',
  author: 'Abu Saif',
  authorUrl: 'https://sketchfab.com/abuhossain844',
  source: 'https://sketchfab.com/3d-models/new-f1-car-2026-redesign-1a8f78437e554d638959f59b9ba1eadc',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};

/** 3D model the "Oydin ko‘rfaz 2026" landmarks (buildings, wheel, bay) are taken from. */
export const TRACK_MODEL_CREDIT = {
  title: 'Marina Bay street circuit',
  author: 'Dave Bored',
  authorUrl: 'https://sketchfab.com/Tyler_Dave',
  source: 'https://sketchfab.com/Tyler_Dave',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};

/** v60: the Safety car model (built by scripts/build-safety-car.mjs; the source file's own title is kept only here) */
export const SC_MODEL_CREDIT = {
  title: '2021 | Aston Martin Vantage F1 Safety Car',
  author: 'kevin',
  source: 'https://sketchfab.com',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
};

export const LIBRARIES: { name: string; license: string; url: string }[] = [
  { name: 'React', license: 'MIT', url: 'https://react.dev' },
  { name: 'three.js', license: 'MIT', url: 'https://threejs.org' },
  { name: '@react-three/fiber, @react-three/drei', license: 'MIT', url: 'https://github.com/pmndrs' },
  { name: 'Zustand', license: 'MIT', url: 'https://github.com/pmndrs/zustand' },
  { name: 'Draco 3D decoder (Google)', license: 'Apache-2.0', url: 'https://google.github.io/draco/' },
  { name: 'glTF-Transform, meshoptimizer', license: 'MIT', url: 'https://gltf-transform.dev' },
  { name: 'Saira fonts (Fontsource)', license: 'SIL OFL 1.1', url: 'https://fonts.google.com/specimen/Saira' },
  { name: 'Capacitor (Android app), keep-awake plugin', license: 'MIT', url: 'https://capacitorjs.com' },
];

/** Fizika v2: code ported (with its licence) and sources studied (docs/FIZIKA_V2_MANBALAR.md). */
export const PHYSICS_CREDITS: { name: string; author: string; license: string; url: string; use: string }[] = [
  { name: 'fastest-lap', author: 'Juan Manzanero', license: 'MIT', url: 'https://github.com/loganoz/fastest-lap', use: 'Kombinatsiyalangan slip balon modeli ("simple Pacejka") TypeScript ga ko‘chirildi; F1 balon cho‘qqi qiymatlari (Limebeer 2014)' },
  { name: 'apexsim', author: 'pzimbrod', license: 'Apache-2.0', url: 'https://github.com/pzimbrod/apexsim', use: 'O‘rganildi: Pacejka yon kuch, yuklamaga sezgirlik (kod ko‘chirilmadi)' },
  { name: 'Open Car Dynamics', author: 'TUM FTM', license: 'Apache-2.0', url: 'https://github.com/TUMFTM/Open-Car-Dynamics', use: 'O‘rganildi: ikki izli model tuzilishi, g‘ildirak aylanishi holati (kod ko‘chirilmadi)' },
  { name: 'laptime-simulation', author: 'TUM FTM', license: 'LGPL-3.0', url: 'https://github.com/TUMFTM/laptime-simulation', use: 'Faqat ilhom manbai (LGPL: kod ko‘chirilmadi)' },
  { name: 'Tire and Vehicle Dynamics (Magic Formula)', author: 'H. B. Pacejka', license: 'kitob', url: 'https://en.wikipedia.org/wiki/Hans_B._Pacejka', use: 'Magic Formula tenglamalari' },
  { name: 'Optimal tyre usage for a formula one car', author: 'A. J. Tremlett, D. J. N. Limebeer', license: 'maqola (VSD 54(10), 2016)', url: 'https://github.com/loganoz/fastest-lap', use: 'Balon harorati / yeyilishi g‘oyalari' },
  { name: 'FIA 2026 Formula 1 Technical Regulations, Section C (Issue 17)', author: 'FIA', license: 'reglament', url: 'https://www.fia.com', use: 'Massa, o‘lchamlar, tormoz disklari, ERS' },
];
