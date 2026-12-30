import type { EquipmentCertificateType, EquipmentIntervalUnit } from './equipment-contracts';

/**
 * Sprint 15 (O-264, O-271): equipment categories and starter inspection templates, created for a
 * company on first use, in English and Arabic. `seedKey` stops a second seeding.
 */
export interface EquipmentTemplateSeed {
  seedKey: string;
  nameEn: string;
  nameAr: string;
  needsApproval: boolean;
  sectionEn: string;
  sectionAr: string;
  items: readonly (readonly [en: string, ar: string, critical: boolean])[];
}

export const EQUIPMENT_TEMPLATE_CATEGORY = {
  key: 'equipment',
  en: 'Equipment Inspection',
  ar: 'تفتيش المعدات',
} as const;

export const EQUIPMENT_TEMPLATE_SEEDS: readonly EquipmentTemplateSeed[] = [
  {
    seedKey: 'equipment_mobile_plant_daily',
    nameEn: 'Mobile plant daily check',
    nameAr: 'الفحص اليومي للمعدات المتحركة',
    needsApproval: false,
    sectionEn: 'Before use',
    sectionAr: 'قبل الاستخدام',
    items: [
      ['Brakes and parking brake work', 'المكابح ومكبح الوقوف تعمل', true],
      ['Steering works', 'نظام التوجيه يعمل', true],
      ['No oil, fuel or hydraulic leaks', 'لا يوجد تسرب للزيت أو الوقود أو السائل الهيدروليكي', true],
      ['Tyres or tracks in good condition', 'الإطارات أو الجنازير بحالة جيدة', false],
      ['Horn, lights and reversing alarm work', 'المنبه والأضواء وإنذار الرجوع للخلف تعمل', true],
      ['Mirrors and windows clean and unbroken', 'المرايا والنوافذ نظيفة وغير مكسورة', false],
      ['Seat belt works', 'حزام الأمان يعمل', true],
      ['Guards in place', 'واقيات الأجزاء المتحركة في مكانها', true],
      ['Fire extinguisher in the cab, in date', 'طفاية الحريق في المقصورة وسارية الصلاحية', false],
      ["Operator's licence seen", 'تم الاطلاع على رخصة المشغل', true],
    ],
  },
  {
    seedKey: 'equipment_lifting',
    nameEn: 'Lifting equipment inspection',
    nameAr: 'تفتيش معدات الرفع',
    needsApproval: true,
    sectionEn: 'Lifting equipment',
    sectionAr: 'معدات الرفع',
    items: [
      ['Safe working load marked and readable', 'حمل التشغيل الآمن مكتوب ومقروء', true],
      ['Hook and safety latch undamaged', 'الخطاف ولسان الأمان سليمان', true],
      [
        'Wire ropes or chains free of broken wires, kinks and wear',
        'الحبال السلكية أو السلاسل خالية من الأسلاك المقطوعة والالتواء والتآكل',
        true,
      ],
      ['Limit switches and load indicator work', 'مفاتيح الحد ومؤشر الحمل تعمل', true],
      ['Structure free of cracks and deformation', 'الهيكل خالٍ من الشقوق والتشوهات', true],
      ['Outriggers and pads sound', 'ركائز التثبيت وقواعدها سليمة', true],
      ['Hydraulic system free of leaks', 'النظام الهيدروليكي خالٍ من التسرب', true],
      ['Certificate available and valid', 'الشهادة متوفرة وسارية', false],
      ['Load chart in the cab', 'جدول الأحمال موجود في المقصورة', false],
    ],
  },
  {
    seedKey: 'equipment_power_tool',
    nameEn: 'Portable power tool inspection',
    nameAr: 'تفتيش العدد الكهربائية المحمولة',
    needsApproval: false,
    sectionEn: 'Power tool',
    sectionAr: 'العدة الكهربائية',
    items: [
      ['Casing undamaged', 'الهيكل الخارجي سليم', true],
      ['Cable and plug undamaged', 'الكابل والقابس سليمان', true],
      ['Guard fitted and working', 'الواقي مركب ويعمل', true],
      ['Switch and trigger lock work', 'المفتاح وقفل الزناد يعملان', true],
      ['Correct disc or bit fitted, in date', 'القرص أو الريشة مناسبة وسارية الصلاحية', true],
      ['Handle fitted and secure', 'المقبض مركب ومثبت', false],
      ['Inspection tag readable', 'بطاقة الفحص مقروءة', false],
    ],
  },
  {
    seedKey: 'equipment_fire_extinguisher',
    nameEn: 'Fire extinguisher inspection',
    nameAr: 'تفتيش طفايات الحريق',
    needsApproval: false,
    sectionEn: 'Fire extinguisher',
    sectionAr: 'طفاية الحريق',
    items: [
      ['In its marked place and easy to reach', 'في مكانها المحدد ويسهل الوصول إليها', false],
      ['Pressure gauge in the green', 'مؤشر الضغط في المنطقة الخضراء', true],
      ['Safety pin and seal in place', 'مسمار الأمان والختم في مكانهما', true],
      ['Hose and nozzle undamaged', 'الخرطوم والفوهة سليمان', true],
      ['Body free of rust and dents', 'جسم الطفاية خالٍ من الصدأ والانبعاجات', false],
      ['Instructions readable', 'تعليمات الاستخدام مقروءة', false],
      ['Service tag in date', 'بطاقة الصيانة سارية', true],
    ],
  },
];

