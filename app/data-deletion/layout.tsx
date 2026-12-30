import type { Metadata } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'Request Account Data Deletion',
  description: 'Learn how to request deletion of personal data associated with an EL LEARNERS account.',
  alternates: { canonical: '/data-deletion' },
}

export default function DataDeletionLayout({ children }: { children: ReactNode }) {
  return children
}
