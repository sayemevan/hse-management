/**
 * Sprint 14 (O-249, O-250): PPE categories and catalogue items created for a company on first
 * use, in English and Arabic. `seedKey` stops a second seeding; companies edit or retire them.
 */
export interface PpeCategorySeed {
  seedKey: string;
  nameEn: string;
  nameAr: string;
}

export interface PpeItemSeed {
  seedKey: string;
  category: string;
  nameEn: string;
  nameAr: string;
  standard: string | null;
  sizes: string[];
  serviceLifeDays: number | null;
  reusable: boolean;
}

export const PPE_CATEGORY_SEEDS: readonly PpeCategorySeed[] = [
  { seedKey: 'head', nameEn: 'Head protection', nameAr: 'حماية الرأس' },
  { seedKey: 'eye_face', nameEn: 'Eye and face protection', nameAr: 'حماية العين والوجه' },
  { seedKey: 'hearing', nameEn: 'Hearing protection', nameAr: 'حماية السمع' },
  { seedKey: 'respiratory', nameEn: 'Respiratory protection', nameAr: 'حماية الجهاز التنفسي' },
  { seedKey: 'hand', nameEn: 'Hand protection', nameAr: 'حماية اليدين' },
  { seedKey: 'foot', nameEn: 'Foot protection', nameAr: 'حماية القدمين' },
  { seedKey: 'body', nameEn: 'Body protection and high-visibility', nameAr: 'حماية الجسم والملابس العاكسة' },
  { seedKey: 'fall', nameEn: 'Fall protection', nameAr: 'الحماية من السقوط' },
  { seedKey: 'other', nameEn: 'Other', nameAr: 'أخرى' },
];

const SHOE = ['38', '39', '40', '41', '42', '43', '44', '45', '46', '47'];

export const PPE_ITEM_SEEDS: readonly PpeItemSeed[] = [
  { seedKey: 'helmet', category: 'head', nameEn: 'Safety helmet', nameAr: 'خوذة سلامة', standard: 'EN 397', sizes: [], serviceLifeDays: 1095, reusable: false },
  { seedKey: 'bump_cap', category: 'head', nameEn: 'Bump cap', nameAr: 'قبعة واقية من الصدمات', standard: 'EN 812', sizes: [], serviceLifeDays: 730, reusable: false },
  { seedKey: 'glasses', category: 'eye_face', nameEn: 'Safety glasses', nameAr: 'نظارات سلامة', standard: 'EN 166', sizes: [], serviceLifeDays: null, reusable: false },
  { seedKey: 'goggles', category: 'eye_face', nameEn: 'Goggles', nameAr: 'نظارات واقية محكمة', standard: 'EN 166', sizes: [], serviceLifeDays: null, reusable: false },
  { seedKey: 'face_shield', category: 'eye_face', nameEn: 'Face shield', nameAr: 'واقي الوجه', standard: 'EN 166', sizes: [], serviceLifeDays: null, reusable: true },
  { seedKey: 'welding_helmet', category: 'eye_face', nameEn: 'Welding helmet', nameAr: 'خوذة لحام', standard: 'EN 175', sizes: [], serviceLifeDays: null, reusable: true },
  { seedKey: 'ear_plugs', category: 'hearing', nameEn: 'Ear plugs (pair)', nameAr: 'سدادات أذن (زوج)', standard: 'EN 352-2', sizes: [], serviceLifeDays: null, reusable: false },
  { seedKey: 'ear_muffs', category: 'hearing', nameEn: 'Ear muffs', nameAr: 'واقيات أذن', standard: 'EN 352-1', sizes: [], serviceLifeDays: null, reusable: true },
  { seedKey: 'ffp2', category: 'respiratory', nameEn: 'FFP2 disposable mask', nameAr: 'كمامة FFP2 للاستعمال مرة واحدة', standard: 'EN 149', sizes: [], serviceLifeDays: null, reusable: false },
  { seedKey: 'half_face', category: 'respiratory', nameEn: 'Half-face respirator', nameAr: 'كمامة نصف وجه', standard: 'EN 140', sizes: ['S', 'M', 'L'], serviceLifeDays: 1825, reusable: true },
  { seedKey: 'cotton_gloves', category: 'hand', nameEn: 'Cotton gloves (pair)', nameAr: 'قفازات قطنية (زوج)', standard: null, sizes: ['S', 'M', 'L', 'XL'], serviceLifeDays: null, reusable: false },
  { seedKey: 'cut_gloves', category: 'hand', nameEn: 'Cut-resistant gloves (pair)', nameAr: 'قفازات مقاومة للقطع (زوج)', standard: 'EN 388', sizes: ['7', '8', '9', '10', '11'], serviceLifeDays: null, reusable: false },
  { seedKey: 'welding_gloves', category: 'hand', nameEn: 'Welding gloves (pair)', nameAr: 'قفازات لحام (زوج)', standard: 'EN 12477', sizes: [], serviceLifeDays: null, reusable: false },
  { seedKey: 'safety_boots', category: 'foot', nameEn: 'Safety boots (pair)', nameAr: 'حذاء سلامة (زوج)', standard: 'EN ISO 20345', sizes: SHOE, serviceLifeDays: 365, reusable: false },
  { seedKey: 'rubber_boots', category: 'foot', nameEn: 'Rubber boots (pair)', nameAr: 'حذاء مطاطي (زوج)', standard: null, sizes: SHOE, serviceLifeDays: null, reusable: false },
  { seedKey: 'coverall', category: 'body', nameEn: 'Coverall', nameAr: 'بدلة عمل', standard: null, sizes: ['S', 'M', 'L', 'XL', 'XXL'], serviceLifeDays: 365, reusable: false },
  { seedKey: 'hi_vis_vest', category: 'body', nameEn: 'Hi-vis vest', nameAr: 'سترة عاكسة', standard: 'EN ISO 20471', sizes: ['M', 'L', 'XL', 'XXL'], serviceLifeDays: 365, reusable: false },
  { seedKey: 'harness', category: 'fall', nameEn: 'Full-body harness', nameAr: 'حزام أمان كامل للجسم', standard: 'EN 361', sizes: ['M/L', 'XL'], serviceLifeDays: 1825, reusable: true },
  { seedKey: 'lanyard', category: 'fall', nameEn: 'Double lanyard with absorber', nameAr: 'حبل أمان مزدوج بماص صدمات', standard: 'EN 355', sizes: [], serviceLifeDays: 1825, reusable: true },
  { seedKey: 'cooling_towel', category: 'other', nameEn: 'Cooling towel', nameAr: 'منشفة تبريد', standard: null, sizes: [], serviceLifeDays: null, reusable: false },
];
