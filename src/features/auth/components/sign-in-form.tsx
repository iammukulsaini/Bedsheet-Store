"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Flower2, LoaderCircle, LockKeyhole } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { ADMIN_BASE_PATH } from "@/lib/routes";

export function SignInForm({ callbackUrl = ADMIN_BASE_PATH }: { callbackUrl?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const formData = new FormData(event.currentTarget);
    try {
      const result = await authClient.signIn.email({
        email: String(formData.get("email") ?? "").trim(),
        password: String(formData.get("password") ?? ""),
        callbackURL: callbackUrl,
      });

      if (result.error) {
        setError("Those sign-in details weren’t recognised. Check them and try again.");
        setPending(false);
        return;
      }

      router.replace(callbackUrl);
      router.refresh();
    } catch {
      setError("Those sign-in details weren’t recognised. Check them and try again.");
      setPending(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="sign-in-heading">
        <div className="auth-brand-mark"><Flower2 size={23} strokeWidth={1.5} /></div>
        <div className="auth-eyebrow">BEDSHEET STORE · ADMIN</div>
        <h1 id="sign-in-heading">Welcome <em>back.</em></h1>
        <p className="auth-description">Sign in to manage your store and its collection.</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="email">Email address</label>
          <input id="email" name="email" type="email" autoComplete="username" required maxLength={254} autoFocus />

          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required
          // minLength={12} maxLength={128}
          />

          {error && <p className="auth-error" role="alert">{error}</p>}

          <button className="auth-submit" type="submit" disabled={pending}>
            {pending ? <><LoaderCircle size={17} className="auth-spinner" /> Signing in…</> : <>Sign in securely <ArrowRight size={16} /></>}
          </button>
        </form>

        <div className="auth-security-note"><LockKeyhole size={14} /> Private access for the store owner</div>
        <p className="auth-footer">No account? Owner accounts are created from the project terminal.</p>
      </section>
    </main>
  );
}
