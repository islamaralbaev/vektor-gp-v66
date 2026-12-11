/**
 * 10 teams: 9 fictional rivals + the player's own team ("Mening jamoam"). Names, countries, drivers and liveries
 * are invented; all 19 AI drivers have Uzbek names.
 * Stats are 0..100 and become physics multipliers in later phases.
 */
export interface Team {
  id: string;
  name: string;
  country: string;           // invented nation
  flag: [string, string, string]; // 3 horizontal stripes
  primary: string;
  secondary: string;
  accent: string;
  stats: { engine: number; aero: number; reliability: number };
  drivers: [string, string];
  /** English name when it differs (the player's team) */
  nameEn?: string;
}

/** The player's own team ("Mening jamoam" / "My Team"). */
export const MY_TEAM = 'mine';

export const TEAMS: Team[] = [
  { id: 'aurora', name: 'Aurora Dynamics', country: 'Norvalia', flag: ['#1b3c8c', '#ffffff', '#1b3c8c'], primary: '#1e4fd8', secondary: '#0d1b3e', accent: '#7fd3ff', stats: { engine: 90, aero: 92, reliability: 88 }, drivers: ['Sardor Raximov', 'Bekzod Yusupov'] },
  { id: 'vulcan', name: 'Vulcan Forge Racing', country: 'Ardesh', flag: ['#c0392b', '#f1c40f', '#c0392b'], primary: '#d4231c', secondary: '#1a1a1a', accent: '#ffd000', stats: { engine: 94, aero: 86, reliability: 84 }, drivers: ['Otabek Nazarov', 'Dilshod Karimov'] },
  { id: 'zephyr', name: 'Zephyr GP', country: 'Kaldora', flag: ['#16a085', '#ffffff', '#2c3e50'], primary: '#00b39b', secondary: '#0b2b2a', accent: '#d7fff7', stats: { engine: 88, aero: 90, reliability: 90 }, drivers: ['Javohir Ergashev', 'Sherzod Aliyev'] },
  { id: 'sable', name: 'Sable Motorsport', country: 'Ostrevia', flag: ['#222222', '#d35400', '#222222'], primary: '#202227', secondary: '#ff7a00', accent: '#ffffff', stats: { engine: 86, aero: 85, reliability: 92 }, drivers: ['Farrux Qodirov', 'Ulug‘bek Salimov'] },
  { id: 'helix', name: 'Helix Velocity', country: 'Tarsimo', flag: ['#8e44ad', '#ecf0f1', '#8e44ad'], primary: '#7b2ff7', secondary: '#16082e', accent: '#ff4fd8', stats: { engine: 84, aero: 87, reliability: 85 }, drivers: ['Asilbek Mirzayev', 'Temur Abdullayev'] },
  { id: 'granite', name: 'Granite Peak Racing', country: 'Bergholm', flag: ['#7f8c8d', '#27ae60', '#7f8c8d'], primary: '#5a6470', secondary: '#c8d0d8', accent: '#34e07a', stats: { engine: 82, aero: 82, reliability: 89 }, drivers: ['Behruz Xolmatov', 'Shohruh Sultonov'] },
  { id: 'solaris', name: 'Solaris Racing Team', country: 'Qazor', flag: ['#f39c12', '#ffffff', '#16a085'], primary: '#ffb300', secondary: '#2a1d00', accent: '#ff3b30', stats: { engine: 80, aero: 79, reliability: 86 }, drivers: ['Islom Rahimov', 'Akmal Usmonov'] },
  { id: 'nimbus', name: 'Nimbus Works', country: 'Lumeria', flag: ['#3498db', '#ecf0f1', '#3498db'], primary: '#e8eef5', secondary: '#1679ff', accent: '#0a0f1a', stats: { engine: 77, aero: 80, reliability: 82 }, drivers: ['Nodir Ismoilov', 'Rustam Qosimov'] },
  { id: 'koi', name: 'Koi Speed Lab', country: 'Shiranai', flag: ['#e74c3c', '#ffffff', '#e74c3c'], primary: '#ff5a5f', secondary: '#fff4e6', accent: '#111111', stats: { engine: 75, aero: 76, reliability: 80 }, drivers: ['Zafar Hamidov', 'Doniyor Murodov'] },
  // the player's own team: driver 1 is the player (the profile name), driver 2 the AI teammate; the first seat's
  // name here is only used when nobody from the player's side drives it (multiplayer AI fill-ins)
  { id: 'mine', name: 'Mening jamoam', nameEn: 'My Team', country: 'O‘zbekiston', flag: ['#1eb53a', '#ffffff', '#0099b5'], primary: '#1aa3b8', secondary: '#1d3c8f', accent: '#ffffff', stats: { engine: 72, aero: 73, reliability: 78 }, drivers: ['Sanjar Olimov', 'Jasur Toshmatov'] },
];

export const getTeam = (id: string) => TEAMS.find((t) => t.id === id) ?? TEAMS.find((t) => t.id === MY_TEAM)!;

/** Team name in the UI language. */
export const teamName = (t: Team, lang: string) => (lang === 'en' && t.nameEn ? t.nameEn : t.name);
