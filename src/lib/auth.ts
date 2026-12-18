import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { connectDB } from "@/lib/mongoose-connect";
import User from "@/models/User";
import { GoogleSignInError, resolveGoogleUser, type GoogleProfileInput } from "@/lib/google-auth";

// Google sign-in is optional and off unless configured, so nothing changes without it (and the Google
// buttons stay hidden). Two ways to switch it on:
//  - GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET: a dedicated OAuth client, or
//  - GOOGLE_SIGNIN_ENABLED=true: reuse the Gmail OAuth client already used for sending email
//    (GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET). The explicit switch means having the mail variables
//    set never turns sign-in on by accident.
const googleClientId =
  process.env.GOOGLE_CLIENT_ID ||
  (process.env.GOOGLE_SIGNIN_ENABLED === "true" ? process.env.GMAIL_CLIENT_ID : undefined);
const googleClientSecret =
  process.env.GOOGLE_CLIENT_SECRET ||
  (process.env.GOOGLE_SIGNIN_ENABLED === "true" ? process.env.GMAIL_CLIENT_SECRET : undefined);
const googleProviders =
  googleClientId && googleClientSecret
    ? [GoogleProvider({ clientId: googleClientId, clientSecret: googleClientSecret })]
    : [];

export const authOptions: NextAuthOptions = {
  providers: [
    ...googleProviders,
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        await connectDB();
        const user = await User.findOne({
          email: credentials.email.toLowerCase().trim(),
        });
        if (!user) return null;
        // Sign-up is open and needs no approval; an account can still be switched off.
        if (user.disabled === true) {
          throw new Error("AccountDisabled");
        }
        const match = await user.comparePassword(credentials.password);
        if (!match) return null;
        return {
          id: user._id.toString(),
          email: user.email,
          name: `${user.firstname} ${user.lastname}`,
          firstname: user.firstname,
          lastname: user.lastname,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    // Google sign-in: find or create the matching account (first use is sign-up), then replace the
    // Google profile on `user` with our own record so the rest of the flow (token, session, the
    // sign-in event) sees the database id and role, exactly as for a password sign-in.
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return true;
      try {
        const dbUser = await resolveGoogleUser(profile as GoogleProfileInput);
        Object.assign(user, dbUser);
        return true;
      } catch (e) {
        // The error text is the code shown on the sign-in screen (/login?error=...).
        throw new Error(e instanceof GoogleSignInError ? e.message : "GoogleSignInFailed");
      }
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id ?? (token.id as string | undefined);
        const hasNames =
          (user as { firstname?: string | null }).firstname ||
          (user as { lastname?: string | null }).lastname;
        if (hasNames) {
          token.firstname = (user as { firstname?: string }).firstname;
          token.lastname = (user as { lastname?: string }).lastname;
        }
        token.role = (user as { role?: "admin" | "pro" | "free" | "standard" }).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.id as string;
        (session.user as { firstname?: string }).firstname =
          token.firstname as string;
        (session.user as { lastname?: string }).lastname =
          token.lastname as string;
        (session.user as { role?: "admin" | "pro" | "free" | "standard" }).role =
          token.role as "admin" | "pro" | "free" | "standard";
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
    // Failed sign-ins (including Google ones) come back to the sign-in screen with ?error=.
    error: "/login",
  },
  events: {
    async signIn({ user }) {
      const id = user?.id;
      if (!id || typeof id !== "string") return;
      try {
        const { refreshExchangeRatesForUserOnLogin } = await import(
          "@/lib/usd-exchange-rates"
        );
        await refreshExchangeRatesForUserOnLogin(id);
      } catch (e) {
        console.error("[auth] exchange rate refresh on sign-in", e);
      }
    },
  },
  session: { strategy: "jwt", maxAge: 24 * 60 * 60 },
  secret:
    process.env.NEXTAUTH_SECRET ||
    (process.env.NODE_ENV === "development"
      ? "value-search-app-dev-secret-at-least-32-characters"
      : undefined),
};
