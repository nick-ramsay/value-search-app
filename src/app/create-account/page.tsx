"use client";

import React, { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import AuthShell from "../components/AuthShell";
import AuthField from "../components/AuthField";

const STORAGE_KEY = "valuesearch_create_account_email";

export default function CreateAccountPage() {
  const [verificationCode, setVerificationCode] = useState("");
  const [firstname, setFirstname] = useState("");
  const [lastname, setLastname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: initialises state from localStorage, which is unavailable during SSR/hydration
      if (stored) setEmail(stored);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (
      !verificationCode.trim() ||
      !firstname.trim() ||
      !lastname.trim() ||
      !email.trim()
    ) {
      setError("All fields are required.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/create-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          emailVerificationToken: verificationCode.trim(),
          firstname: firstname.trim(),
          lastname: lastname.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || "Failed to create account.");
        setLoading(false);
        return;
      }
      if (typeof window !== "undefined") {
        localStorage.removeItem(STORAGE_KEY);
      }
      // New accounts need no approval: sign straight in and land on the home page.
      const signedIn = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      });
      window.location.assign(signedIn?.error ? "/login" : "/");
      return;
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setLoading(false);
  };

  return (
    <AuthShell
      title="Create an Account"
      subtitle="Enter the code we emailed you and choose a password."
      footer={
        <>
          <span>
            Already have an account?{" "}
            <Link href="/login" className="glass-link">
              Sign in
            </Link>
          </span>
          <Link href="/create-account-request" className="glass-link">
            Send a new code
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="auth-card">
        <AuthField
          id="verification-code"
          label="Verification code"
          code
          autoComplete="one-time-code"
          inputMode="numeric"
          placeholder="Code from your email"
          autoFocus
          value={verificationCode}
          onChange={(e) => setVerificationCode(e.target.value)}
          required
        />
        <div className="auth-field-pair">
          <AuthField
            id="first-name"
            label="First name"
            autoComplete="given-name"
            value={firstname}
            onChange={(e) => setFirstname(e.target.value)}
            required
          />
          <AuthField
            id="last-name"
            label="Last name"
            autoComplete="family-name"
            value={lastname}
            onChange={(e) => setLastname(e.target.value)}
            required
          />
        </div>
        <AuthField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value.toLowerCase())}
          required
        />
        <AuthField
          id="new-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 6 characters."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
        />
        <AuthField
          id="confirm-password"
          label="Confirm password"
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
          {loading ? "Creating Account…" : "Create Account"}
        </button>
      </form>
    </AuthShell>
  );
}
