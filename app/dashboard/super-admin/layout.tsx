import type { ReactNode } from 'react'
import { requireDashboardRole } from '@/lib/auth/dashboard-access'
import { DashboardRealtimeSync } from '@/components/realtime/DashboardRealtimeSync'

export default async function SuperAdminDashboardLayout({ children }: { children: ReactNode }) {
  await requireDashboardRole(['SUPER_ADMIN'])
  return <><DashboardRealtimeSync role="super-admin" />{children}</>
}