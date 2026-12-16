import Link from "next/link";
import type { ReactNode } from "react";

type AuthShellProps = {
  title: string;
  subtitle?: string;
  children: ReactNode;
  /** Quiet links under the card (for example "Already have an account? Sign in"). */
  footer?: ReactNode;
};

/** The shared frame for every account screen: back link, title, the form card, then footer links. */
export default function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  return (
    <main className="auth-page">
      <div className="auth-page__col">
        <Link href="/" className="auth-back">
          <i className="bi bi-chevron-left" aria-hidden />
          valuesearch.app
        </Link>
        <header className="auth-header">
          <h1 className="auth-title">{title}</h1>
          {subtitle ? <p className="auth-subtitle">{subtitle}</p> : null}
        </header>
        {children}
        {footer ? <div className="auth-footer">{footer}</div> : null}
      </div>
    </main>
  );
}
