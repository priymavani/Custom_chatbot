import { redirect } from "next/navigation";
import { getCurrentUser, getSessionTokenFromCookies } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AuthLayout({ children }) {
  const token = await getSessionTokenFromCookies();
  if (token) {
    let user = null;
    try {
      user = await getCurrentUser();
    } catch {
      user = null;
    }
    if (user) {
      redirect("/");
    }
  }

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-muted/20 px-4 py-10">
      {children}
    </div>
  );
}
