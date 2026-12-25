import './globals.css';
import './market-workspace.css';
import './workspace-ui.css';
import './order-flow.css';

export const metadata = {
  icons: { icon: [{ url: '/tickspire.ico' }, { url: '/tickspire.svg', type: 'image/svg+xml' }], apple: '/tickspire.png' },
  title: 'Tickspire — MT5 Charting Workspace',
  description: 'Multi-chart market workspace and demo trading connected to MetaTrader 5'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
