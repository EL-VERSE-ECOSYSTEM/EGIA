const FALLBACK_SITE_ORIGIN = 'https://el-goodnews-academy.com'

export function getSiteOrigin() {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_SITE_URL
  if (!configuredUrl) return FALLBACK_SITE_ORIGIN

  try {
    const url = new URL(configuredUrl)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin
  } catch {
    return FALLBACK_SITE_ORIGIN
  }

  return FALLBACK_SITE_ORIGIN
}
