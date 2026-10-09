import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Neptrails Discovery and Sales Management System",
  description: "Standalone discovery and sales workflow management system.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
