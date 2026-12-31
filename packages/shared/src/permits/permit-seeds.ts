import {
  type PermitCategory,
  type PermitCheckItemDef,
  type PermitCheckSectionDef,
  type PermitFieldDef,
  PERMIT_LIMITS,
  type PermitSlotDef,
  type PermitStepDef,
  type PermitTemplateContent,
  type PermitText,
} from "./permit-contracts";

/**
 * O-210: six templates seeded on first use, published as version 1 in English and Arabic. Keys
 * are stable so later versions keep comparing answers (T-104).
 */
export interface SeedPermitTemplate {
  seedKey: string;
  category: PermitCategory;
  name: PermitText;
  description: PermitText;
  content: PermitTemplateContent;
}

const t = (en: string, ar: string): PermitText => ({ en, ar });

const confirm = (
  key: string,
  en: string,
  ar: string,
  extra: Partial<PermitCheckItemDef> = {},
): PermitCheckItemDef => ({
  key,
  text: t(en, ar),
  kind: "confirm",
  mustBeYes: true,
  naAllowed: false,
  ...extra,
});

const reading = (
  key: string,
  en: string,
  ar: string,
  unit: string,
  limits: { min?: number; max?: number; decimals?: number; recheck?: boolean },
): PermitCheckItemDef => ({
  key,
  text: t(en, ar),
  kind: "reading",
  unit,
  min: limits.min ?? null,
  max: limits.max ?? null,
  decimals: limits.decimals ?? 1,
  recheck: limits.recheck ?? false,
});

const note = (
  key: string,
  en: string,
  ar: string,
  required = true,
): PermitCheckItemDef => ({
  key,
  text: t(en, ar),
  kind: "note",
  required,
});

const section = (
  key: string,
  title: PermitText,
  items: PermitCheckItemDef[],
): PermitCheckSectionDef => ({
  key,
  title,
  items,
});

const STEPS: PermitStepDef[] = [
  {
    key: "safety_review",
    name: t("Safety review", "المراجعة الأمنية"),
    roles: ["safety_officer", "hse_manager"],
  },
  {
    key: "approval",
    name: t("Approval", "الاعتماد"),
    roles: ["project_manager", "hse_manager"],
  },
];

const METHOD_FIELD: PermitFieldDef = {
  key: "method_summary",
  label: t("Work method summary", "ملخص طريقة العمل"),
  kind: "long_text",
  required: false,
};

function content(parts: {
  fields?: PermitFieldDef[];
  request: PermitCheckItemDef[];
  activation: PermitCheckItemDef[];
  closure: PermitCheckItemDef[];
  slots: PermitSlotDef[];
}): PermitTemplateContent {
  return {
    riskAssessment: "required",
    fields: [...(parts.fields ?? []), METHOD_FIELD],
    stages: {
      request: [
        section(
          "request",
          t("Planned precautions", "الاحتياطات المخططة"),
          parts.request,
        ),
      ],
      activation: [
        section(
          "activation",
          t("Before work starts", "قبل بدء العمل"),
          parts.activation,
        ),
      ],
      closure: [
        section("closure", t("Hand-back", "التسليم بعد العمل"), parts.closure),
      ],
    },
    slots: parts.slots,
    steps: STEPS.map((step) => ({ ...step, roles: [...step.roles] })),
    validity: {
      maxHours: PERMIT_LIMITS.maxHoursDefault,
      maxExtensions: PERMIT_LIMITS.maxExtensionsDefault,
      noticeMinutes: PERMIT_LIMITS.noticeMinutesDefault,
    },
  };
}

const choice = (
  key: string,
  label: PermitText,
  options: [string, string, string][],
): PermitFieldDef => ({
  key,
  label,
  kind: "choice",
  required: true,
  options: options.map(([k, en, ar]) => ({ key: k, label: t(en, ar) })),
});

const number = (
  key: string,
  label: PermitText,
  unit: string,
): PermitFieldDef => ({
  key,
  label,
  kind: "number",
  required: true,
  unit,
});

