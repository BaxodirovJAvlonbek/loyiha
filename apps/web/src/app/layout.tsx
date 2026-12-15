import type { ReactNode } from 'react';
import './globals.css';
import './hotel.css';
import './phase3.css';
import './phase4.css';
import './phase5.css';
import './phase6.css';
import './premium.css';
import './tariffs.css';
export const metadata = { title: 'HotelOS', description: 'Mehmonxona boshqaruv tizimi' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="uz-Latn"><body>{children}</body></html>;
}
