import { LIST_TEXTS } from './report-list-texts';

/**
 * T-173: the fixed texts of reports in both languages. The API writes the files, so they can't come
 * from the web app's message files. `{name}` marks a value.
 */
const TEXTS = {
  ...LIST_TEXTS,
  // Layout
  period: ['Period', 'الفترة'],
  filters: ['Filters', 'عوامل التصفية'],
  noFilters: ['No other filters', 'لا توجد عوامل تصفية أخرى'],
  project: ['Project', 'المشروع'],
  projects: ['Projects', 'المشاريع'],
  projectCount: ['{count} projects', 'عدد المشاريع: {count}'],
  status: ['Status', 'الحالة'],
  madeBy: ['Made by {name}, {at} ({zone})', 'أعدّه {name}، {at} ({zone})'],
  report: ['Report {reference}', 'التقرير {reference}'],
  page: ['Page', 'صفحة'],
  pageOf: ['of', 'من'],
  noRecords: ['No records match these filters', 'لا توجد سجلات تطابق عوامل التصفية هذه'],
  photoMissing: ['Photo not available', 'الصورة غير متاحة'],
  photosLeftOut: [
    'Not every photo is printed: {count} left out. Open the record to see them.',
    'لم تُطبع كل الصور: لم يُدرج منها {count}. افتح السجل لعرضها.',
  ],
  // Shared by the records
  details: ['Details', 'التفاصيل'],
  number: ['No.', 'الرقم'],
  place: ['Place', 'المكان'],
  description: ['Description', 'الوصف'],
  photos: ['Photos', 'الصور'],
  actions: ['Actions', 'الإجراءات'],
  due: ['Due date', 'تاريخ الاستحقاق'],
  severity: ['Severity', 'الخطورة'],
  voided: ['Voided', 'مُبطَل'],
  name: ['Name', 'الاسم'],
  company: ['Company', 'الشركة'],
  cancelledPage: ['Cancelled', 'ملغى'],
  cancelReason: ['Reason for cancelling', 'سبب الإلغاء'],
  byAt: ['{name}, {at}', '{name}، {at}'],
  listSeparator: [', ', '، '],
  // One inspection
  inspection: ['Inspection', 'التفتيش'],
  templateVersion: ['Template', 'النموذج'],
  versionValue: ['{name}, version {version}', '{name}، الإصدار {version}'],
  subject: ['Inspected item', 'العنصر الذي تم تفتيشه'],
  verdict: ['Result for the item', 'النتيجة للعنصر'],
  inspector: ['Inspector', 'المفتش'],
  planner: ['Planned by', 'خطط له'],
  plannedOn: ['Planned for', 'التاريخ المخطط'],
  inspectedOn: ['Inspected on', 'تاريخ التفتيش'],
  weather: ['Weather', 'الطقس'],
  submittedAt: ['Submitted', 'وقت الإرسال'],
  score: ['Score', 'الدرجة'],
  scorePass: ['Pass', 'ناجح'],
  scoreFail: ['Fail', 'لم يجتز'],
  followUpOf: ['Follow-up of', 'متابعة لـ'],
  note: ['Note', 'ملاحظة'],
  item: ['Item', 'البند'],
  result: ['Result', 'النتيجة'],
  comment: ['Comment', 'التعليق'],
  notAnswered: ['Not answered', 'لم تتم الإجابة'],
  noItems: ['No items', 'لا توجد بنود'],
  findings: ['Findings', 'الملاحظات'],
  finding: ['Finding', 'الملاحظة'],
  noFindings: ['No findings', 'لا توجد ملاحظات'],
  responsible: ['Responsible', 'المسؤول'],
  approval: ['Approval', 'الاعتماد'],
  approvedBy: ['Approved by', 'اعتمده'],
  approvedAt: ['Approved on', 'وقت الاعتماد'],
  approvedOnSubmit: [
    'This template needs no approval: the inspection was approved when it was submitted.',
    'لا يحتاج هذا النموذج إلى اعتماد: اعتُمد التفتيش عند إرساله.',
  ],
  notApproved: ['Not approved yet', 'لم يُعتمد بعد'],
  closedAt: ['Closed on', 'وقت الإغلاق'],
  // One permit
  permit: ['Permit', 'التصريح'],
  permitType: ['Permit type', 'نوع التصريح'],
  category: ['Category', 'الفئة'],
  workDescription: ['Work description', 'وصف العمل'],
  starts: ['Starts', 'البدء'],
  ends: ['Ends', 'الانتهاء'],
  originalEnd: ['Original end', 'الانتهاء الأصلي'],
  requester: ['Requested by', 'مقدم الطلب'],
  personInCharge: ['Person in charge', 'الشخص المسؤول'],
  contractor: ['Contractor / company', 'المقاول / الشركة'],
  equipment: ['Equipment', 'المعدات'],
  yes: ['Yes', 'نعم'],
  no: ['No', 'لا'],
  copyMade: [
    'Copy made on {at}. Check the current status in the app.',
    'نسخة أُعدّت في {at}. تحقق من الحالة الحالية في التطبيق.',
  ],
  suspendedPage: ['Suspended: work stopped', 'موقوف: توقف العمل'],
  crew: ['Crew', 'طاقم العمل'],
  noCrew: ['No crew listed', 'لا يوجد طاقم مسجل'],
  riskAssessments: ['Risk assessments', 'تقييمات المخاطر'],
  noRiskAssessments: ['None linked', 'لا توجد تقييمات مرتبطة'],
  reference: ['Reference', 'المرجع'],
  title: ['Title', 'العنوان'],
  checksRequest: ['Checks: planned precautions', 'الفحوصات: الاحتياطات المخططة'],
  checksActivation: ['Checks before work started', 'الفحوصات قبل بدء العمل'],
  checksResume: ['Checks on resume {n}', 'الفحوصات عند الاستئناف {n}'],
  checksExtension: ['Checks on extension {n}', 'الفحوصات عند التمديد {n}'],
  checksClosure: ['Checks at hand-back', 'الفحوصات عند التسليم'],
  check: ['Check', 'الفحص'],
  answer: ['Answer', 'الإجابة'],
  answeredBy: ['Answered by', 'أجاب عنه'],
  failedCheck: ['{answer} (failed)', '{answer} (غير مستوفى)'],
  approvals: ['Approvals', 'الاعتمادات'],
  noApprovals: [
    'This permit type has no approval steps',
    'لا يتضمن هذا النوع خطوات اعتماد',
  ],
  step: ['Step', 'الخطوة'],
  conditions: ['Conditions', 'الشروط'],
  extensions: ['Extensions', 'التمديدات'],
  from: ['From', 'من'],
  to: ['To', 'إلى'],
  reason: ['Reason', 'السبب'],
  by: ['By', 'بواسطة'],
  suspensions: ['Suspensions', 'الإيقافات'],
  suspended: ['Suspended', 'الإيقاف'],
  resumed: ['Resumed', 'الاستئناف'],
  closure: ['Closure', 'الإغلاق'],
  activatedAt: ['Activated', 'التفعيل'],
  closedBy: ['Closed by', 'أغلقه'],
  closingNote: ['Closing note', 'ملاحظة الإغلاق'],
  // One safety event
  safetyEvent: ['Safety event', 'حدث سلامة'],
  eventType: ['Type', 'النوع'],
  family: ['Family', 'التصنيف'],
  occurred: ['Occurred', 'وقت الحدوث'],
  categories: ['Categories', 'الفئات'],
  risk: ['Risk', 'الخطر'],
  riskValue: ['{band} (score {score})', '{band} (الدرجة {score})'],
  immediateAction: ['Immediate action', 'الإجراء الفوري'],
  potentialOutcome: ['What could have happened', 'ما كان يمكن أن يحدث'],
  damage: ['Damage', 'الأضرار'],
  environment: ['Effect on the environment', 'الأثر على البيئة'],
  spill: ['Spill', 'الانسكاب'],
  substance: ['What was spilled', 'المادة المنسكبة'],
  quantity: ['Quantity (estimate)', 'الكمية (تقديرية)'],
  recovered: ['Quantity recovered', 'الكمية المستردة'],
  notKnown: ['Not known', 'غير معروفة'],
  reached: ['Where it reached', 'إلى أين وصل'],
  contained: ['Contained', 'تم احتواؤه'],
  cleanUp: ['Clean-up', 'التنظيف'],
  investigation: ['Investigation', 'التحقيق'],
  sequence: ['Sequence of events', 'تسلسل الأحداث'],
  causes: ['Causes', 'الأسباب'],
  noCauses: ['No causes recorded', 'لم تُسجل أسباب'],
  kind: ['Kind', 'النوع'],
  cause: ['Cause', 'السبب'],
  whys: ['Why', 'لماذا'],
  recommendations: ['Recommendations and actions', 'التوصيات والإجراءات'],
  recommendation: ['Recommendation', 'التوصية'],
  noRecommendations: ['No recommendations recorded', 'لم تُسجل توصيات'],
  lessons: ['Lessons learned', 'الدروس المستفادة'],
  closureSummary: ['Closure summary', 'ملخص الإغلاق'],
  peopleLeftOut: [
    'People and medical details are left out.',
    'لا يتضمن التقرير بيانات الأشخاص والبيانات الطبية.',
  ],
} as const satisfies Record<string, readonly [string, string]>;

