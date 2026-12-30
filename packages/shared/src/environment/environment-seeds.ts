import type { EquipmentTemplateSeed } from '../equipment/equipment-seeds';
import type { WasteUnit } from './environment-contracts';

/** O-292: the waste types of a new company, for PO review. */
export const WASTE_TYPE_SEEDS: readonly {
  seedKey: string;
  nameEn: string;
  nameAr: string;
  hazardous: boolean;
  unit: WasteUnit;
}[] = [
  { seedKey: 'concrete', nameEn: 'Concrete and masonry', nameAr: 'خرسانة ومخلفات بناء', hazardous: false, unit: 'm3' },
  { seedKey: 'soil', nameEn: 'Excavated soil', nameAr: 'تربة حفر', hazardous: false, unit: 'm3' },
  { seedKey: 'metal', nameEn: 'Steel and metal', nameAr: 'حديد ومعادن', hazardous: false, unit: 't' },
  { seedKey: 'wood', nameEn: 'Wood', nameAr: 'أخشاب', hazardous: false, unit: 'm3' },
  { seedKey: 'plastic', nameEn: 'Plastic and packaging', nameAr: 'بلاستيك ومواد تغليف', hazardous: false, unit: 'kg' },
  { seedKey: 'paper', nameEn: 'Paper and cardboard', nameAr: 'ورق وكرتون', hazardous: false, unit: 'kg' },
  { seedKey: 'general', nameEn: 'General waste', nameAr: 'نفايات عامة', hazardous: false, unit: 'm3' },
  { seedKey: 'used_oil', nameEn: 'Used oil and lubricants', nameAr: 'زيوت ومواد تشحيم مستعملة', hazardous: true, unit: 'l' },
  { seedKey: 'chemicals', nameEn: 'Paint, solvents and chemicals', nameAr: 'دهانات ومذيبات ومواد كيميائية', hazardous: true, unit: 'l' },
  { seedKey: 'electrical', nameEn: 'Batteries and electrical waste', nameAr: 'بطاريات ومخلفات كهربائية', hazardous: true, unit: 'kg' },
  { seedKey: 'contaminated', nameEn: 'Contaminated soil and absorbents', nameAr: 'تربة ومواد ماصة ملوثة', hazardous: true, unit: 'kg' },
  { seedKey: 'sewage', nameEn: 'Sewage and wastewater', nameAr: 'مياه صرف صحي', hazardous: false, unit: 'm3' },
];

/** The inspection category of Sprint 10 the templates belong to. */
export const ENVIRONMENT_TEMPLATE_CATEGORY = {
  key: 'environmental',
  en: 'Environmental Inspection',
  ar: 'التفتيش البيئي',
} as const;

/** O-295: three starter templates, for PO review. */
export const ENVIRONMENT_TEMPLATE_SEEDS: readonly EquipmentTemplateSeed[] = [
  {
    seedKey: 'environment_site',
    nameEn: 'Site environmental inspection',
    nameAr: 'التفتيش البيئي للموقع',
    needsApproval: true,
    sectionEn: 'Site environment',
    sectionAr: 'بيئة الموقع',
    items: [
      ['Dust controlled on roads and work areas', 'الغبار تحت السيطرة على الطرق ومناطق العمل', false],
      ['No oil or fuel on the ground', 'لا يوجد زيت أو وقود على الأرض', true],
      ['Drains protected and clear', 'مصارف المياه محمية وغير مسدودة', true],
      ['Concrete washout only in the marked area', 'غسل الخرسانة في المنطقة المخصصة فقط', false],
      ['Noise controls in place', 'وسائل التحكم في الضوضاء موجودة', false],
      ['No waste burnt or buried on site', 'لا يتم حرق النفايات أو دفنها في الموقع', true],
      ["Vehicles don't carry mud onto public roads", 'المركبات لا تنقل الطين إلى الطرق العامة', false],
      ['Trees and protected areas undamaged', 'الأشجار والمناطق المحمية سليمة', false],
    ],
  },
  {
    seedKey: 'environment_storage',
    nameEn: 'Fuel and chemical storage inspection',
    nameAr: 'تفتيش تخزين الوقود والمواد الكيميائية',
    needsApproval: true,
    sectionEn: 'Fuel and chemical storage',
    sectionAr: 'تخزين الوقود والمواد الكيميائية',
    items: [
      ['Tanks and drums free of leaks', 'الخزانات والبراميل خالية من التسرب', true],
      ['Secondary containment sound and empty', 'حوض الاحتواء الثانوي سليم وفارغ', true],
      ['Containers closed and labelled', 'العبوات مغلقة وعليها ملصقات تعريفية', false],
      ['Safety data sheets available', 'صحائف بيانات السلامة متوفرة', false],
      ['Substances that react together stored apart', 'المواد المتفاعلة مخزنة بعيداً عن بعضها', true],
      ['Spill kit nearby and complete', 'حقيبة مكافحة الانسكاب قريبة ومكتملة', false],
      ['Fire extinguisher nearby, in date', 'طفاية الحريق قريبة وسارية الصلاحية', false],
      ['No smoking signs displayed', 'لافتات منع التدخين معروضة', false],
    ],
  },
  {
    seedKey: 'environment_waste_area',
    nameEn: 'Waste storage area inspection',
    nameAr: 'تفتيش منطقة تخزين النفايات',
    needsApproval: false,
    sectionEn: 'Waste storage area',
    sectionAr: 'منطقة تخزين النفايات',
    items: [
      ['Waste sorted into the right containers', 'النفايات مفرزة في الحاويات الصحيحة', false],
      ['Containers labelled and not overfull', 'الحاويات عليها ملصقات وغير ممتلئة فوق حدها', false],
      ['Hazardous waste stored apart, covered and closed', 'النفايات الخطرة مخزنة منفصلة ومغطاة ومغلقة', true],
      ['No leaks around the containers', 'لا يوجد تسرب حول الحاويات', true],
      ['Area clean and free of pests', 'المنطقة نظيفة وخالية من الحشرات والقوارض', false],
      ['Access for the collection truck clear', 'مدخل شاحنة الجمع خالٍ من العوائق', false],
    ],
  },
];
