"use client";

import { useState } from "react";
import type { InputHTMLAttributes, ReactNode } from "react";

type AuthFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  label: string;
  /** Small text under the field. */
  hint?: string;
  /** Something quiet on the label row's right edge, such as "Forgot password?". */
  labelAside?: ReactNode;
  /** Centre and enlarge the text (for one-time codes). */
  code?: boolean;
};

/** A labelled input. Password fields get a show/hide button. */
export default function AuthField({ id, label, hint, labelAside, code, type = "text", className, ...rest }: AuthFieldProps) {
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="auth-field">
      <div className="auth-field__label-row">
        <label htmlFor={id} className="auth-field__label">
          {label}
        </label>
        {labelAside}
      </div>
      <div className="auth-field__control">
        <input
          id={id}
          type={isPassword && shown ? "text" : type}
          className={`form-control auth-input${code ? " auth-input--code" : ""}${isPassword ? " auth-input--has-toggle" : ""}${className ? ` ${className}` : ""}`}
          {...rest}
        />
        {isPassword ? (
          <button
            type="button"
            className="auth-field__toggle"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
          >
            <i className={`bi ${shown ? "bi-eye-slash" : "bi-eye"}`} aria-hidden />
          </button>
        ) : null}
      </div>
      {hint ? <p className="auth-field__hint">{hint}</p> : null}
    </div>
  );
}
