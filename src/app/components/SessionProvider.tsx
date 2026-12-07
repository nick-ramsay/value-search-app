"use client";

import { SessionProvider as NextAuthSessionProvider } from "next-auth/react";
import type { Session } from "next-auth";
import { ReactNode } from "react";

/**
 * `session` is the server-resolved session. Passing it means `useSession()` knows on the very
 * first render whether the viewer is signed in (instead of reporting "loading" until
 * /api/auth/session answers), so signed-in-only UI (like the stock card's position-line
 * placeholder) is right from first paint and guests never see it flash.
 */
export default function SessionProvider({
  children,
  session,
}: {
  children: ReactNode;
  session?: Session | null;
}) {
  return <NextAuthSessionProvider session={session}>{children}</NextAuthSessionProvider>;
}
