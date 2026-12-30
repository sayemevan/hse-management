import type { ToolboxTalkCategory } from './toolbox-talk-contracts';

/**
 * Sprint 14 (O-235): the twelve topics created for a company on first use, in English and
 * Arabic. Companies edit or retire them like any topic; `seedKey` stops a second seeding.
 */
export interface ToolboxTalkTopicSeed {
  seedKey: string;
  category: ToolboxTalkCategory;
  durationMinutes: number;
  title: { en: string; ar: string };
  keyPoints: { en: string; ar: string }[];
}

export const TOOLBOX_TALK_TOPIC_SEEDS: readonly ToolboxTalkTopicSeed[] = [
  {
    seedKey: 'working_at_height',
    category: 'work_at_height',
    durationMinutes: 15,
    title: { en: 'Working at height', ar: 'العمل على المرتفعات' },
    keyPoints: [
      { en: 'Use a harness with two lanyards above 1.8 m', ar: 'استخدم حزام أمان بحبلين عند العمل فوق 1.8 م' },
      { en: 'Check the scaffold tag is green before use', ar: 'تأكد أن بطاقة السقالة خضراء قبل الاستخدام' },
      { en: 'Never stand on guardrails', ar: 'لا تقف أبدًا على حواجز الحماية' },
      { en: 'Keep tools tethered', ar: 'اربط الأدوات لمنع سقوطها' },
      { en: 'Report damaged edge protection', ar: 'أبلغ عن أي تلف في حماية الحواف' },
      { en: 'Stop work in high wind', ar: 'أوقف العمل عند اشتداد الرياح' },
    ],
  },
  {
    seedKey: 'hot_work',
    category: 'hot_work',
    durationMinutes: 15,
    title: { en: 'Hot work and fire prevention', ar: 'الأعمال الساخنة والوقاية من الحريق' },
    keyPoints: [
      { en: 'Work only with an active hot work permit', ar: 'لا تعمل إلا بتصريح أعمال ساخنة ساري المفعول' },
      { en: 'Remove combustibles within 11 m', ar: 'أزل المواد القابلة للاشتعال ضمن 11 م' },
      { en: 'Keep an extinguisher within reach', ar: 'احتفظ بطفاية حريق في متناول اليد' },
      { en: 'Fire watch during and 30 minutes after work', ar: 'مراقب حريق أثناء العمل و30 دقيقة بعده' },
      { en: 'Screen sparks from others', ar: 'احجب الشرر عن الآخرين' },
      { en: 'Know the nearest alarm point', ar: 'اعرف أقرب نقطة إنذار' },
    ],
  },
  {
    seedKey: 'heat_stress',
    category: 'health_welfare',
    durationMinutes: 15,
    title: { en: 'Heat stress and hydration', ar: 'الإجهاد الحراري وشرب الماء' },
    keyPoints: [
      { en: 'Drink water every 15–20 minutes, even if not thirsty', ar: 'اشرب الماء كل 15–20 دقيقة حتى لو لم تشعر بالعطش' },
      { en: 'Rest in the shade during breaks', ar: 'استرح في الظل أثناء فترات الراحة' },
      { en: 'Know the signs: headache, dizziness, confusion', ar: 'اعرف العلامات: صداع، دوار، تشوش' },
      { en: 'Use the buddy system', ar: 'راقب زميلك ويراقبك' },
      { en: 'Report symptoms at once', ar: 'أبلغ عن الأعراض فورًا' },
      { en: 'Midday work ban hours apply', ar: 'يُطبق حظر العمل وقت الظهيرة' },
    ],
  },
  {
    seedKey: 'manual_handling',
    category: 'manual_handling',
    durationMinutes: 10,
    title: { en: 'Manual handling', ar: 'المناولة اليدوية' },
    keyPoints: [
      { en: 'Plan the lift and the route', ar: 'خطط للرفع والمسار' },
      { en: 'Keep the load close and bend the knees', ar: 'أبقِ الحمل قريبًا واثنِ ركبتيك' },
      { en: "Don't twist while carrying", ar: 'لا تلتف بجسمك أثناء الحمل' },
      { en: 'Get help or a mechanical aid above 25 kg', ar: 'اطلب المساعدة أو استخدم وسيلة ميكانيكية فوق 25 كغ' },
      { en: 'Clear the path first', ar: 'أخلِ المسار أولًا' },
    ],
  },
  {
    seedKey: 'lifting_operations',
    category: 'lifting',
    durationMinutes: 15,
    title: { en: 'Lifting operations and banksman signals', ar: 'عمليات الرفع وإشارات موجّه الرافعة' },
    keyPoints: [
      { en: 'Only the appointed banksman signals', ar: 'لا يعطي الإشارات إلا الموجّه المعيّن' },
      { en: 'Stay out from under the load', ar: 'ابتعد عن المنطقة تحت الحمل' },
      { en: 'Check the lift plan and the rigging', ar: 'راجع خطة الرفع ومعدات التعليق' },
      { en: 'Use tag lines on long loads', ar: 'استخدم حبال التوجيه للأحمال الطويلة' },
      { en: 'Stop if wind exceeds the limit', ar: 'توقف إذا تجاوزت الرياح الحد المسموح' },
      { en: 'Keep the exclusion zone clear', ar: 'أبقِ منطقة الحظر خالية' },
    ],
  },
  {
    seedKey: 'excavation',
    category: 'excavation',
    durationMinutes: 15,
    title: { en: 'Excavation and trench safety', ar: 'سلامة الحفريات والخنادق' },
    keyPoints: [
      { en: 'Never enter an unsupported trench deeper than 1.2 m', ar: 'لا تدخل خندقًا غير مدعّم أعمق من 1.2 م' },
      { en: 'Keep spoil 1 m back from the edge', ar: 'أبعد ناتج الحفر 1 م عن الحافة' },
      { en: 'A ladder within 7.5 m', ar: 'سلّم على مسافة لا تزيد عن 7.5 م' },
      { en: 'Barriers around every opening', ar: 'حواجز حول كل فتحة' },
      { en: 'Check for services before digging', ar: 'تحقق من الخدمات المدفونة قبل الحفر' },
      { en: 'Inspect after rain', ar: 'افحص الحفرية بعد المطر' },
    ],
  },
  {
    seedKey: 'electrical_safety',
    category: 'electrical',
    durationMinutes: 15,
    title: { en: 'Electrical safety and isolation', ar: 'السلامة الكهربائية والعزل' },
    keyPoints: [
      { en: 'Only authorised electricians work on circuits', ar: 'لا يعمل على الدوائر إلا الكهربائيون المعتمدون' },
      { en: 'Lock out, tag out, test before touch', ar: 'اقفل، علّق البطاقة، وافحص قبل اللمس' },
      { en: 'Inspect cables and plugs before use', ar: 'افحص الكابلات والقوابس قبل الاستخدام' },
      { en: 'Use an RCD-protected supply', ar: 'استخدم مصدرًا محميًا بقاطع التسرب' },
      { en: 'Keep cables off wet ground', ar: 'أبعد الكابلات عن الأرض المبتلة' },
      { en: 'Report damaged equipment', ar: 'أبلغ عن المعدات التالفة' },
    ],
  },
  {
    seedKey: 'confined_space',
    category: 'confined_space',
    durationMinutes: 15,
    title: { en: 'Confined space awareness', ar: 'التوعية بالأماكن المحصورة' },
    keyPoints: [
      { en: 'Never enter without a confined space permit', ar: 'لا تدخل أبدًا دون تصريح دخول مكان محصور' },
      { en: 'Gas test before and during entry', ar: 'افحص الغازات قبل الدخول وأثناءه' },
      { en: 'An attendant stays outside at all times', ar: 'يبقى المراقب في الخارج طوال الوقت' },
      { en: 'A rescue plan is in place', ar: 'خطة الإنقاذ جاهزة' },
      { en: "Don't enter to rescue — raise the alarm", ar: 'لا تدخل للإنقاذ — أطلق الإنذار' },
    ],
  },
  {
    seedKey: 'ppe_use',
    category: 'ppe',
    durationMinutes: 10,
    title: { en: 'PPE — correct use and care', ar: 'معدات الوقاية الشخصية — الاستخدام والعناية' },
    keyPoints: [
      { en: 'Wear the PPE the task requires', ar: 'ارتدِ معدات الوقاية التي يتطلبها العمل' },
      { en: 'Check it before each use', ar: 'افحصها قبل كل استخدام' },
      { en: 'Replace damaged or expired PPE — ask the store', ar: 'استبدل المعدات التالفة أو المنتهية — راجع المخزن' },
      { en: 'Helmets: chin strap on at height', ar: 'الخوذة: اربط حزام الذقن عند العمل على ارتفاع' },
      { en: 'Hearing protection in signed zones', ar: 'واقي السمع في المناطق المحددة' },
      { en: 'Store PPE clean and dry', ar: 'خزّن المعدات نظيفة وجافة' },
    ],
  },
  {
    seedKey: 'housekeeping',
    category: 'general',
    durationMinutes: 10,
    title: { en: 'Housekeeping and slips, trips and falls', ar: 'النظافة والترتيب والانزلاق والتعثر والسقوط' },
    keyPoints: [
      { en: 'Keep walkways clear', ar: 'أبقِ الممرات خالية' },
      { en: 'Clean up spills at once', ar: 'نظّف الانسكابات فورًا' },
      { en: 'Stack materials safely', ar: 'رصّ المواد بطريقة آمنة' },
      { en: 'Cover or barricade openings', ar: 'غطِّ الفتحات أو ضع حواجز حولها' },
      { en: 'Bin waste daily', ar: 'تخلص من النفايات يوميًا' },
      { en: 'Report poor lighting', ar: 'أبلغ عن ضعف الإضاءة' },
    ],
  },
  {
    seedKey: 'mobile_plant',
    category: 'general',
    durationMinutes: 10,
    title: { en: 'Mobile plant and vehicle movement', ar: 'المعدات المتحركة وحركة المركبات' },
    keyPoints: [
      { en: 'Use marked pedestrian routes', ar: 'استخدم ممرات المشاة المحددة' },
      { en: 'Make eye contact with operators', ar: 'تواصل بالنظر مع المشغلين' },
      { en: 'Never walk behind reversing plant', ar: 'لا تمشِ خلف معدة ترجع إلى الخلف' },
      { en: 'Wear hi-vis at all times', ar: 'ارتدِ السترة العاكسة طوال الوقت' },
      { en: 'A banksman for reversing', ar: 'موجّه عند الرجوع للخلف' },
      { en: 'Keep to site speed limits', ar: 'التزم بحدود السرعة في الموقع' },
    ],
  },
  {
    seedKey: 'emergency_procedures',
    category: 'emergency',
    durationMinutes: 10,
    title: { en: 'Emergency procedures and muster points', ar: 'إجراءات الطوارئ ونقاط التجمع' },
    keyPoints: [
      { en: 'Know your muster point', ar: 'اعرف نقطة التجمع الخاصة بك' },
      { en: 'Know the alarm sound and what it means', ar: 'اعرف صوت الإنذار ومعناه' },
      { en: 'Stop work and go when the alarm sounds', ar: 'أوقف العمل واخرج عند سماع الإنذار' },
      { en: "Don't use lifts", ar: 'لا تستخدم المصاعد' },
      { en: 'Report to your supervisor at the muster point', ar: 'سجّل حضورك لدى مشرفك في نقطة التجمع' },
      { en: 'First aiders and emergency numbers are on the board', ar: 'أسماء المسعفين وأرقام الطوارئ على اللوحة' },
    ],
  },
];
