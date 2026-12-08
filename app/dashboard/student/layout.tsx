import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { requireDashboardRole } from '@/lib/auth/dashboard-access'
import { db } from '@/lib/db'
import { student } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { getSchoolSubscriptionState } from '@/lib/auth/school-subscription'
import { SchoolRenewalLock } from '@/components/admin/SchoolRenewalLock'
import { SchoolAccessLocked } from '@/components/auth/SchoolAccessLocked'

export default async function StudentDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireDashboardRole(['STUDENT', 'PUPIL', 'SUPER_ADMIN'])
  if (user.role !== 'SUPER_ADMIN') {
    const profile = await db.query.student.findFirst({
      where: eq(student.userId, user.id),
      columns: { registrationStatus: true, registrationPaid: true },
    })
    if (profile && profile.registrationStatus === 'PENDING_PAYMENT' && !profile.registrationPaid) {
      redirect('/registration-payment-pending')
    }
    const subscription = await getSchoolSubscriptionState(user.id)
    if (subscription?.lockedForRenewal) return <SchoolRenewalLock schoolId={subscription.schoolId} schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} dueAt={subscription.dueAt.toISOString()} canPay={false} />
    if (subscription && subscription.paymentStatus !== 'PAID') return <SchoolAccessLocked schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} />
  }
  return children
}
