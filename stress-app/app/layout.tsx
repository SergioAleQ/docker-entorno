import './globals.css';

export const metadata = { title: 'Stress App - Servidor bajo estrés' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
