/**
 * Bolid 2026 v2 — catalogue of the car's 65 systems (info cards in the garage "Ichki tuzilish" view).
 * Every interior node carries one of these as userData: { id, nameEn, nameUz, functionUz, group }.
 */
export type InteriorGroup = 'front' | 'cockpit' | 'electronics' | 'powerunit' | 'cooling' | 'transmission' | 'rear' | 'braking' | 'wheels' | 'aero';

export const GROUPS: { id: InteriorGroup; nameUz: string; nameEn: string }[] = [
  { id: 'front', nameUz: 'Old qism', nameEn: 'Front section' },
  { id: 'cockpit', nameUz: 'Kokpit', nameEn: 'Cockpit' },
  { id: 'electronics', nameUz: 'Elektronika', nameEn: 'Electronics' },
  { id: 'powerunit', nameUz: 'Power Unit', nameEn: 'Power unit' },
  { id: 'cooling', nameUz: 'Sovitish', nameEn: 'Cooling' },
  { id: 'transmission', nameUz: 'Transmissiya', nameEn: 'Transmission' },
  { id: 'rear', nameUz: 'Orqa qism', nameEn: 'Rear section' },
  { id: 'braking', nameUz: 'Tormozlar', nameEn: 'Braking' },
  { id: 'wheels', nameUz: 'G‘ildiraklar', nameEn: 'Wheels' },
  { id: 'aero', nameUz: 'Aero', nameEn: 'Aero & extras' },
];

export interface PartInfo { id: number; group: InteriorGroup; nameEn: string; nameUz: string; functionUz: string }

const P = (id: number, group: InteriorGroup, nameEn: string, nameUz: string, functionUz: string): PartInfo => ({ id, group, nameEn, nameUz, functionUz });

