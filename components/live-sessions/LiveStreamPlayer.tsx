'use client'

import { Radio, Video } from 'lucide-react'

function embedUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl)
    if (url.hostname === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${url.pathname.slice(1)}`
    if (url.hostname === 'youtube.com' || url.hostname === 'www.youtube.com') {
      const id = url.searchParams.get('v') || url.pathname.match(/\/live\/([^/]+)/)?.[1]
      return id ? `https://www.youtube-nocookie.com/embed/${id}` : null
    }
  } catch { return null }
  return null
}

export function LiveStreamPlayer({ url, title, isLive }: { url: string | null; title: string; isLive: boolean }) {
  const embed = url ? embedUrl(url) : null
  const direct = url && /\.(mp4|m3u8)(\?|$)/i.test(url)
  return <div className="relative mx-auto aspect-[9/16] max-h-[72vh] w-full max-w-md overflow-hidden rounded-2xl bg-slate-950 text-white">
    {isLive && embed ? <iframe className="size-full" src={embed} title={title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      : isLive && direct ? <video className="size-full object-contain" src={url || undefined} controls playsInline />
        : <div className="grid size-full place-items-center px-7 text-center"><div><Video className="mx-auto size-10 text-fuchsia-300" /><span className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold"><Radio className={`size-3 ${isLive ? 'text-rose-400' : 'text-amber-300'}`} />{isLive ? 'STREAM READY' : 'STARTING SOON'}</span><h2 className="mt-3 text-xl font-bold">{title}</h2>{isLive && url && <a href={url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-10 items-center rounded-xl bg-fuchsia-600 px-4 text-sm font-semibold">Open stream</a>}</div></div>}
    {isLive && <span className="absolute left-3 top-3 rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white">LIVE</span>}
  </div>
}