export interface EquipmentCategorySeed {
  seedKey: string;
  nameEn: string;
  nameAr: string;
  schedules: readonly { template: string; unit: EquipmentIntervalUnit; count: number }[];
  certificates: readonly EquipmentCertificateType[];
  /** US-108 (O-299). */
  emergency?: boolean;
}

const DAILY = { template: 'equipment_mobile_plant_daily', unit: 'day', count: 1 } as const;
const lifting = (count: number) => ({ template: 'equipment_lifting', unit: 'month', count }) as const;

export const EQUIPMENT_CATEGORY_SEEDS: readonly EquipmentCategorySeed[] = [
  { seedKey: 'mobile_crane', nameEn: 'Mobile cranes', nameAr: 'الرافعات المتحركة', schedules: [DAILY, lifting(1)], certificates: ['third_party'] },
  { seedKey: 'tower_crane', nameEn: 'Tower cranes', nameAr: 'الرافعات البرجية', schedules: [lifting(1)], certificates: ['third_party'] },
  { seedKey: 'lifting_accessory', nameEn: 'Lifting accessories', nameAr: 'ملحقات الرفع', schedules: [lifting(3)], certificates: ['third_party'] },
  { seedKey: 'forklift', nameEn: 'Forklifts and telehandlers', nameAr: 'الرافعات الشوكية والتلسكوبية', schedules: [DAILY], certificates: ['third_party'] },
  { seedKey: 'earthmoving', nameEn: 'Earthmoving equipment', nameAr: 'معدات الحفر والتسوية', schedules: [DAILY], certificates: [] },
  { seedKey: 'mewp', nameEn: 'Mobile elevating work platforms', nameAr: 'منصات العمل المرتفعة المتحركة', schedules: [DAILY], certificates: ['third_party'] },
  { seedKey: 'vehicle', nameEn: 'Vehicles', nameAr: 'المركبات', schedules: [DAILY], certificates: ['registration', 'insurance'] },
  {
    seedKey: 'power_tool',
    nameEn: 'Portable power tools',
    nameAr: 'العدد الكهربائية المحمولة',
    schedules: [{ template: 'equipment_power_tool', unit: 'month', count: 3 }],
    certificates: [],
  },
  { seedKey: 'electrical', nameEn: 'Generators and electrical', nameAr: 'المولدات والمعدات الكهربائية', schedules: [], certificates: [] },
  { seedKey: 'pressure', nameEn: 'Compressors and pressure vessels', nameAr: 'الضواغط وأوعية الضغط', schedules: [], certificates: ['third_party'] },
  { seedKey: 'welding', nameEn: 'Welding and cutting equipment', nameAr: 'معدات اللحام والقطع', schedules: [], certificates: [] },
  {
    seedKey: 'fire_extinguisher',
    nameEn: 'Fire extinguishers',
    nameAr: 'طفايات الحريق',
    schedules: [{ template: 'equipment_fire_extinguisher', unit: 'month', count: 1 }],
    certificates: [],
    emergency: true,
  },
  { seedKey: 'gas_detector', nameEn: 'Gas detectors', nameAr: 'كاشفات الغاز', schedules: [], certificates: ['calibration'] },
  { seedKey: 'first_aid_kit', nameEn: 'First-aid kits', nameAr: 'حقائب الإسعافات الأولية', schedules: [{ template: 'equipment_first_aid_kit', unit: 'month', count: 1 }], certificates: [], emergency: true },
  { seedKey: 'aed', nameEn: 'AEDs (defibrillators)', nameAr: 'أجهزة إزالة الرجفان القلبي', schedules: [], certificates: [], emergency: true },
  { seedKey: 'fire_hose', nameEn: 'Fire hose reels and blankets', nameAr: 'بكرات خراطيم وبطانيات الحريق', schedules: [], certificates: [], emergency: true },
  { seedKey: 'spill_kit', nameEn: 'Spill kits', nameAr: 'حقائب مكافحة الانسكاب', schedules: [{ template: 'equipment_spill_kit', unit: 'month', count: 1 }], certificates: [], emergency: true },
  { seedKey: 'eyewash', nameEn: 'Eyewash stations and showers', nameAr: 'محطات غسيل العيون والدش الطارئ', schedules: [], certificates: [], emergency: true },
  { seedKey: 'alarm_lighting', nameEn: 'Alarms and emergency lighting', nameAr: 'أجهزة الإنذار وإضاءة الطوارئ', schedules: [], certificates: [], emergency: true },
  { seedKey: 'other', nameEn: 'Other', nameAr: 'أخرى', schedules: [], certificates: [] },
];
