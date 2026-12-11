import type { Metadata } from "next";
import "@/styles/globals.css";
export const metadata: Metadata = { title: "MathViz · 数学实验室", description: "通过输入、操控与观察，探索高等数学。" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>): React.JSX.Element { return <html lang="zh-CN" data-math-theme="dark"><body>{children}</body></html>; }

