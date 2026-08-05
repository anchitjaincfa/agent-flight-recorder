import './globals.css';

export const metadata = {
  title: 'AI Agent Flight Recorder',
  description: 'History, observability, and safety controls for autonomous AI agents.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  );
}
