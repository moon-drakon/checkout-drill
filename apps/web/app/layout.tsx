import type { Metadata } from 'next'
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google'
import type { ReactNode } from 'react'
import './globals.css'

const sans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-plex-sans' })
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-plex-mono' })

const title = 'Checkout Drill'
const description = 'A fake payment gateway that fails on purpose, and a report of what your checkout does wrong.'
const reportUrl = 'https://moon-drakon.github.io/checkout-drill/'

/** Link previews need absolute addresses, so they always point at the published report. */
export const metadata: Metadata = {
  title,
  description,
  openGraph: {
    type: 'website',
    title,
    description,
    url: reportUrl,
    images: [{ url: `${reportUrl}og.png`, width: 1200, height: 630, alt: 'The naive shop fails all four drills. The safe shop passes all four.' }],
  },
  twitter: { card: 'summary_large_image' },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="bg-page font-sans text-ink">{children}</body>
    </html>
  )
}
