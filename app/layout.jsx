import './globals.css';
import './app.css';

export const metadata = {
  title: 'CyberOne · Reception',
  description: 'Voice-first virtual receptionist for the CyberOne lobby kiosk.',
  icons: { icon: '/favicon.svg' },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#1A1818',
};

/**
 * Root layout. Intentionally lean — the kiosk is a single-page app driven
 * by a state machine inside `app/page.jsx`. We don't add a <ThemeProvider>
 * here because the existing KioskThemeProvider is a client context that
 * lives inside the page.
 */
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
