import type { EquipmentTemplateSeed } from '../equipment/equipment-seeds';

/**
 * US-107: eight scenario outlines, added with one tap and then adapted to the site. General
 * steps only: a plan can't be submitted while an outline is unchanged and unconfirmed. Texts
 * for PO review.
 */
export const SCENARIO_KINDS = [
  'fire',
  'evacuation',
  'medical',
  'spill',
  'collapse',
  'rescue_height',
  'weather',
  'electric_shock',
  'other',
] as const;
export type ScenarioKind = (typeof SCENARIO_KINDS)[number];

export interface ScenarioOutlineStep {
  text: string;
  who: string | null;
}
export interface ScenarioOutline {
  title: string;
  steps: readonly ScenarioOutlineStep[];
}

const step = (text: string, who: string | null = null): ScenarioOutlineStep => ({ text, who });

export const SCENARIO_OUTLINES: Record<
  Exclude<ScenarioKind, 'other'>,
  { en: ScenarioOutline; ar: ScenarioOutline }
> = {
  fire: {
    en: {
      title: 'Fire',
      steps: [
        step('Raise the alarm and warn everyone nearby.', 'Whoever sees the fire'),
        step('Call Civil defence and give the project name, gate and what is burning.', 'Incident controller'),
        step('Use an extinguisher only if the fire is small, you are trained and your way out is clear.'),
        step('Stop work and go to the assembly point by the nearest safe route.', 'Everyone'),
        step('Take the roll call and report anyone missing to the incident controller.', 'Fire wardens'),
        step('Meet the fire service at the gate. Nobody goes back until they say it is safe.', 'Incident controller'),
      ],
    },
    ar: {
      title: 'حريق',
      steps: [
        step('أطلق الإنذار ونبّه جميع القريبين.', 'من يرى الحريق'),
        step('اتصل بالدفاع المدني واذكر اسم المشروع والبوابة وما الذي يحترق.', 'قائد الحادث'),
        step('استخدم الطفاية فقط إذا كان الحريق صغيراً وكنت مدرباً وطريق خروجك سالكاً.'),
        step('أوقف العمل وتوجه إلى نقطة التجمع من أقرب طريق آمن.', 'الجميع'),
        step('نفّذ نداء الأسماء وأبلغ قائد الحادث عن أي شخص مفقود.', 'مراقبو الحريق'),
        step('استقبل فرق الإطفاء عند البوابة. لا يعود أحد حتى يؤكدوا أن الموقع آمن.', 'قائد الحادث'),
      ],
    },
  },
  evacuation: {
    en: {
      title: 'Evacuation',
      steps: [
        step('Sound the evacuation alarm.', 'Incident controller'),
        step('Stop work, switch off machines and leave tools where they are.', 'Everyone'),
        step("Walk to the assembly point. Don't use hoists or lifts.", 'Everyone'),
        step('Check your area is empty and help anyone who needs it.', 'Fire wardens'),
        step('Take the roll call and report who is missing.', 'Supervisors'),
        step('Give the all clear before anyone returns to work.', 'Incident controller'),
      ],
    },
    ar: {
      title: 'إخلاء',
      steps: [
        step('أطلق إنذار الإخلاء.', 'قائد الحادث'),
        step('أوقف العمل وأطفئ الآلات واترك الأدوات في مكانها.', 'الجميع'),
        step('امشِ إلى نقطة التجمع. لا تستخدم المصاعد أو الرافعات.', 'الجميع'),
        step('تأكد من خلو منطقتك وساعد من يحتاج إلى المساعدة.', 'مراقبو الحريق'),
        step('نفّذ نداء الأسماء وأبلغ عن المفقودين.', 'المشرفون'),
        step('أعلن انتهاء الخطر قبل عودة أي شخص إلى العمل.', 'قائد الحادث'),
      ],
    },
  },
  medical: {
    en: {
      title: 'Medical emergency',
      steps: [
        step('Check that the area is safe before you go near the person.'),
        step('Call a first aider and the ambulance. Say where the person is and what happened.'),
        step("Give first aid within your training. Don't move the person unless they are in danger.", 'First aider'),
        step('Keep the way clear and send someone to the gate to guide the ambulance.', 'Supervisor'),
        step('Stay with the person until the ambulance team takes over.', 'First aider'),
      ],
    },
    ar: {
      title: 'حالة طبية طارئة',
      steps: [
        step('تأكد من أن المكان آمن قبل الاقتراب من المصاب.'),
        step('اتصل بالمسعف وبالإسعاف. اذكر مكان المصاب وما حدث.'),
        step('قدّم الإسعافات الأولية ضمن حدود تدريبك. لا تحرك المصاب إلا إذا كان في خطر.', 'المسعف'),
        step('أبقِ الطريق سالكاً وأرسل شخصاً إلى البوابة لإرشاد سيارة الإسعاف.', 'المشرف'),
        step('ابقَ مع المصاب حتى يتسلمه فريق الإسعاف.', 'المسعف'),
      ],
    },
  },
  spill: {
    en: {
      title: 'Spill or release',
      steps: [
        step('Warn people nearby and keep them away. Stop anything that could cause a fire.'),
        step('Find out what it is from the label or the safety data sheet.', 'Spill team'),
        step('Stop the source if you can do it safely, wearing the right protection.', 'Spill team'),
        step('Block drains and contain the spill with the spill kit.', 'Spill team'),
        step('Tell the incident controller. Call the authorities if it reached a drain, water or the outside of the site.'),
        step('Collect the used material as hazardous waste and report the spill in the app.', 'Spill team'),
      ],
    },
    ar: {
      title: 'انسكاب أو تسرب',
      steps: [
        step('حذّر القريبين وأبعدهم. أوقف كل ما قد يسبب حريقاً.'),
        step('تعرّف على المادة من الملصق أو صحيفة بيانات السلامة.', 'فريق الانسكاب'),
        step('أوقف المصدر إذا أمكن ذلك بأمان مع ارتداء معدات الوقاية المناسبة.', 'فريق الانسكاب'),
        step('أغلق مصارف المياه واحتوِ الانسكاب بحقيبة مكافحة الانسكاب.', 'فريق الانسكاب'),
        step('أبلغ قائد الحادث. اتصل بالجهات المختصة إذا وصل إلى مصرف أو مياه أو خارج الموقع.'),
        step('اجمع المواد المستعملة كنفايات خطرة وأبلغ عن الانسكاب في التطبيق.', 'فريق الانسكاب'),
      ],
    },
  },
  collapse: {
    en: {
      title: 'Collapse or trapped person',
      steps: [
        step('Raise the alarm, stop work and move everyone away from the area.'),
        step('Call Civil defence and the ambulance.', 'Incident controller'),
        step("Don't enter or dig: it can collapse again. Keep machines and vehicles away.", 'Everyone'),
        step('Take the roll call and find out who may be trapped and where.', 'Supervisors'),
        step('Talk to the trapped person from a safe place until help arrives.', 'Rescue team'),
        step('Hand over to Civil defence and follow their instructions.', 'Incident controller'),
      ],
    },
    ar: {
      title: 'انهيار أو شخص محاصر',
      steps: [
        step('أطلق الإنذار وأوقف العمل وأبعد الجميع عن المنطقة.'),
        step('اتصل بالدفاع المدني والإسعاف.', 'قائد الحادث'),
        step('لا تدخل ولا تحفر: قد يتكرر الانهيار. أبقِ الآلات والمركبات بعيدة.', 'الجميع'),
        step('نفّذ نداء الأسماء واعرف من قد يكون محاصراً وأين.', 'المشرفون'),
        step('تحدث مع المحاصر من مكان آمن حتى تصل المساعدة.', 'فريق الإنقاذ'),
        step('سلّم الموقع للدفاع المدني واتبع تعليماته.', 'قائد الحادث'),
      ],
    },
  },
  rescue_height: {
    en: {
      title: 'Rescue from height',
      steps: [
        step('Raise the alarm and call the rescue team and the ambulance at once.'),
        step('Talk to the person and ask them to move their legs if they can.'),
        step("Keep people away from below. Don't climb after them without fall protection.", 'Supervisor'),
        step('Carry out the rescue with the equipment prepared for this work.', 'Rescue team'),
        step('Get medical help even if the person feels well.', 'First aider'),
      ],
    },
    ar: {
      title: 'إنقاذ من ارتفاع',
      steps: [
        step('أطلق الإنذار واتصل فوراً بفريق الإنقاذ والإسعاف.'),
        step('تحدث مع الشخص واطلب منه تحريك ساقيه إن استطاع.'),
        step('أبعد الناس عن الأسفل. لا تصعد إليه دون حماية من السقوط.', 'المشرف'),
        step('نفّذ الإنقاذ بالمعدات المجهزة لهذا العمل.', 'فريق الإنقاذ'),
        step('اطلب المساعدة الطبية حتى لو شعر الشخص بأنه بخير.', 'المسعف'),
      ],
    },
  },
  weather: {
    en: {
      title: 'Severe weather',
      steps: [
        step('Follow the weather warnings and tell all supervisors.', 'Incident controller'),
        step('Stop crane work, work at height and work in excavations.', 'Supervisors'),
        step('Secure loose materials, scaffolds and cranes only while it is still safe.', 'Supervisors'),
        step('Move everyone to a safe shelter, away from flood paths and overhead lines.', 'Everyone'),
        step('Inspect scaffolds, excavations and electrical equipment before work starts again.', 'Safety officer'),
      ],
    },
    ar: {
      title: 'طقس قاسٍ',
      steps: [
        step('تابع التحذيرات الجوية وأبلغ جميع المشرفين.', 'قائد الحادث'),
        step('أوقف أعمال الرافعات والعمل على ارتفاع والعمل داخل الحفريات.', 'المشرفون'),
        step('ثبّت المواد غير المثبتة والسقالات والرافعات ما دام ذلك آمناً.', 'المشرفون'),
        step('انقل الجميع إلى مأوى آمن بعيداً عن مجاري السيول وخطوط الكهرباء.', 'الجميع'),
        step('افحص السقالات والحفريات والمعدات الكهربائية قبل استئناف العمل.', 'مسؤول السلامة'),
      ],
    },
  },
  electric_shock: {
    en: {
      title: 'Electric shock',
      steps: [
        step("Don't touch the person while they may still be in contact with electricity."),
        step('Switch off the power at the source.', 'Nearest person who knows the switch'),
        step('Call a first aider and the ambulance.'),
        step('When the power is off, check breathing and start resuscitation if you are trained. Use the AED.', 'First aider'),
        step('Keep the area closed until an electrician has made it safe.', 'Supervisor'),
      ],
    },
    ar: {
      title: 'صدمة كهربائية',
      steps: [
        step('لا تلمس المصاب ما دام قد يكون متصلاً بالكهرباء.'),
        step('افصل الكهرباء من المصدر.', 'أقرب شخص يعرف مكان المفتاح'),
        step('اتصل بالمسعف وبالإسعاف.'),
        step('بعد فصل الكهرباء تحقق من التنفس وابدأ الإنعاش إذا كنت مدرباً. استخدم جهاز إزالة الرجفان.', 'المسعف'),
        step('أبقِ المنطقة مغلقة حتى يؤمّنها كهربائي.', 'المشرف'),
      ],
    },
  },
};