export const SEED_PERMIT_TEMPLATES: readonly SeedPermitTemplate[] = [
  {
    seedKey: "hot_work",
    category: "hot_work",
    name: t("Hot Work", "الأعمال الساخنة"),
    description: t(
      "Welding, cutting, grinding and other work that produces heat, flames or sparks.",
      "اللحام والقطع والتجليخ وأي عمل ينتج حرارة أو لهبًا أو شررًا.",
    ),
    content: content({
      fields: [
        choice("hot_work_type", t("Type of hot work", "نوع العمل الساخن"), [
          ["welding", "Welding", "لحام"],
          ["cutting", "Cutting", "قطع"],
          ["grinding", "Grinding", "تجليخ"],
          ["other", "Other", "أخرى"],
        ]),
      ],
      request: [
        note("hw_fire_watch", "Fire watch (name)", "مراقب الحريق (الاسم)"),
      ],
      activation: [
        confirm(
          "hw_combustibles",
          "Combustibles removed or covered within 11 m",
          "إزالة المواد القابلة للاشتعال أو تغطيتها ضمن 11 م",
        ),
        confirm(
          "hw_extinguisher",
          "Fire extinguisher at hand",
          "طفاية الحريق في المتناول",
        ),
        confirm(
          "hw_fire_watch_present",
          "Fire watch present",
          "مراقب الحريق موجود",
        ),
        reading(
          "hw_lel",
          "LEL reading",
          "قراءة الحد الأدنى للانفجار (LEL)",
          "%",
          { min: 0, max: 10, recheck: true },
        ),
        confirm(
          "hw_screens",
          "Hot work screens in place",
          "حواجز العمل الساخن في مكانها",
        ),
      ],
      closure: [
        confirm(
          "hw_fire_watch_after",
          "Fire watch kept 30 minutes after work",
          "استمرار مراقبة الحريق 30 دقيقة بعد العمل",
        ),
        confirm(
          "hw_no_smouldering",
          "Area inspected, no smouldering",
          "فحص المنطقة وعدم وجود اشتعال كامن",
        ),
      ],
      slots: [
        {
          key: "method_statement",
          name: t("Method statement", "بيان طريقة العمل"),
          required: false,
        },
      ],
    }),
  },
  {
    seedKey: "work_at_height",
    category: "work_at_height",
    name: t("Work at Height", "العمل على ارتفاع"),
    description: t(
      "Work where a person could fall a distance liable to cause injury.",
      "العمل الذي قد يسقط فيه الشخص من مسافة قد تسبب الإصابة.",
    ),
    content: content({
      fields: [
        choice("access_method", t("Access method", "وسيلة الوصول"), [
          ["scaffold", "Scaffold", "سقالة"],
          ["mewp", "Mobile elevating work platform", "منصة عمل متحركة"],
          ["ladder", "Ladder", "سلم"],
          ["rope", "Rope access", "الوصول بالحبال"],
        ]),
        number(
          "max_height",
          t("Maximum working height", "أقصى ارتفاع للعمل"),
          "m",
        ),
      ],
      request: [
        note("wah_rescue_lead", "Rescue lead (name)", "مسؤول الإنقاذ (الاسم)"),
      ],
      activation: [
        confirm(
          "wah_access_inspected",
          "Scaffold tag green or platform inspected",
          "بطاقة السقالة خضراء أو المنصة مفحوصة",
        ),
        confirm(
          "wah_harness",
          "Harness and lanyard inspected",
          "فحص حزام الأمان والحبل",
        ),
        confirm(
          "wah_exclusion",
          "Exclusion zone set below",
          "تحديد منطقة محظورة في الأسفل",
        ),
        confirm("wah_rescue_briefed", "Rescue plan briefed", "شرح خطة الإنقاذ"),
        reading("wah_wind", "Wind speed", "سرعة الرياح", "km/h", {
          min: 0,
          max: 38,
          decimals: 0,
          recheck: true,
        }),
      ],
      closure: [
        confirm(
          "wah_tools_removed",
          "Tools and materials removed from height",
          "إزالة الأدوات والمواد من الارتفاع",
        ),
        confirm("wah_access_secured", "Access secured", "تأمين وسيلة الوصول"),
      ],
      slots: [
        {
          key: "rescue_plan",
          name: t("Rescue plan", "خطة الإنقاذ"),
          required: true,
        },
      ],
    }),
  },
  {
    seedKey: "confined_space",
    category: "confined_space",
    name: t("Confined Space Entry", "دخول الأماكن المحصورة"),
    description: t(
      "Entry into tanks, pits, manholes, ducts and other enclosed spaces.",
      "دخول الخزانات والحفر وغرف التفتيش والقنوات وغيرها من الأماكن المغلقة.",
    ),
    content: content({
      fields: [
        {
          key: "space_name",
          label: t("Space name", "اسم المكان"),
          kind: "text",
          required: true,
        },
        choice("entry_method", t("Entry method", "طريقة الدخول"), [
          ["manhole", "Manhole", "فتحة تفتيش"],
          ["hatch", "Hatch", "فتحة علوية"],
          ["side_door", "Side door", "باب جانبي"],
          ["other", "Other", "أخرى"],
        ]),
      ],
      request: [
        note(
          "cs_attendant",
          "Standby attendant (name)",
          "المراقب عند المدخل (الاسم)",
        ),
      ],
      activation: [
        confirm("cs_isolations", "Isolations in place", "العزل في مكانه"),
        confirm("cs_ventilation", "Ventilation running", "التهوية تعمل"),
        reading("cs_o2", "Oxygen (O₂)", "الأكسجين (O₂)", "%", {
          min: 19.5,
          max: 23.5,
          recheck: true,
        }),
        reading("cs_lel", "LEL", "الحد الأدنى للانفجار (LEL)", "%", {
          min: 0,
          max: 10,
          recheck: true,
        }),
        reading(
          "cs_h2s",
          "Hydrogen sulphide (H₂S)",
          "كبريتيد الهيدروجين (H₂S)",
          "ppm",
          {
            min: 0,
            max: 10,
            recheck: true,
          },
        ),
        reading(
          "cs_co",
          "Carbon monoxide (CO)",
          "أول أكسيد الكربون (CO)",
          "ppm",
          { min: 0, max: 25, recheck: true },
        ),
        confirm(
          "cs_attendant_present",
          "Attendant at the entry",
          "المراقب عند المدخل",
        ),
        confirm(
          "cs_rescue_equipment",
          "Rescue equipment at the entry",
          "معدات الإنقاذ عند المدخل",
        ),
      ],
      closure: [
        confirm(
          "cs_all_out",
          "All entrants out and counted",
          "خروج جميع الداخلين وعدّهم",
        ),
        confirm(
          "cs_closed",
          "Space closed or barricaded",
          "إغلاق المكان أو تسييجه",
        ),
      ],
      slots: [
        {
          key: "rescue_plan",
          name: t("Rescue plan", "خطة الإنقاذ"),
          required: true,
        },
        {
          key: "gas_test_record",
          name: t("Gas test record", "سجل فحص الغاز"),
          required: false,
        },
      ],
    }),
  },
  {
    seedKey: "excavation",
    category: "excavation",
    name: t("Excavation", "الحفريات"),
    description: t(
      "Digging, trenching and ground breaking where services or collapse are a hazard.",
      "الحفر وفتح الخنادق وكسر الأرض حيث تشكل الخدمات أو الانهيار مصدر خطر.",
    ),
    content: content({
      fields: [number("depth", t("Depth", "العمق"), "m")],
      request: [
        confirm(
          "ex_survey",
          "Underground services survey done",
          "إجراء مسح للخدمات تحت الأرض",
        ),
      ],
      activation: [
        confirm(
          "ex_services_marked",
          "Services marked on the ground",
          "تحديد الخدمات على الأرض",
        ),
        confirm(
          "ex_support",
          "Shoring or battering in place",
          "التدعيم أو التدرج في مكانه",
        ),
        confirm(
          "ex_barriers",
          "Edge barriers in place",
          "حواجز الحافة في مكانها",
        ),
        confirm(
          "ex_access",
          "Safe access within 7.5 m",
          "وسيلة وصول آمنة ضمن 7.5 م",
        ),
        confirm(
          "ex_spoil",
          "Spoil at least 1 m from the edge",
          "الردم على بعد متر واحد على الأقل من الحافة",
        ),
      ],
      closure: [
        confirm(
          "ex_made_safe",
          "Excavation backfilled, or barricaded and lit",
          "ردم الحفرية أو تسييجها وإنارتها",
        ),
      ],
      slots: [
        {
          key: "services_drawing",
          name: t("Services drawing", "مخطط الخدمات"),
          required: true,
        },
      ],
    }),
  },
  {
    seedKey: "electrical_isolation",
    category: "electrical",
    name: t("Electrical Isolation (LOTO)", "العزل الكهربائي (القفل والوسم)"),
    description: t(
      "Work on electrical equipment that must be isolated, locked and tagged out.",
      "العمل على معدات كهربائية يجب عزلها وقفلها ووسمها.",
    ),
    content: content({
      fields: [
        {
          key: "equipment_voltage",
          label: t("Equipment and voltage", "المعدة والجهد"),
          kind: "text",
          required: true,
        },
      ],
      request: [note("el_points", "Isolation points", "نقاط العزل")],
      activation: [
        confirm(
          "el_isolated",
          "Isolated at the listed points",
          "العزل في النقاط المحددة",
        ),
        confirm(
          "el_locks",
          "Locks and tags applied",
          "تركيب الأقفال والبطاقات",
        ),
        confirm(
          "el_zero_energy",
          "Zero-energy test done",
          "إجراء اختبار انعدام الطاقة",
        ),
        reading("el_voltage", "Voltage reading", "قراءة الجهد", "V", {
          min: 0,
          max: 0,
          decimals: 0,
        }),
      ],
      closure: [
        confirm(
          "el_locks_removed",
          "Locks removed by the people who applied them",
          "إزالة الأقفال من قبل من ركّبها",
        ),
        confirm(
          "el_reenergised",
          "Equipment re-energised safely",
          "إعادة تشغيل المعدة بأمان",
        ),
      ],
      slots: [
        {
          key: "isolation_diagram",
          name: t("Isolation diagram", "مخطط العزل"),
          required: false,
        },
      ],
    }),
  },
  {
    seedKey: "lifting",
    category: "lifting",
    name: t("Lifting Operation", "عملية الرفع"),
    description: t(
      "Lifts with cranes and lifting equipment, planned and supervised.",
      "عمليات الرفع بالرافعات ومعدات الرفع، مخططة ومراقبة.",
    ),
    content: content({
      fields: [
        number("load_weight", t("Load weight", "وزن الحمولة"), "t"),
        {
          key: "crane_type",
          label: t("Crane type", "نوع الرافعة"),
          kind: "text",
          required: true,
        },
        choice("lift_category", t("Lift category", "فئة الرفع"), [
          ["routine", "Routine", "روتيني"],
          ["complex", "Complex", "معقد"],
          ["critical", "Critical", "حرج"],
        ]),
      ],
      request: [
        note(
          "lf_appointed_person",
          "Appointed person (name)",
          "الشخص المعيّن (الاسم)",
        ),
      ],
      activation: [
        confirm("lf_plan_briefed", "Lift plan briefed", "شرح خطة الرفع"),
        confirm(
          "lf_certificates",
          "Crane and lifting gear certificates valid",
          "شهادات الرافعة ومعدات الرفع سارية",
        ),
        confirm(
          "lf_outriggers",
          "Outriggers on pads",
          "الأرجل الداعمة على القواعد",
        ),
        confirm("lf_exclusion", "Exclusion zone set", "تحديد المنطقة المحظورة"),
        reading("lf_wind", "Wind speed", "سرعة الرياح", "km/h", {
          min: 0,
          max: 38,
          decimals: 0,
          recheck: true,
        }),
      ],
      closure: [
        confirm("lf_gear_stored", "Lifting gear stored", "تخزين معدات الرفع"),
        confirm(
          "lf_exclusion_removed",
          "Exclusion zone removed",
          "إزالة المنطقة المحظورة",
        ),
      ],
      slots: [
        { key: "lift_plan", name: t("Lift plan", "خطة الرفع"), required: true },
      ],
    }),
  },
];
