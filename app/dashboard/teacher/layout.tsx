import type { ReactNode } from 'react'
import { requireDashboardRole } from '@/lib/auth/dashboard-access'
import { getSchoolSubscriptionState } from '@/lib/auth/school-subscription'
import { SchoolRenewalLock } from '@/components/admin/SchoolRenewalLock'
import { SchoolAccessLocked } from '@/components/auth/SchoolAccessLocked'

export default async function TeacherDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireDashboardRole(['TEACHER', 'SUPER_ADMIN'])
  if (user.role !== 'SUPER_ADMIN') {
    const subscription = await getSchoolSubscriptionState(user.id)
    if (subscription?.lockedForRenewal) return <SchoolRenewalLock schoolId={subscription.schoolId} schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} dueAt={subscription.dueAt.toISOString()} canPay={false} />
    if (subscription && subscription.paymentStatus !== 'PAID') return <SchoolAccessLocked schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} />
  }
  return children
}
