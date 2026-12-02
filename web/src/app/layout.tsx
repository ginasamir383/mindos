import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MINDOS - Your Life. Your Mind. Your AI.",
  description: "AI Personal Life Operating System",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
