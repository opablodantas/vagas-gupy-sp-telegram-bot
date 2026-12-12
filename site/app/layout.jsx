import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import './globals.css';

export const metadata = {
  title: 'Vagas Gupy — vagas novas em tempo real',
  description: 'As vagas mais recentes publicadas na Gupy, atualizadas a cada poucos minutos. Filtre por cargo, estado, cidade, data e modelo de trabalho.',
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#2F5BEA' };

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
