/**
 * T-185: the sentence of every notification in both languages (ICU message format). The app and the
 * emails use this one source. `notification-sentence.ts` fills in the values.
 */
export const NOTIFICATION_TEXTS = {
  memberAdded: {
    en: 'You were added to {project} as {role}.',
    ar: 'تمت إضافتك إلى {project} بدور {role}.',
  },
  memberJoined: {
    en: '{member} joined {project} as {role}.',
    ar: 'انضم {member} إلى {project} بدور {role}.',
  },
  memberRoleChanged: {
    en: 'Your role on {project} is now {role}.',
    ar: 'دورك في {project} الآن هو {role}.',
  },
  memberRemoved: {
    en: 'You were removed from {project}.',
    ar: 'تمت إزالتك من {project}.',
  },
  accessEndingSelf: {
    en: 'Your access to {project} ends on {date}.',
    ar: 'ينتهي وصولك إلى {project} في {date}.',
  },
  accessEndingOther: {
    en: "{member}'s access to {project} ends on {date}.",
    ar: 'ينتهي وصول {member} إلى {project} في {date}.',
  },
  companyRoleChanged: {
    en: 'Your company role is now {role}.',
    ar: 'دورك في الشركة الآن هو {role}.',
  },
  statusChanged: {
    en: '{project} is now {status}.',
    ar: 'أصبحت حالة {project}: {status}.',
  },
  archived: {
    en: '{project} was archived. It is read-only now.',
    ar: 'تمت أرشفة {project}، وهو الآن للقراءة فقط.',
  },
  restored: {
    en: '{project} was restored ({status}).',
    ar: 'تمت استعادة {project} ({status}).',
  },
  permissionsChanged: {
    en: 'The permissions of the {role} role were changed.',
    ar: 'تم تغيير صلاحيات دور {role}.',
  },
  permissionsReset: {
    en: 'The permissions of the {role} role were reset to the default.',
    ar: 'تمت إعادة صلاحيات دور {role} إلى الوضع الافتراضي.',
  },
  userLocked: {
    en: "{user}'s account was locked after too many failed sign-ins.",
    ar: 'تم قفل حساب {user} بعد محاولات دخول فاشلة كثيرة.',
  },
  subscriptionReminder: {
    en: '{reminder, select, trial_ending {Your free trial ends in {days, plural, one {# day} other {# days}}.} trial_ended {Your free trial has ended. The workspace is read-only until payment.} renewal_due {Your subscription renews in {days, plural, one {# day} other {# days}}.} grace_started {Your subscription has ended. Pay before {date} to keep full access.} grace_ending {The grace period ends in {days, plural, one {# day} other {# days}}.} read_only_started {The workspace is read-only until the subscription is paid.} other {Subscription reminder.}}',
    ar: '{reminder, select, trial_ending {تنتهي الفترة التجريبية خلال {days, plural, one {يوم واحد} two {يومين} few {# أيام} many {# يومًا} other {# يوم}}.} trial_ended {انتهت الفترة التجريبية. مساحة العمل للقراءة فقط حتى الدفع.} renewal_due {يتجدد اشتراكك خلال {days, plural, one {يوم واحد} two {يومين} few {# أيام} many {# يومًا} other {# يوم}}.} grace_started {انتهى اشتراكك. ادفع قبل {date} للحفاظ على الوصول الكامل.} grace_ending {تنتهي فترة السماح خلال {days, plural, one {يوم واحد} two {يومين} few {# أيام} many {# يومًا} other {# يوم}}.} read_only_started {مساحة العمل للقراءة فقط حتى دفع الاشتراك.} other {تذكير بالاشتراك.}}',
  },
  workforceDigest: {
    en: '{count, plural, one {# workforce item needs attention} other {# workforce items need attention}}: {expired} expired, {expiring} expiring, {ending} assignments ending.',
    ar: '{count, plural, one {عنصر واحد في القوى العاملة يحتاج إلى متابعة} two {عنصران في القوى العاملة يحتاجان إلى متابعة} few {# عناصر في القوى العاملة تحتاج إلى متابعة} many {# عنصرًا في القوى العاملة تحتاج إلى متابعة} other {# عنصر في القوى العاملة تحتاج إلى متابعة}}: منتهية {expired}، تقترب من الانتهاء {expiring}، تعيينات تنتهي {ending}.',
  },
  workforceRecordExpiring: {
    en: '{days, plural, =0 {Your {record} expires today.} one {Your {record} expires in # day ({date}).} other {Your {record} expires in # days ({date}).}}',
    ar: '{days, plural, =0 {ينتهي {record} الخاص بك اليوم.} one {ينتهي {record} الخاص بك خلال يوم واحد ({date}).} two {ينتهي {record} الخاص بك خلال يومين ({date}).} few {ينتهي {record} الخاص بك خلال # أيام ({date}).} other {ينتهي {record} الخاص بك خلال # يومًا ({date}).}}',
  },
  workforceAssigned: {
    en: 'You were assigned to {project} as {position} from {date}.',
    ar: 'تم تعيينك في {project} بمسمى {position} اعتبارًا من {date}.',
  },
  workforceSuspended: {
    en: '{member} was suspended from {date} ({project}).',
    ar: 'تم إيقاف {member} اعتبارًا من {date} ({project}).',
  },
  action_assigned: {
    en: 'You were assigned {ref} “{title}”.',
    ar: 'أُسند إليك الإجراء {ref} «{title}».',
  },
  action_unassigned: {
    en: '{ref} “{title}” was reassigned to someone else.',
    ar: 'أُعيد إسناد الإجراء {ref} «{title}» إلى شخص آخر.',
  },
  action_collaborator_added: {
    en: 'You were added to {ref} “{title}”.',
    ar: 'أُضفت مشاركًا في الإجراء {ref} «{title}».',
  },
  action_due_tomorrow: {
    en: '{ref} “{title}” is due tomorrow.',
    ar: 'الإجراء {ref} «{title}» مستحق غدًا.',
  },
  action_overdue: {
    en: '{ref} “{title}” is overdue by {days, plural, one {# day} other {# days}}.',
    ar: 'الإجراء {ref} «{title}» متأخر {days, plural, one {يومًا واحدًا} two {يومين} few {# أيام} other {# يومًا}}.',
  },
  action_due_digest: {
    en: 'Your actions: {dueToday} due today, {overdue} overdue{critical, plural, =0 {} other { (# critical)}}.',
    ar: 'إجراءاتك: المستحقة اليوم {dueToday}، المتأخرة {overdue}{critical, plural, =0 {} other { (منها # حرجة)}}.',
  },
  action_verification_needed: {
    en: '{ref} “{title}” is completed and needs verification.',
    ar: 'تم إنجاز الإجراء {ref} «{title}» وهو بحاجة إلى تحقق.',
  },
  action_sent_back: {
    en: '{ref} “{title}” was sent back: {reason}',
    ar: 'أُعيد الإجراء {ref} «{title}»: {reason}',
  },
  action_verified: {
    en: '{ref} “{title}” was verified.',
    ar: 'تم التحقق من الإجراء {ref} «{title}».',
  },
  action_closed: {
    en: '{ref} “{title}” was closed.',
    ar: 'أُغلق الإجراء {ref} «{title}».',
  },
  action_voided: {
    en: '{ref} “{title}” was voided: {reason}',
    ar: 'أُبطل الإجراء {ref} «{title}»: {reason}',
  },
  action_due_date_changed: {
    en: 'The due date of {ref} “{title}” is now {date}.',
    ar: 'أصبح تاريخ استحقاق الإجراء {ref} «{title}» {date}.',
  },
  action_comment_added: {
    en: '{count, plural, one {New comment} other {# new comments}} on {ref} “{title}”.',
    ar: '{count, plural, one {تعليق جديد} two {تعليقان جديدان} few {# تعليقات جديدة} other {# تعليقًا جديدًا}} على الإجراء {ref} «{title}».',
  },
  action_owner_lost_access: {
    en: 'The owner of {ref} “{title}” can no longer see the project. Reassign it.',
    ar: 'لم يعد مسؤول الإجراء {ref} «{title}» يرى المشروع. أعد إسناده.',
  },
  sync_conflict: {
    en: 'Your offline change to {record} was changed by someone else meanwhile. Review both versions.',
    ar: 'عدّل شخص آخر {record} بعد تغييرك دون اتصال. راجع النسختين.',
  },
  sync_conflict_again: {
    en: 'Reminder: your offline change to {record} still needs review.',
    ar: 'تذكير: ما زال تغييرك دون اتصال على {record} بحاجة إلى مراجعة.',
  },
  inspection_assigned: {
    en: 'Inspection {ref} ({template}) is planned for you on {date}.',
    ar: 'التفتيش {ref} ({template}) مخطط لك في {date}.',
  },
  inspection_unassigned: {
    en: 'Inspection {ref} ({template}) was given to someone else.',
    ar: 'أُسند التفتيش {ref} ({template}) إلى شخص آخر.',
  },
  inspection_submitted: {
    en: 'Inspection {ref} ({template}) was submitted and waits for review.',
    ar: 'أُرسل التفتيش {ref} ({template}) وينتظر المراجعة.',
  },
  inspection_returned: {
    en: 'Inspection {ref} was returned to you: {reason}',
    ar: 'أُعيد إليك التفتيش {ref}: {reason}',
  },
  inspection_approved: {
    en: 'Inspection {ref} ({template}) was approved.',
    ar: 'اعتُمد التفتيش {ref} ({template}).',
  },
  inspection_closed: {
    en: 'Inspection {ref} ({template}) is closed.',
    ar: 'أُغلق التفتيش {ref} ({template}).',
  },
  inspection_cancelled: {
    en: 'Inspection {ref} was cancelled: {reason}',
    ar: 'أُلغي التفتيش {ref}: {reason}',
  },
  inspection_overdue: {
    en: 'Inspection {ref} ({template}) planned for {date} is overdue.',
    ar: 'التفتيش {ref} ({template}) المخطط في {date} متأخر.',
  },
  inspection_review_waiting: {
    en: '{count, plural, one {# inspection waits} other {# inspections wait}} for your review.',
    ar: '{count, plural, one {تفتيش واحد ينتظر} two {عمليتا تفتيش تنتظران} few {# عمليات تفتيش تنتظر} other {# عملية تفتيش تنتظر}} مراجعتك.',
  },
  inspection_comment_added: {
    en: 'New comment on inspection {ref}.',
    ar: 'تعليق جديد على التفتيش {ref}.',
  },
  safety_event_reported: {
    en: 'New safety report {ref}: {title}',
    ar: 'بلاغ سلامة جديد {ref}: {title}',
  },
  safety_event_high_reported: {
    en: 'High severity report {ref}: {title}',
    ar: 'بلاغ عالي الخطورة {ref}: {title}',
  },
  safety_event_critical_reported: {
    en: 'Urgent — critical report {ref}: {title}',
    ar: 'عاجل — بلاغ حرج {ref}: {title}',
  },
  safety_event_investigation_assigned: {
    en: 'You are investigating {ref}: {title}. Due {date}.',
    ar: 'أنت تحقق في {ref}: {title}. الموعد {date}.',
  },
  safety_event_investigation_unassigned: {
    en: 'You are no longer investigating {ref}.',
    ar: 'لم تعد تحقق في {ref}.',
  },
  safety_event_investigation_completed: {
    en: 'The investigation of {ref} is complete.',
    ar: 'اكتمل التحقيق في {ref}.',
  },
  safety_event_verification_ready: {
    en: '{ref} is ready to close: every action is done.',
    ar: '{ref} جاهز للإغلاق: أُنجزت جميع الإجراءات.',
  },
  safety_event_returned: {
    en: 'The investigation of {ref} was returned to you: {reason}',
    ar: 'أُعيد إليك التحقيق في {ref}: {reason}',
  },
  safety_event_closed: {
    en: '{ref} was closed. See the outcome.',
    ar: 'أُغلق {ref}. اطّلع على النتيجة.',
  },
  safety_event_voided: {
    en: 'Your report {ref} was voided: {reason}',
    ar: 'أُبطل بلاغك {ref}: {reason}',
  },
  safety_event_investigation_overdue: {
    en: 'The investigation of {ref} is overdue.',
    ar: 'تأخر التحقيق في {ref}.',
  },
  safety_event_review_waiting: {
    en: '{count, plural, one {# safety report is} other {# safety reports are}} waiting for review.',
    ar: '{count, plural, one {بلاغ سلامة واحد بانتظار المراجعة} other {# بلاغات سلامة بانتظار المراجعة}}.',
  },
  safety_event_comment_added: {
    en: 'New comment on {ref}.',
    ar: 'تعليق جديد على {ref}.',
  },
  risk_assessment_submitted: {
    en: '{ref} is waiting for your approval: {title}',
    ar: '{ref} بانتظار اعتمادك: {title}',
  },
  risk_assessment_approved: {
    en: '{ref} was approved: {title}',
    ar: 'تم اعتماد {ref}: {title}',
  },
  risk_assessment_returned: {
    en: '{ref} was returned to you: {title}',
    ar: 'أُعيد إليك {ref}: {title}',
  },
  risk_assessment_team_added: {
    en: 'You are on the team of {ref}: {title}',
    ar: 'أنت ضمن فريق {ref}: {title}',
  },
  risk_assessment_review_due: {
    en: '{ref} is due for review on {date}.',
    ar: 'موعد مراجعة {ref} هو {date}.',
  },
  risk_assessment_comment_added: {
    en: 'New comment on {ref}.',
    ar: 'تعليق جديد على {ref}.',
  },
  permit_submitted: {
    en: '{ref} ({type}) was submitted for {step}.',
    ar: 'أُرسل التصريح {ref} ({type}) إلى {step}.',
  },
  permit_approval_required: {
    en: '{ref} ({type}) needs your approval: {step}.',
    ar: 'التصريح {ref} ({type}) بحاجة لاعتمادك: {step}.',
  },
  permit_changes_requested: {
    en: 'Changes were requested on {ref}: {reason}',
    ar: 'طُلبت تعديلات على التصريح {ref}: {reason}',
  },
  permit_rejected: {
    en: '{ref} was rejected: {reason}',
    ar: 'رُفض التصريح {ref}: {reason}',
  },
  permit_approved: {
    en: '{ref} ({type}) was approved.',
    ar: 'تم اعتماد التصريح {ref} ({type}).',
  },
  permit_activated: {
    en: '{ref} ({type}) is in force until {end}.',
    ar: 'التصريح {ref} ({type}) ساري حتى {end}.',
  },
  permit_suspended: {
    en: '{ref} was suspended: {reason}',
    ar: 'أُوقف التصريح {ref}: {reason}',
  },
  permit_resumed: {
    en: '{ref} was resumed.',
    ar: 'استؤنف التصريح {ref}.',
  },
  permit_extended: {
    en: '{ref} was extended until {end}.',
    ar: 'مُدد التصريح {ref} حتى {end}.',
  },
  permit_closure_requested: {
    en: 'Closure of {ref} was requested.',
    ar: 'طُلب إغلاق التصريح {ref}.',
  },
  permit_closed: {
    en: '{ref} was closed.',
    ar: 'أُغلق التصريح {ref}.',
  },
  permit_expiring: {
    en: '{ref} ({type}) ends at {end}.',
    ar: 'ينتهي التصريح {ref} ({type}) في {end}.',
  },
  permit_expired: {
    en: '{ref} ({type}) has expired.',
    ar: 'انتهى التصريح {ref} ({type}).',
  },
  permit_risk_assessment_changed: {
    en: 'A risk assessment linked to {ref} changed. Check the link.',
    ar: 'تغير تقييم مخاطر مرتبط بالتصريح {ref}. راجع الربط.',
  },
  permit_comment_added: {
    en: 'New comment on {ref}.',
    ar: 'تعليق جديد على التصريح {ref}.',
  },
  toolbox_talk_confirmation_requested: {
    en: 'Confirm you attended the toolbox talk {ref} ({topic}) on {date}.',
    ar: 'أكّد حضورك الحديث التوعوي {ref} ({topic}) بتاريخ {date}.',
  },
  toolbox_talk_completed: {
    en: 'The toolbox talk {ref} ({topic}) was completed.',
    ar: 'اكتمل الحديث التوعوي {ref} ({topic}).',
  },
  ppe_expiring: {
    en: '{count, plural, one {# PPE item expires} other {# PPE items expire}} soon on {project}.',
    ar: 'تنتهي صلاحية {count, plural, one {قطعة واحدة} two {قطعتين} few {# قطع} many {# قطعة} other {# قطعة}} من معدات الوقاية قريبًا في {project}.',
  },
  ppe_expired: {
    en: '{count, plural, one {# PPE item has expired} other {# PPE items have expired}} on {project}.',
    ar: 'انتهت صلاحية {count, plural, one {قطعة واحدة} two {قطعتين} few {# قطع} many {# قطعة} other {# قطعة}} من معدات الوقاية في {project}.',
  },
  ppe_low_stock: {
    en: '{item} {size} is low on {project}: {onHand} left.',
    ar: 'مخزون {item} {size} منخفض في {project}: بقي {onHand}.',
  },
  equipment_inspection_due: {
    en: '{count, plural, one {# inspection is} other {# inspections are}} due soon for equipment on {project}.',
    ar: 'تفتيش مستحق قريبًا للمعدات في {project}: {count}.',
  },
  equipment_inspection_overdue: {
    en: '{count, plural, one {# inspection is} other {# inspections are}} overdue for equipment on {project}.',
    ar: 'تفتيش متأخر للمعدات في {project}: {count}.',
  },
  equipment_certificate_expiring: {
    en: '{count, plural, one {# equipment certificate expires} other {# equipment certificates expire}} soon on {project}.',
    ar: '{count, plural, one {شهادة واحدة} two {شهادتان} few {# شهادات} many {# شهادة} other {# شهادة}} للمعدات تنتهي قريبًا في {project}.',
  },
  equipment_certificate_expired: {
    en: '{count, plural, one {# equipment certificate has} other {# equipment certificates have}} expired on {project}.',
    ar: '{count, plural, one {شهادة واحدة} two {شهادتان} few {# شهادات} many {# شهادة} other {# شهادة}} للمعدات انتهت صلاحيتها في {project}.',
  },
  equipment_unavailable: {
    en: 'Do not use {equipment} ({project}). It was taken out of service.',
    ar: 'لا تستخدم {equipment} ({project}). أُوقفت عن الاستخدام.',
  },
  equipment_released: {
    en: '{equipment} is back in service ({project}).',
    ar: 'عادت {equipment} إلى الخدمة ({project}).',
  },
  listSeparator: {
    en: ', ',
    ar: '، ',
  },
  safety_event_significant_spill: {
    en: 'Significant spill: {ref} {title}. It needs an investigation.',
    ar: 'انسكاب جسيم: {ref} {title}. يحتاج إلى تحقيق.',
  },
  emergency_plan_submitted: {
    en: 'The emergency plan of {project} (revision {revision}) is waiting for approval.',
    ar: 'خطة الطوارئ في {project} (المراجعة {revision}) بانتظار الاعتماد.',
  },
  emergency_plan_returned: {
    en: 'The emergency plan of {project} (revision {revision}) was returned: {reason}',
    ar: 'أُعيدت خطة الطوارئ في {project} (المراجعة {revision}): {reason}',
  },
  emergency_plan_approved: {
    en: 'The emergency plan of {project} is approved (revision {revision}). Read it.',
    ar: 'اعتُمدت خطة الطوارئ في {project} (المراجعة {revision}). اقرأها.',
  },
  emergency_plan_review_due: {
    en: 'The emergency plan of {project} is due for review soon.',
    ar: 'موعد مراجعة خطة الطوارئ في {project} قريب.',
  },
  emergency_plan_review_overdue: {
    en: 'The review of the emergency plan of {project} is overdue.',
    ar: 'تأخرت مراجعة خطة الطوارئ في {project}.',
  },
  emergency_drill_planned: {
    en: 'You help run the drill {drill} on {project}.',
    ar: 'تشارك في إدارة التمرين {drill} في {project}.',
  },
  emergency_drill_closed: {
    en: 'The drill {drill} on {project} is closed.',
    ar: 'أُغلق التمرين {drill} في {project}.',
  },
  emergency_drill_due: {
    en: 'A drill is due soon on {project}: {drills}.',
    ar: 'تمرين مستحق قريبًا في {project}: {drills}.',
  },
  emergency_drill_overdue: {
    en: 'A drill is overdue on {project}: {drills}.',
    ar: 'تمرين متأخر في {project}: {drills}.',
  },
  emergency_drill_not_recorded: {
    en: 'The planned drill {drill} on {project} has no record yet.',
    ar: 'لم يُسجل بعد التمرين المخطط {drill} في {project}.',
  },
  emergency_response_started: {
    en: 'Emergency on {project}: {response}.',
    ar: 'حالة طوارئ في {project}: {response}.',
  },
  emergency_response_closed: {
    en: 'The response log {response} on {project} is closed.',
    ar: 'أُغلق سجل الاستجابة {response} في {project}.',
  },
  document_version_added: {
    en: 'Version {version} of {document} is available.',
    ar: 'يتوفر الإصدار {version} من {document}.',
  },
  report_ready: {
    en: '{format, select, xlsx {Your Excel file is ready} other {Your PDF is ready}}: {report}.',
    ar: '{format, select, xlsx {ملف Excel جاهز} other {ملف PDF جاهز}}: {report}.',
  },
  report_failed: {
    en: "{format, select, xlsx {Your Excel file couldn''t be made} other {Your PDF couldn''t be made}}: {report}.",
    ar: '{format, select, xlsx {تعذّر إعداد ملف Excel} other {تعذّر إعداد ملف PDF}}: {report}.',
  },
  userSuspended: {
    en: '{user} was suspended and can’t sign in.',
    ar: 'تم إيقاف {user} ولا يمكنه تسجيل الدخول.',
  },
  userArchived: {
    en: '{user} was archived and can’t sign in.',
    ar: 'تمت أرشفة {user} ولا يمكنه تسجيل الدخول.',
  },
  trialExtended: {
    en: 'Your trial was extended. It ends on {date}.',
    ar: 'تم تمديد فترتكم التجريبية. تنتهي في {date}.',
  },
  // Sprint 19 (US-073, US-074)
  inspection_planned_tomorrow: {
    en: 'Your inspection {template} on {project} is planned for tomorrow ({date}).',
    ar: 'تفتيشك {template} في {project} مخطط له غدًا ({date}).',
  },
  toolbox_talk_tomorrow: {
    en: 'Your toolbox talk {ref} ({topic}) is tomorrow ({date}).',
    ar: 'الحديث التوعوي {ref} ({topic}) الذي تقدمه موعده غدًا ({date}).',
  },
  project_end_date_passed: {
    en: '{project} passed its expected completion date ({date}). Change the date, or set the project to Completed.',
    ar: 'تجاوز {project} تاريخ الإنجاز المتوقع ({date}). غيّر التاريخ أو اجعل حالة المشروع «مكتمل».',
  },
  document_expiring: {
    en: '{count, plural, one {{days, plural, =0 {Document {document} expires today ({date}).} other {Document {document} expires soon ({date}).}}} other {# documents expire soon in {library}.}}',
    ar: '{count, plural, one {{days, plural, =0 {ينتهي المستند {document} اليوم ({date}).} other {ينتهي المستند {document} قريبًا ({date}).}}} other {مستندات تنتهي قريبًا في {library}: #.}}',
  },
  document_expired: {
    en: '{count, plural, one {Document {document} has expired ({date}).} other {# documents have expired in {library}.}}',
    ar: '{count, plural, one {انتهى المستند {document} ({date}).} other {مستندات منتهية في {library}: #.}}',
  },
  companyLibrary: {
    en: 'the company library',
    ar: 'مكتبة الشركة',
  },
} as const satisfies Record<string, { en: string; ar: string }>;

export type NotificationTextKey = keyof typeof NOTIFICATION_TEXTS;
