"use client";

import React, { useState } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import GoogleButton from "./GoogleButton";

type LoginFormProps = {
  callbackUrl?: string;
  onSuccess?: () => void;
  compact?: boolean;
  /** An error code from the URL (?error=...), for example after a failed Google sign-in. */
  initialError?: string;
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
}: LoginFormProps) {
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
    <form onSubmit={handleSubmit} className={compact ? "" : "glass-panel p-4 p-md-5"}>
      <GoogleButton callbackUrl={callbackUrl} />
      <div className="mb-3">
        <label htmlFor="loginEmail" className="form-label fw-medium">
          Email address
        </label>
        <input
          type="email"
          className="form-control"
          id="loginEmail"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
        />
      </div>
      <div className={compact ? "mb-3" : "mb-4"}>
        <label htmlFor="loginPassword" className="form-label fw-medium">
          Password
        </label>
        <input
          type="password"
          className="form-control"
          id="loginPassword"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
      </div>
      <button
        type="submit"
        className="glass-btn glass-btn-primary w-100 mb-3"
        disabled={loading}
      >
        {loading ? "Signing in…" : "Sign in"}
      </button>
      {error && (
        <div className="glass-alert glass-alert-danger mb-3" role="alert">
          {error}
        </div>
      )}
      {!compact && (
        <div className="d-flex align-items-center justify-content-center gap-3 flex-wrap mt-3">
          <Link href="/create-account-request" className="glass-link">
            Create account
          </Link>
          <Link href="/reset-password-request" className="glass-link">
            Reset password
          </Link>
        </div>
      )}
    </form>
  );
}
