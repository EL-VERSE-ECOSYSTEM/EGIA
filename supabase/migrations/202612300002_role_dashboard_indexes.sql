-- Support the filters and sort orders used by role dashboards and lookups.
-- Existing school-only profile indexes cover the leading prefixes of these
-- composite indexes and remain in place for other call sites.
CREATE INDEX IF NOT EXISTS user_role_role_user_idx
  ON public.user_role (role, userid);

CREATE INDEX IF NOT EXISTS idx_student_school_class
  ON public.student (schoolid, class);

CREATE INDEX IF NOT EXISTS assessment_school_created_idx
  ON public.assessment (schoolid, "createdAt" DESC)
  WHERE status IN ('published', 'approved');

CREATE INDEX IF NOT EXISTS assessment_teacher_created_idx
  ON public.assessment ("createdBy", "createdAt" DESC)
  WHERE status IN ('published', 'approved');

CREATE INDEX IF NOT EXISTS assessment_result_student_assessment_idx
  ON public.assessment_result ("studentId", "assessmentId");

CREATE INDEX IF NOT EXISTS payment_school_status_created_idx
  ON public.payment (schoolid, status, createdat DESC);

CREATE INDEX IF NOT EXISTS payment_student_status_created_idx
  ON public.payment (studentid, status, createdat DESC);

CREATE INDEX IF NOT EXISTS class_teacher_idx
  ON public."class" ("teacherId");

CREATE INDEX IF NOT EXISTS class_school_name_idx
  ON public."class" ("schoolId", name);

CREATE INDEX IF NOT EXISTS notification_user_created_idx
  ON public.notification ("userId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS audit_log_user_created_idx
  ON public.audit_log ("userId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS school_createdat_desc_idx
  ON public.school (createdat DESC);

CREATE INDEX IF NOT EXISTS transaction_ledger_created_desc_idx
  ON public.transaction_ledger (created_at DESC);

CREATE INDEX IF NOT EXISTS transaction_ledger_school_created_desc_idx
  ON public.transaction_ledger (schoolid, created_at DESC);
