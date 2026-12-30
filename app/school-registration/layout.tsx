import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'Register Your School',
  description: 'Register your school with EL LEARNERS to manage school operations, assessments, attendance, fees, results, and parent communication.',
  alternates: { canonical: '/school-registration' },
}

export default function SchoolRegistrationLayout({ children }: { children: ReactNode }) {
  return children
}
