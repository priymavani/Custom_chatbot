import "./globals.css";
import { ThemeProvider } from "@/components/common/ThemeProvider";

export const metadata = {
  title: "NovaChat — AI Assistant",
  description:
    "NovaChat is an intelligent AI assistant developed by Priy Mavani to help you learn, create, and solve problems.",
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
