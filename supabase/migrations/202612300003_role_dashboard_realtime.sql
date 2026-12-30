-- Ensure every table used by role dashboards is part of Supabase Realtime.
-- Missing tables are skipped for installations that have not deployed that
-- feature, and existing publication members are left unchanged.
DO $$
DECLARE
  realtime_table text;
BEGIN
  FOREACH realtime_table IN ARRAY ARRAY[
    'user', 'student', 'teacher', 'parent', 'school',
    'school_registration_application', 'school_admin_roles',
    'assessment', 'assessment_result', 'assessment_logs', 'assessment_schedule',
    'attendance', 'teacher_attendance', 'teacher_leave_requests',
    'teacher_leave_balance', 'teacher_salary_deductions',
    'payment', 'payment_installment', 'payment_receipt_uploads', 'fee_structure',
    'transaction_ledger', 'teacher_wallet', 'teacher_request', 'school_payment_config',
    'notification', 'library_books', 'message', 'conversation',
    'conversation_participant', 'invitations', 'support_ticket',
    'support_ticket_replies', 'audit_log', 'nigerian_banks', 'system_settings',
    'student_gifts', 'disciplinary_records', 'dispute', 'dispute_message',
    'report_card', 'cbt_attempt', 'student_badges', 'academic_session', 'term',
    'adult_education_classes', 'online_prep_lessons', 'school_calendar_event',
    'cbt_sessions', 'student_answer', 'study_video', 'study_video_reply',
    'book_borrowings', 'teacher_on_subject', 'subject', 'timetables',
    'promotion_history', 'wallet_account', 'wallet_transaction'
  ] LOOP
    IF to_regclass(format('public.%I', realtime_table)) IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM pg_publication
        WHERE pubname = 'supabase_realtime'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = realtime_table
      )
    THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', realtime_table);
    END IF;
  END LOOP;
END $$;
