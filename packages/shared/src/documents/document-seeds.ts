/** US-076 (O-311): starter categories, added once per company. Names for PO review. */
export const DOCUMENT_CATEGORY_SEEDS: readonly {
  seedKey: string;
  nameEn: string;
  nameAr: string;
}[] = [
  { seedKey: "policy", nameEn: "Policy", nameAr: "سياسة" },
  { seedKey: "procedure", nameEn: "Procedure", nameAr: "إجراء" },
  { seedKey: "safety_plan", nameEn: "Safety plan", nameAr: "خطة السلامة" },
  {
    seedKey: "method_statement",
    nameEn: "Method statement",
    nameAr: "بيان طريقة العمل",
  },
  {
    seedKey: "drawings",
    nameEn: "Site layout and drawings",
    nameAr: "مخطط الموقع والرسومات",
  },
  {
    seedKey: "sds",
    nameEn: "Safety data sheet (SDS)",
    nameAr: "صحيفة بيانات السلامة",
  },
  {
    seedKey: "authority",
    nameEn: "Permit or licence from authority",
    nameAr: "تصريح أو رخصة من جهة رسمية",
  },
  {
    seedKey: "contract",
    nameEn: "Contract and insurance",
    nameAr: "عقد وتأمين",
  },
  { seedKey: "report", nameEn: "Report", nameAr: "تقرير" },
  { seedKey: "other", nameEn: "Other", nameAr: "أخرى" },
];