export const PARTS: PartInfo[] = [
  P(1, 'front', 'Front Wing', 'Old qanot', 'Old tomondagi havo oqimini boshqaradi va downforce hosil qiladi.'),
  P(2, 'front', 'Nose Cone', 'Burun qismi', 'Bolidning oldingi burun qismi. Zarba energiyasini yutishga mo‘ljallangan.'),
  P(3, 'front', 'Front Impact Structure', 'Old zarba strukturasi', 'Old tomondan to‘qnashuvda zarbani yutadi.'),
  P(4, 'front', 'Front Suspension', 'Old osma', 'Old g‘ildiraklarning harakatini va kuzov barqarorligini boshqaradi.'),
  P(5, 'front', 'Steering Rack', 'Rul reykasi', 'Ruldan kelgan harakatni g‘ildiraklarga uzatadi.'),
  P(6, 'front', 'Steering Arms', 'Rul tortqilari', 'Rul mexanizmini g‘ildiraklar bilan bog‘laydi.'),
  P(7, 'front', 'Brake Ducts', 'Tormoz havo kanallari', 'Tormoz tizimiga sovituvchi havo olib keladi.'),
  P(8, 'cockpit', 'Monocoque / Survival Cell', 'Monokok / xavfsizlik kapsulasi', 'Haydovchini himoya qiluvchi asosiy uglerod tolali korpus.'),
  P(9, 'cockpit', 'Halo', 'Halo', 'Haydovchining boshini katta jismlardan himoya qiladi.'),
  P(10, 'cockpit', 'Steering Wheel', 'Rul', 'Rul, displey va boshqaruv tugmalari joylashgan.'),
  P(11, 'cockpit', 'Pedals', 'Pedallar', 'Gaz va tormozni boshqaradi.'),
  P(12, 'cockpit', 'Seat', 'O‘rindiq', 'Haydovchi o‘rindig‘i.'),
  P(13, 'cockpit', 'Seat Belts', 'Xavfsizlik kamarlari', 'Haydovchini o‘rindiqqa mahkamlaydi.'),
  P(14, 'cockpit', 'Fire Extinguisher System', 'O‘t o‘chirish tizimi', 'Yong‘in sodir bo‘lganda o‘t o‘chirish tizimini ishga tushiradi.'),
  P(15, 'cockpit', 'Driver Display', 'Haydovchi displeyi', 'Tezlik, uzatma, energiya va boshqa ma’lumotlarni ko‘rsatadi.'),
  P(16, 'electronics', 'ECU', 'ECU (boshqaruv bloki)', 'Bolidning asosiy elektron boshqaruv bloki.'),
  P(17, 'electronics', 'Sensors', 'Sensorlar', 'Harorat, bosim, tezlik, vibratsiya va boshqa parametrlarni o‘lchaydi.'),
  P(18, 'electronics', 'Telemetry System', 'Telemetriya tizimi', 'Bolid ma’lumotlarini jamoaga uzatadi.'),
  P(19, 'electronics', 'Wiring Loom', 'Simlar to‘plami', 'Elektron qismlarni o‘zaro bog‘laydi.'),
  P(20, 'electronics', 'Radio System', 'Radio tizimi', 'Haydovchi va muhandislar o‘rtasidagi aloqa.'),
  P(21, 'electronics', 'Data Acquisition System', 'Ma’lumot yig‘ish tizimi', 'Bolid ishlashiga oid ma’lumotlarni yig‘adi va qayd etadi.'),
  P(22, 'powerunit', 'ICE (Internal Combustion Engine)', 'Ichki yonuv dvigateli', '1.6 litrli V6 ichki yonuv dvigateli.'),
  P(23, 'powerunit', 'Turbocharger', 'Turbokompressor', 'Dvigatelga kiradigan havoni siqadi.'),
  P(24, 'powerunit', 'MGU-K', 'MGU-K', 'Tormozlanish va boshqa rejimlarda energiyani elektr energiyasiga aylantirish hamda g‘ildiraklarga elektr quvvat uzatish vazifasini bajaradi.'),
  P(25, 'powerunit', 'Energy Store (Battery)', 'Energiya to‘plagich (batareya)', 'Elektr energiyasini saqlaydi.'),
  P(26, 'powerunit', 'Control Electronics', 'Boshqaruv elektronikasi', 'Elektr energiyasi oqimini boshqaradi.'),
  P(27, 'powerunit', 'Exhaust System', 'Chiqindi gaz tizimi', 'Yonishdan hosil bo‘lgan gazlarni chiqaradi.'),
  P(28, 'powerunit', 'Fuel System', 'Yoqilg‘i tizimi', 'Yoqilg‘ini dvigatelga yetkazadi.'),
  P(29, 'powerunit', 'Oil System', 'Moy tizimi', 'Dvigatel qismlarini moylaydi.'),
  P(30, 'powerunit', 'Cooling System', 'Sovitish tizimi', 'Dvigatel va boshqa komponentlarning haroratini nazorat qiladi.'),
  P(31, 'cooling', 'Radiators', 'Radiatorlar', 'Sovituvchi suyuqlik haroratini pasaytiradi.'),
  P(32, 'cooling', 'Oil Cooler', 'Moy sovitgich', 'Dvigatel moyini sovitadi.'),
  P(33, 'cooling', 'Water Pump', 'Suv nasosi', 'Sovituvchi suyuqlikni aylantiradi.'),
  P(34, 'cooling', 'Cooling Pipes', 'Sovitish quvurlari', 'Sovituvchi suyuqlikni kerakli qismlarga yetkazadi.'),
  P(35, 'cooling', 'Air Intake', 'Havo olgich', 'Tashqi havoni sovitish tizimlariga olib kiradi.'),
  P(36, 'cooling', 'Heat Exchanger', 'Issiqlik almashtirgich', 'Turli tizimlar o‘rtasida issiqlik almashinuvini ta’minlaydi.'),
  P(37, 'transmission', 'Gearbox', 'Uzatmalar qutisi', 'Uzatmalar qutisi.'),
  P(38, 'transmission', 'Gear Sets', 'Uzatma juftlari', 'Tezlik va aylanish momentini uzatadi.'),
  P(39, 'transmission', 'Clutch', 'Ilashish mufta', 'Dvigatel va transmissiya orasidagi uzatishni vaqtincha uzadi yoki ulaydi.'),
  P(40, 'transmission', 'Differential', 'Differensial', 'Burilishda chap va o‘ng g‘ildiraklarning turli tezlikda aylanishiga imkon beradi.'),
  P(41, 'transmission', 'Driveshafts', 'Yetakchi vallar', 'Aylanish momentini g‘ildiraklarga yetkazadi.'),
  P(42, 'transmission', 'Gearbox Actuators', 'Uzatma aktuatorlari', 'Uzatmalar almashinishini boshqaradi.'),
  P(43, 'rear', 'Rear Wing', 'Orqa qanot', 'Orqa aerodinamik kuchni boshqaradi.'),
  P(44, 'rear', 'Rear Suspension', 'Orqa osma', 'Orqa g‘ildiraklarning harakatini boshqaradi.'),
  P(45, 'rear', 'Rear Brake System', 'Orqa tormoz tizimi', 'Orqa g‘ildiraklarni tormozlaydi.'),
  P(46, 'rear', 'Brake-by-Wire', 'Brake-by-Wire', 'Orqa tormoz kuchini elektron boshqarishga yordam beradi.'),
  P(47, 'rear', 'Diffuser', 'Diffuzor', 'Bolid ostidagi havo oqimini tezlashtirib, aerodinamik bosimni boshqaradi.'),
  P(48, 'rear', 'Exhaust Outlet', 'Chiqindi gaz chiqishi', 'Chiqindi gazlarni tashqariga chiqaradi.'),
  P(49, 'rear', 'Rear Crash Structure', 'Orqa zarba strukturasi', 'Orqa tomondan zarbada energiyani yutadi.'),
  P(50, 'braking', 'Brake Disc', 'Tormoz diski', 'Tormozlanish vaqtida ishqalanish yuzasini hosil qiladi.'),
  P(51, 'braking', 'Brake Caliper', 'Tormoz supporti', 'Kolodkalarni diskka siqadi.'),
  P(52, 'braking', 'Brake Pads', 'Tormoz kolodkalari', 'Diskka ishqalanib, avtomobilni sekinlashtiradi.'),
  P(53, 'braking', 'Brake Lines', 'Tormoz quvurlari', 'Tormoz bosimini uzatadi.'),
  P(54, 'braking', 'Brake Master Cylinder', 'Bosh tormoz silindri', 'Haydovchi pedalidagi kuchni gidravlik bosimga aylantiradi.'),
  P(55, 'wheels', 'Tyres', 'Shinalar', 'Yo‘l bilan ilashishni ta’minlaydi.'),
  P(56, 'wheels', 'Wheel Rim', 'G‘ildirak diski', 'Shinaning metall asosiy qismi.'),
  P(57, 'wheels', 'Wheel Hub', 'G‘ildirak gupchagi', 'G‘ildirakni bolidga biriktiradi.'),
  P(58, 'wheels', 'Wheel Nut', 'G‘ildirak gaykasi', 'G‘ildirakni mahkamlaydi.'),
  P(59, 'wheels', 'Wheel Bearings', 'G‘ildirak podshipniklari', 'G‘ildirakning erkin aylanishini ta’minlaydi.'),
  P(60, 'aero', 'Floor', 'Pol', 'Bolid ostidagi havo oqimini boshqaradi.'),
  P(61, 'aero', 'Underfloor', 'Pol osti (yer effekti)', 'Yer effekti orqali aerodinamik kuch hosil qiladi.'),
  P(62, 'aero', 'Plank', 'Plank (yeyiluvchi taxta)', 'Bolid tagining yo‘lga nisbatan yeyilishini nazorat qiladi.'),
  P(63, 'aero', 'Active Aero Actuators', 'Faol aero aktuatorlari', 'Old va orqa qanotlarning holatini o‘zgartiradi.'),
  P(64, 'aero', 'Front Wing Flaps', 'Old qanot flaplari', 'Old qanot aerodinamik konfiguratsiyasini o‘zgartiradi.'),
  P(65, 'aero', 'Rear Wing Flaps', 'Orqa qanot flaplari', 'Orqa qanot konfiguratsiyasini o‘zgartiradi.'),
];

export const PART_BY_ID = new Map(PARTS.map((p) => [p.id, p]));

/** Node name of a part: "<NN>_<EnglishName>" (inside interior/<group>). */
export const partNodeName = (p: PartInfo) => `${String(p.id).padStart(2, '0')}_${p.nameEn.split(' (')[0].split(' / ')[0].replace(/[^A-Za-z0-9]+/g, '')}`;
