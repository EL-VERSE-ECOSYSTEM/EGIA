import { MetadataRoute } from 'next'
import { getSiteOrigin } from '@/lib/seo/site-url'

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getSiteOrigin()
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/llms.txt', '/llms-full.txt'],
      disallow: [
        '/admin',
        '/api/',
        '/auth/',
        '/dashboard',
        '/invite/',
        '/payment/',
        '/registration-payment-pending',
        '/registration-waiting-room',
        '/setup-role',
        '/sign-in',
        '/sign-up',
        '/dashboard-redirect',
        '/lock-wallet',
        '/vtu',
        '/todos',
        '/sentry-example-page',
        '/parent',
        '/student',
        '/teacher',
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  }
}
