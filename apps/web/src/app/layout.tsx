import type { Metadata, Viewport } from 'next';
import '../styles/globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: {
    default: 'VesteAI — Guarda-Roupa Inteligente com Provador Virtual 3D',
    template: '%s | VesteAI',
  },
  description:
    'Organize seu guarda-roupa, crie avatares 3D personalizados, experimente looks virtualmente e receba recomendações inteligentes baseadas no clima e ocasião.',
  keywords: ['guarda-roupa', 'moda', 'provador virtual', 'avatar 3D', 'looks', 'estilo', 'roupas'],
  authors: [{ name: 'VesteAI Team' }],
  creator: 'VesteAI',
  publisher: 'VesteAI',
  formatDetection: { email: false, address: false, telephone: false },
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'),
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    url: '/',
    siteName: 'VesteAI',
    title: 'VesteAI — Guarda-Roupa Inteligente',
    description:
      'Organize seu guarda-roupa, crie avatares 3D personalizados e experimente looks virtualmente.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'VesteAI — Guarda-Roupa Inteligente',
    description:
      'Organize seu guarda-roupa, crie avatares 3D personalizados e experimente looks virtualmente.',
  },
  icons: {
    icon: '/favicon.svg',
    shortcut: '/favicon.svg',
    apple: '/favicon.svg',
  },
  manifest: '/site.webmanifest',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fdfbf7' },
    { media: '(prefers-color-scheme: dark)', color: '#1e1e1e' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/*
          Fonts are loaded via <link> instead of next/font/google so the build does
          not depend on network access. The CSS variables below are consumed by
          Tailwind's fontFamily config.
        */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap"
        />
      </head>
      <body className="min-h-screen bg-background font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
