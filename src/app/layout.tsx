import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CRM — рабочее место сотрудника",
  description: "CRM-система компании: лиды, сделки, контакты, компании, календарь, дела и задачи",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground font-sans">{children}</body>
    </html>
  );
}
