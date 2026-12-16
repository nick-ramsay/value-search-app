"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import GoogleButton from "../components/GoogleButton";
import AuthShell from "../components/AuthShell";
import AuthField from "../components/AuthField";

const STORAGE_KEY = "valuesearch_create_account_email";

export default function CreateAccountRequestPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !email.includes("@") || !email.includes(".")) {
      setError("Please enter a valid email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/create-account-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Request failed. Please try again.");
        setLoading(false);
        return;
      }
      if (typeof window !== "undefined") {
        localStorage.setItem(STORAGE_KEY, email.trim().toLowerCase());
      }
      router.push("/create-account");
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setLoading(false);
  };

  return (
    <AuthShell
      title="Create an Account"
      subtitle="Sign up with Google, or we'll email you a verification code."
      footer={
        <>
          <span>
            Already have an account?{" "}
            <Link href="/login" className="glass-link">
              Sign in
            </Link>
          </span>
          <Link href="/create-account" className="glass-link">
            I have a code
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="auth-card">
        <GoogleButton callbackUrl="/" label="Sign up with Google" />
        <AuthField
          id="createAccountRequestEmail"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {error && (
          <div className="glass-alert glass-alert-danger" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="glass-btn glass-btn-primary w-100 auth-submit" disabled={loading}>
          {loading ? "Sending…" : "Send verification code"}
        </button>
      </form>
    </AuthShell>
  );
}
