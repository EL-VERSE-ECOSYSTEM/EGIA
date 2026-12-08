import type { ReactNode } from 'react'
import { requireDashboardRole } from '@/lib/auth/dashboard-access'
import { getSchoolSubscriptionState } from '@/lib/auth/school-subscription'
import { canSchoolAdminAccess } from '@/lib/auth/school-admin-permissions'
import { SchoolPaymentLockModal } from '@/components/admin/SchoolPaymentLockModal'
import { SchoolRenewalLock } from '@/components/admin/SchoolRenewalLock'

export default async function AdminDashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireDashboardRole(['ADMIN', 'SCHOOL_ADMIN', 'SUPER_ADMIN'])
  if (user.role !== 'SUPER_ADMIN') {
    const subscription = await getSchoolSubscriptionState(user.id)
    if (subscription?.lockedForRenewal) {
      const canPay = user.role === 'ADMIN' || canSchoolAdminAccess(user.adminLevel, 'update', 'school_settings')
      return <SchoolRenewalLock schoolId={subscription.schoolId} schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} dueAt={subscription.dueAt.toISOString()} canPay={canPay} />
    }
    if (subscription && subscription.paymentStatus !== 'PAID') {
      return <><SchoolPaymentLockModal schoolName={subscription.schoolName} adminEmail={subscription.adminEmail} schoolId={subscription.schoolId} paymentStatus={subscription.paymentStatus} paymentReference={null} />{children}</>
    }
  }
  return children
}
