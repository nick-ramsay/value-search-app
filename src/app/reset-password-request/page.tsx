"use client";

import React, { useState } from "react";
import Link from "next/link";
import AuthShell from "../components/AuthShell";
import AuthField from "../components/AuthField";

export default function ResetPasswordRequestPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess(false);
    if (!email.trim() || !email.includes("@") || !email.includes(".")) {
      setError("Please enter a valid email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/reset-password-request", {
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
      setSuccess(true);
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setLoading(false);
  };

  return (
    <AuthShell
      title="Reset Your Password"
      subtitle="We'll email you a code to choose a new one."
      footer={
        <>
          <Link href="/reset-password" className="glass-link">
            I have a code
          </Link>
          <Link href="/login" className="glass-link">
            Back to sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="auth-card">
        <AuthField
          id="resetRequestEmail"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        {error && (
          <div className="glass-alert glass-alert-danger" role="alert">
            {error}
          </div>
        )}
        {success && (
          <div className="glass-alert glass-alert-success" role="status">
            Check your email for the reset code, then choose &ldquo;I have a code&rdquo; below.
          </div>
        )}
        <button type="submit" className="glass-btn glass-btn-primary w-100 auth-submit" disabled={loading}>
          {loading ? "Sending…" : "Send Reset Code"}
        </button>
      </form>
    </AuthShell>
  );
}
