import "./globals.css";
import { ThemeProvider } from "@/components/common/ThemeProvider";

export const metadata = {
  title: "NovaChat — AI Assistant",
  description: "Full-stack modular AI chatbot powered by Next.js and Groq.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
