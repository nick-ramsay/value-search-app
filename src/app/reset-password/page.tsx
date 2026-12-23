"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AuthShell from "../components/AuthShell";
import AuthField from "../components/AuthField";

export default function ResetPasswordPage() {
  const [email, setEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (!email.trim() || !resetCode.trim()) {
      setError("Email and reset code are required.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          resetCode: resetCode.trim(),
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Failed to reset password.");
        setLoading(false);
        return;
      }
      router.push("/login");
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setLoading(false);
  };

  return (
    <AuthShell
      title="Reset Your Password"
      subtitle="Enter the code from your email and choose a new password."
      footer={
        <>
          <Link href="/login" className="glass-link">
            Back to sign in
          </Link>
          <Link href="/reset-password-request" className="glass-link">
            Send a new code
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="auth-card">
        <AuthField
          id="reset-code"
          label="Reset code"
          code
          autoComplete="one-time-code"
          inputMode="numeric"
          placeholder="Code from your email"
          autoFocus
          value={resetCode}
          onChange={(e) => setResetCode(e.target.value)}
          required
        />
        <AuthField
          id="reset-email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <AuthField
          id="reset-new-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 6 characters."
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
          minLength={6}
        />
        <AuthField
          id="reset-confirm-password"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />
        {error && (
          <div className="glass-alert glass-alert-danger" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="glass-btn glass-btn-primary w-100 auth-submit" disabled={loading}>
          {loading ? "Resetting…" : "Reset Password"}
        </button>
      </form>
    </AuthShell>
  );
}