export type ReportTextKey = keyof typeof TEXTS;
export const REPORT_TEXT_KEYS = Object.keys(TEXTS) as ReportTextKey[];

const ARABIC = /[\u0590-\u08ff\ufb50-\ufefc]/;
const LATIN = /\p{Script=Latin}/u;

/**
 * A value in the other script is kept apart (Unicode isolates), and a line that holds one is
 * marked with the report's own direction. Without this, "Sara Ahmed، 1 ديسمبر" shows the 1 beside
 * the name instead of the month.
 */
function reportLine(language: string, build: (keep: (v: string) => string) => string) {
  const [foreign, mark] = language.startsWith('ar') ? [LATIN, '\u200f'] : [ARABIC, '\u200e'];
  let kept = false;
  const built = build((value) => {
    if (!foreign.test(value)) return value;
    kept = true;
    return `\u2068${value}\u2069`;
  });
  return kept ? mark + built : built;
}

/** Parts of one line, such as an action's number, status and owner. */
export function reportList(parts: readonly string[], language: string): string {
  return reportLine(language, (keep) =>
    parts.map(keep).join(reportText('listSeparator', language)),
  );
}

export function reportText(
  key: ReportTextKey,
  language: string,
  values: Readonly<Record<string, string | number>> = {},
): string {
  const text = TEXTS[key][language.startsWith('ar') ? 1 : 0];
  return reportLine(language, (keep) =>
    text.replace(/\{(\w+)\}/g, (mark, name: string) => keep(String(values[name] ?? mark))),
  );
}