/** O-299: two checks for emergency equipment, in the Sprint 15 template category. */
export const EMERGENCY_TEMPLATE_SEEDS: readonly EquipmentTemplateSeed[] = [
  {
    seedKey: 'equipment_first_aid_kit',
    nameEn: 'First-aid kit check',
    nameAr: 'فحص حقيبة الإسعافات الأولية',
    needsApproval: false,
    sectionEn: 'First-aid kit',
    sectionAr: 'حقيبة الإسعافات الأولية',
    items: [
      ['In its marked place and easy to reach', 'في مكانها المحدد ويسهل الوصول إليها', false],
      ['Contents complete against the list', 'المحتويات مكتملة حسب القائمة', true],
      ['Nothing past its expiry date', 'لا توجد مواد منتهية الصلاحية', true],
      ['Clean and dry', 'نظيفة وجافة', false],
      ['Name of the first aider displayed', 'اسم المسعف معروض', false],
    ],
  },
  {
    seedKey: 'equipment_spill_kit',
    nameEn: 'Spill kit check',
    nameAr: 'فحص حقيبة مكافحة الانسكاب',
    needsApproval: false,
    sectionEn: 'Spill kit',
    sectionAr: 'حقيبة مكافحة الانسكاب',
    items: [
      ['In its marked place and easy to reach', 'في مكانها المحدد ويسهل الوصول إليها', false],
      ['Absorbents complete and dry', 'المواد الماصة مكتملة وجافة', true],
      ['Gloves and goggles included', 'القفازات والنظارات موجودة', false],
      ['Bags and ties for used material included', 'أكياس وأربطة للمواد المستعملة موجودة', false],
      ['Seal unbroken', 'الختم سليم', false],
    ],
  },
];
