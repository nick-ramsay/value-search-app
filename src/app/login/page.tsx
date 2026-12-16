"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import LoginForm from "../components/LoginForm";
import AuthShell from "../components/AuthShell";

function LoginFormWrapper() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/portfolio";
  const authError = searchParams.get("error") || undefined;

  return (
    <AuthShell
      title="Sign In"
      subtitle="Welcome back"
      footer={
        <span>
          New to valuesearch.app?{" "}
          <Link href="/create-account-request" className="glass-link">
            Create an account
          </Link>
        </span>
      }
    >
      <LoginForm callbackUrl={callbackUrl} initialError={authError} autoFocusEmail />
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="d-flex justify-content-center align-items-center min-vh-100">
          <span className="spinner-border" style={{ color: "var(--accent)" }} role="status">
            <span className="visually-hidden">Loading…</span>
          </span>
        </div>
      }
    >
      <LoginFormWrapper />
    </Suspense>
  );
}
