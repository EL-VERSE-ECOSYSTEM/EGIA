"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { subscribeToTables, unsubscribeFromTable } from "@/lib/supabase/client";
import type { RealtimeTable } from "@/types/database.types";

const tablesByRole: Record<string, RealtimeTable[]> = {
  student: [
    "assessment", "assessment_result", "notification", "attendance", "library_books",
    "message", "conversation", "conversation_participant", "assessment_schedule",
    "student_badges", "payment", "school", "nigerian_banks", "system_settings",
    "cbt_attempt", "student_gifts", "fee_structure", "report_card", "disciplinary_records",
    "payment_installment", "adult_education_classes", "online_prep_lessons", "school_calendar_event",
    "dispute", "dispute_message", "support_ticket", "support_ticket_replies",
    "cbt_sessions", "student_answer", "study_video", "study_video_reply", "book_borrowings"
  ],
  teacher: [
    "assessment", "assessment_result", "attendance", "message", "notification",
    "conversation", "conversation_participant", "library_books", "assessment_schedule",
    "school", "nigerian_banks", "system_settings", "teacher_attendance",
    "teacher_leave_requests", "teacher_leave_balance", "teacher_salary_deductions",
    "teacher_wallet", "teacher_request", "report_card", "disciplinary_records",
    "academic_session", "term", "payment", "fee_structure", "payment_installment",
    "adult_education_classes", "online_prep_lessons", "school_calendar_event",
    "dispute", "dispute_message", "support_ticket", "support_ticket_replies",
    "cbt_sessions", "student_answer", "study_video", "study_video_reply", "book_borrowings",
    "teacher_on_subject", "subject", "timetables", "promotion_history"
  ],
  parent: [
    "assessment_result", "payment", "message", "notification", "attendance",
    "conversation", "conversation_participant", "fee_structure", "library_books",
    "student", "school", "nigerian_banks", "system_settings", "report_card",
    "disciplinary_records", "student_gifts", "payment_installment",
    "adult_education_classes", "online_prep_lessons", "school_calendar_event",
    "dispute", "dispute_message", "support_ticket", "support_ticket_replies",
    "study_video", "study_video_reply", "book_borrowings"
  ],
  admin: [
    "student", "teacher", "parent", "assessment", "assessment_result", "payment",
    "notification", "library_books", "message", "conversation", "conversation_participant",
    "invitations", "fee_structure", "school", "audit_log", "assessment_logs",
    "school_payment_config", "nigerian_banks", "system_settings", "teacher_attendance",
    "teacher_leave_requests", "teacher_leave_balance", "teacher_salary_deductions",
    "teacher_wallet", "teacher_request", "academic_session", "term", "disciplinary_records",
    "payment_receipt_uploads", "school_admin_roles", "dispute", "dispute_message",
    "payment_installment", "adult_education_classes", "online_prep_lessons", "school_calendar_event",
    "cbt_sessions", "student_answer", "study_video", "study_video_reply", "book_borrowings",
    "teacher_on_subject", "subject", "timetables", "promotion_history", "wallet_account", "wallet_transaction"
  ],
  "super-admin": [
    "school_registration_application", "school", "user", "student", "teacher", "parent",
    "assessment", "assessment_result", "payment", "notification", "library_books",
    "message", "conversation", "conversation_participant", "invitations", "fee_structure",
    "support_ticket", "support_ticket_replies", "audit_log", "assessment_logs",
    "nigerian_banks", "system_settings", "transaction_ledger", "student_gifts",
    "disciplinary_records", "dispute", "dispute_message", "teacher_wallet", "teacher_request",
    "payment_installment", "adult_education_classes", "online_prep_lessons", "school_calendar_event",
    "cbt_sessions", "student_answer", "study_video", "study_video_reply", "book_borrowings",
    "teacher_on_subject", "subject", "timetables", "promotion_history", "wallet_account", "wallet_transaction"
  ],
  "super_admin": [
    "school_registration_application", "school", "user", "student", "teacher", "parent",
    "assessment", "assessment_result", "payment", "notification", "library_books",
    "message", "conversation", "conversation_participant", "invitations", "fee_structure",
    "support_ticket", "support_ticket_replies", "audit_log", "assessment_logs",
    "nigerian_banks", "system_settings", "transaction_ledger", "student_gifts",
    "disciplinary_records", "dispute", "dispute_message", "teacher_wallet", "teacher_request",
    "payment_installment", "adult_education_classes", "online_prep_lessons", "school_calendar_event",
    "cbt_sessions", "student_answer", "study_video", "study_video_reply", "book_borrowings",
    "teacher_on_subject", "subject", "timetables", "promotion_history", "wallet_account", "wallet_transaction"
  ],
};

/** Refreshes the server-rendered dashboard data after relevant Postgres events. */
export function DashboardRealtimeSync({ role }: { role?: "admin" | "teacher" | "parent" | "student" | "super-admin" | "super_admin" | string }) {
  const router = useRouter();
  const timer = useRef<number | undefined>(undefined);
  const refresh = useCallback(() => {
    if (typeof window === "undefined" || timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      window.dispatchEvent(new CustomEvent("el:dashboard-realtime-change"));
      router.refresh();
    }, 150);
  }, [router]);
  const safeRole = (role || "admin").toLowerCase();
  const tables = tablesByRole[safeRole] || tablesByRole.admin;

  useEffect(() => {
    const channel = subscribeToTables(tables, () => refresh(), (table, status) => {
      console.warn(`Realtime channel status for table ${table}: ${status}.`);
    });
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.clearTimeout(timer.current);
      timer.current = undefined;
      void unsubscribeFromTable(channel);
    };
  }, [refresh, tables]);

  return null;
}
