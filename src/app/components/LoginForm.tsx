"use client";

import React, { useId, useState } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import GoogleButton from "./GoogleButton";
import AuthField from "./AuthField";

type LoginFormProps = {
  callbackUrl?: string;
  onSuccess?: () => void;
  compact?: boolean;
  /** An error code from the URL (?error=...), for example after a failed Google sign-in. */
  initialError?: string;
  /** Put the cursor in the email field on load (the full page, not the pop-up). */
  autoFocusEmail?: boolean;
};

function messageForError(code: string): string {
  switch (code) {
    case "CredentialsSignin":
      return "Invalid email or password.";
    case "AccountDisabled":
      return "This account has been disabled.";
    case "GoogleEmailNotVerified":
      return "Your Google email address isn't verified, so it can't be used to sign in.";
    case "AccessDenied":
      return "Google sign-in wasn't allowed. Please try again or use your email and password.";
    default:
      return "Sign-in failed. Please try again.";
  }
}

export default function LoginForm({
  callbackUrl,
  onSuccess,
  compact = false,
  initialError,
  autoFocusEmail = false,
}: LoginFormProps) {
  const uid = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialError ? messageForError(initialError) : "");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      });
      if (result?.error) {
        setError(messageForError(result.error));
        setLoading(false);
        return;
      }
      onSuccess?.();
      if (typeof window !== "undefined") {
        // No callbackUrl (the login modal, opened from any page, never passes
        // one): reload in place rather than navigating to a fixed page, so
        // signing in via the modal keeps the user right where they were. The
        // full-page /login route always passes its own explicit callbackUrl
        // (see login/page.tsx), so this fallback never affects that flow.
        if (callbackUrl) {
          window.location.href = callbackUrl;
        } else {
          window.location.reload();
        }
      }
    } catch {
      setError("Login failed. Please try again.");
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className={`auth-card${compact ? " auth-card--bare" : ""}`}>
      <GoogleButton callbackUrl={callbackUrl} />
      <AuthField
        id={`${uid}-email`}
        label="Email address"
        type="email"
        autoComplete="email"
        autoFocus={autoFocusEmail}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
      />
      <AuthField
        id={`${uid}-password`}
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
        labelAside={
          <Link href="/reset-password-request" className="glass-link auth-field__aside">
            Forgot password?
          </Link>
        }
      />
      {error && (
        <div className="glass-alert glass-alert-danger" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="glass-btn glass-btn-primary w-100 auth-submit" disabled={loading}>
        {loading ? "Signing In…" : "Sign In"}
      </button>
    </form>
  );
}
