"use client";

import { useEffect, useState } from "react";
import { TIERS, TIER_LABELS, type Tier } from "@/lib/tier";

type Account = { id: string; email: string; name: string; tier: Tier; disabled: boolean; createdAt: string | null };

/** Admin page: every account and its tier (free, pro or admin), changeable here. */
export default function AdminAccounts() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/users")
      .then((r) => (r.ok ? (r.json() as Promise<{ users: Account[]; currentUserId: string }>) : Promise.reject(new Error("Could not load accounts."))))
      .then((d) => {
        setAccounts(d.users);
        setMe(d.currentUserId);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const change = async (a: Account, tier: Tier) => {
    setSaving(a.id);
    setError(null);
    try {
      const r = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: a.id, tier }),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data.message ?? "Could not change the tier.");
        return;
      }
      setAccounts((list) => list?.map((x) => (x.id === a.id ? { ...x, tier: data.tier } : x)) ?? null);
    } finally {
      setSaving(null);
    }
  };

  const counts = (accounts ?? []).reduce<Record<Tier, number>>((acc, a) => ({ ...acc, [a.tier]: acc[a.tier] + 1 }), { free: 0, pro: 0, admin: 0 });

  return (
    <div className="admin-accounts">
      {accounts && (
        <p className="admin-accounts__counts">
          {accounts.length} accounts: {counts.free} free, {counts.pro} pro, {counts.admin} admin
        </p>
      )}
      {error && <p className="admin-accounts__error">{error}</p>}
      {!accounts && !error && <p className="admin-accounts__counts">Loading accounts…</p>}
      <ul className="admin-accounts__list">
        {(accounts ?? []).map((a) => (
          <li key={a.id} className="admin-accounts__row">
            <div className="admin-accounts__who">
              <span className="admin-accounts__name">{a.name || a.email}</span>
              <span className="admin-accounts__email">{a.email}{a.disabled ? " · disabled" : ""}</span>
            </div>
            <select
              className="admin-accounts__select"
              value={a.tier}
              disabled={saving === a.id || a.id === me}
              aria-label={`Tier for ${a.email}`}
              title={a.id === me ? "You can't change your own tier" : undefined}
              onChange={(e) => void change(a, e.target.value as Tier)}
            >
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  {TIER_LABELS[t]}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  );
}
