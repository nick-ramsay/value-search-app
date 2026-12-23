"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { buildMonthlyBalancesGroupedTotalsCsv } from "@/lib/monthly-balances-export-csv";
import {
  ASSET_ACCOUNT_TYPES,
  DEBT_ACCOUNT_TYPES,
  defaultUnvestedRsuVestingDateIso,
  formatMonthKey,
  homeEquityUsdForMonth,
  isRealEstateAsset,
  isUnvestedRsuAsset,
  monthKeyCompareDesc,
  monthKeysInclusiveRange,
  parseMonthKey,
  type BalanceAccountKind,
} from "@/lib/monthly-balances";
import { formatMoneyAmount } from "@/lib/iso4217-currencies";
import type { MonteCarloYearSummaryJson } from "@/lib/monte-carlo-simulation-types";
import type { TrendAndProjectionPayload } from "@/lib/net-worth-projection";
import CurrencySearchCombobox from "./CurrencySearchCombobox";
import MonthlyNetUsdBarChart, {
  type NetUsdBarPoint,
} from "./MonthlyNetUsdBarChart";
import NetWorthProjectionCharts from "./NetWorthProjectionCharts";
import { DisplayCurrencyContext } from "./displayCurrency";
import YearlyNetUsdBarChart from "./YearlyNetUsdBarChart";

const MONTHLY_BALANCES_LOGIN_CALLBACK = `/login?callbackUrl=${encodeURIComponent("/monthly-balances")}`;
const MB_ARCHIVE_ACCOUNT_MODAL_ID = "mb-archive-account-modal";
const MB_ACCOUNT_INFO_MODAL_ID = "mb-account-info-modal";
/** Persisted preference: when true, balance cells are read-only. */
const MB_CELLS_LOCKED_STORAGE_KEY = "value-search-mb-balance-cells-locked";
const MB_COLUMN_VISIBILITY_MODAL_ID = "mb-column-visibility-modal";
const MB_DELETE_MONTH_MODAL_ID = "mb-delete-month-modal";
/** Case-sensitive confirmation required to archive an account. */
const ARCHIVE_CONFIRM_PHRASE = "Delete";
/** Persisted preference: monthly sheet vs yearly averages vs projections (`sheet` | `yearly` | `projections`). */
const MB_TABLE_VIEW_STORAGE_KEY = "value-search-mb-table-view";
/** "historical" = each month at its own month-end rate; "today" / "average" = every month at one rate. */
const MB_FX_MODE_STORAGE_KEY = "value-search-mb-fx-mode";
type MbFxMode = "historical" | "today" | "average";
/** ISO code the totals and charts are shown in ("USD" or a currency on the sheet). */
const MB_DISPLAY_CURRENCY_STORAGE_KEY = "value-search-mb-display-currency";

type MbTableView = "sheet" | "yearly" | "projections";

type YearlyAverageRow = {
  year: number;
  averageNetUsd: number;
  monthCount: number;
};

type Account = {
  id: string;
  name: string;
  kind: BalanceAccountKind;
  accountType: string;
  currency: string;
  /** ISO `YYYY-MM-DD` when account type is Unvested RSU. */
  vestingDate?: string;
  /** Annual growth percentage for Real Estate (e.g. 4 = 4%). */
  annualGrowthPercent?: number;
  /** When true, balances are excluded from the monthly Net (USD) total. */
  exemptFromNetWorth?: boolean;
};

type MonthRow = { monthKey: string; balances: Record<string, number> };

type AccountDetailsFormState = {
  name: string;
  kind: BalanceAccountKind;
  accountType: string;
  currency: string;
  vestingDate?: string;
  annualGrowthPercent?: string;
  exemptFromNetWorth: boolean;
};

function formatMonthLabel(monthKey: string): string {
  const d = parseMonthKey(monthKey);
  if (!d) return monthKey;
  return d.toLocaleString(undefined, { month: "long", year: "numeric" });
}

/** Compact label for the sheet ("Dec 2026"). */
function formatMonthLabelShort(monthKey: string): string {
  const d = parseMonthKey(monthKey);
  if (!d) return monthKey;
  return d.toLocaleString(undefined, { month: "short", year: "numeric" });
}

/** Signed percent with one decimal, e.g. "+1.2%" / "\u22120.4%". */
function formatSignedPercent(p: number): string {
  const rounded = Math.round(p * 10) / 10;
  if (rounded === 0) return "0.0%";
  return `${rounded > 0 ? "+" : "\u2212"}${Math.abs(rounded).toFixed(1)}%`;
}

/** Whole-dollar signed change, e.g. "+12,908" / "−3,201". */
function formatSignedWhole(n: number): string {
  const rounded = Math.round(n);
  if (rounded === 0) return "0";
  const body = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 0,
  }).format(Math.abs(rounded));
  return `${rounded > 0 ? "+" : "\u2212"}${body}`;
}

const WHOLE_MONEY_FORMATTERS = new Map<string, Intl.NumberFormat>();

/** Whole-unit money formatter for `currency` (e.g. "US$677,189", "A$1,046,950"), cached. */
function wholeMoney(currency: string): Intl.NumberFormat {
  let f = WHOLE_MONEY_FORMATTERS.get(currency);
  if (!f) {
    f = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    });
    WHOLE_MONEY_FORMATTERS.set(currency, f);
  }
  return f;
}

function formatSignedWholeMoney(n: number, currency: string): string {
  const rounded = Math.round(n);
  const f = wholeMoney(currency);
  if (rounded === 0) return f.format(0);
  return `${rounded > 0 ? "+" : "\u2212"}${f.format(Math.abs(rounded))}`;
}

function signedToDisplayMagnitude(
  account: Account,
  signed: number | undefined,
): string {
  if (signed === undefined || signed === null || Number.isNaN(signed))
    return "";
  const v = account.kind === "Debt" ? Math.abs(signed) : signed;
  return String(v);
}

function parseInputToMagnitude(raw: string): number | null {
  const t = raw.trim().replace(/[$,\s]/g, "");
  if (t === "") return null;
  const n = Number.parseFloat(t);
  if (!Number.isFinite(n)) return null;
  return Math.abs(n);
}

function signedToGroupedAmountDisplay(
  account: Account,
  signed: number | undefined,
): string {
  if (signed === undefined || signed === null || Number.isNaN(signed))
    return "";
  const v = account.kind === "Debt" ? Math.abs(signed) : signed;
  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(v);
  } catch {
    return v.toFixed(2);
  }
}

function magnitudeToGroupedAmountDisplay(magnitude: number | null): string {
  if (magnitude === null || !Number.isFinite(magnitude)) return "";
  try {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Math.abs(magnitude));
  } catch {
    return Math.abs(magnitude).toFixed(2);
  }
}

type NetSummary =
  | { kind: "empty" }
  | { kind: "mixed" }
  | { kind: "ok"; net: number; currency: string };

/** USD per one unit of currency (1 AUD → X USD). Always includes USD → 1. */
function normalizeUsdRates(raw: unknown): Record<string, number> {
  const out: Record<string, number> = { USD: 1 };
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const code = k.trim().toUpperCase();
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      out[code] = v;
    }
  }
  return out;
}

/** monthKey → normalised USD-per-unit rates for that month's end. */
function normalizeRatesByMonth(raw: unknown): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [mk, rates] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}$/.test(mk)) continue;
    const norm = normalizeUsdRates(rates);
    if (Object.keys(norm).length > 1) out[mk] = norm;
  }
  return out;
}

/** Net is the sum of all non-exempt account cell values converted to USD using `usdRates`. Column visibility does not affect Net. */
function netSummaryForMonth(
  monthKey: string,
  accounts: Account[],
  getSigned: (m: string, id: string) => number | undefined,
  usdRates: Record<string, number>,
  /** Currency the rates convert into (rates are "units of this currency per one account unit"). */
  currency = "USD",
): NetSummary {
  let netUsd = 0;
  let had = false;
  let missingRate = false;
  for (const a of accounts) {
    if (a.exemptFromNetWorth) continue;
    const v = getSigned(monthKey, a.id);
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    had = true;
    const cur = (a.currency ?? "USD").toUpperCase();
    const rate = usdRates[cur];
    if (rate === undefined || !Number.isFinite(rate) || rate <= 0) {
      missingRate = true;
      continue;
    }
    netUsd += v * rate;
  }
  if (!had) return { kind: "empty" };
  if (missingRate) return { kind: "mixed" };
  return { kind: "ok", net: netUsd, currency };
}

function makeCellBufferKey(monthKey: string, accountId: string): string {
  return `${monthKey}::${accountId}`;
}

function normalizeMonthRows(rows: unknown): MonthRow[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  const seen = new Set<string>();
  const parsed: MonthRow[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as { monthKey?: unknown; balances?: unknown };
    const mk = typeof r.monthKey === "string" ? r.monthKey.trim() : "";
    if (!mk || parseMonthKey(mk) === null || seen.has(mk)) continue;
    seen.add(mk);
    const b = r.balances;
    const balances: Record<string, number> =
      b && typeof b === "object" && !Array.isArray(b)
        ? Object.fromEntries(
            Object.entries(b as Record<string, unknown>).filter(
              ([, v]) => typeof v === "number" && Number.isFinite(v),
            ) as [string, number][],
          )
        : {};
    parsed.push({ monthKey: mk, balances });
  }
  parsed.sort((a, b) => monthKeyCompareDesc(a.monthKey, b.monthKey));
  return parsed;
}

/** Bootstrap `md` — table vs stacked cards; only one layout mounts (avoids duplicate balance input ids). */
function useMediaMinMd(): boolean {
  const [matches, setMatches] = useState(false);
  useLayoutEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setMatches(mq.matches);
    const handler = () => setMatches(mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return matches;
}

export default function MonthlyBalancesClient() {
  const router = useRouter();
  const { status } = useSession();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [monthRows, setMonthRows] = useState<MonthRow[]>([]);
  const [usdRates, setUsdRates] = useState<Record<string, number>>({ USD: 1 });
  const [ratesByMonth, setRatesByMonth] = useState<
    Record<string, Record<string, number>>
  >({});
  const [tenYearRates, setTenYearRates] = useState<Record<string, number>>({});
  const [fxMode, setFxMode] = useState<MbFxMode>("historical");
  const [displayCurrencyChoice, setDisplayCurrencyChoice] = useState("USD");
  /**
   * Rates used to convert one month to USD: that month's end rate in "Rate at the time" mode
   * (falling back to today's rate for the current month or when history is unavailable),
   * the 10-year average in that mode (today's rate where there is none), otherwise today's rate.
   */
  const usdRatesForMonth = useCallback(
    (monthKey: string): Record<string, number> => {
      if (fxMode === "today") return usdRates;
      if (fxMode === "average") return { ...usdRates, ...tenYearRates };
      const hist = ratesByMonth[monthKey];
      return hist ? { ...usdRates, ...hist } : usdRates;
    },
    [fxMode, usdRates, ratesByMonth, tenYearRates],
  );
  /** Non-USD currencies that count towards Net (USD); the rate toggle only matters when there are any. */
  const foreignCurrencies = useMemo(
    () =>
      [
        ...new Set(
          accounts
            .filter((a) => !a.exemptFromNetWorth)
            .map((a) => (a.currency ?? "USD").toUpperCase()),
        ),
      ]
        .filter((c) => c !== "USD")
        .sort(),
    [accounts],
  );
  const hasForeignCurrency = foreignCurrencies.length > 0;
  /** Currencies the totals can be shown in: USD plus every currency on the sheet. */
  const displayCurrencyOptions = useMemo(
    () => ["USD", ...foreignCurrencies.filter((c) => usdRates[c] > 0)],
    [foreignCurrencies, usdRates],
  );
  const displayCurrency = displayCurrencyOptions.includes(displayCurrencyChoice)
    ? displayCurrencyChoice
    : "USD";
  /**
   * Rates that convert one month's balances into the display currency: units of the display
   * currency per one unit of each account currency. In "Rate at the time" mode both legs use that
   * month's end rate, so an AUD account shown in AUD is never distorted by FX.
   */
  const ratesForMonth = useCallback(
    (monthKey: string): Record<string, number> => {
      const base = usdRatesForMonth(monthKey);
      if (displayCurrency === "USD") return base;
      const d = base[displayCurrency] ?? usdRates[displayCurrency];
      if (!(d > 0)) return base;
      const out: Record<string, number> = {};
      for (const [c, r] of Object.entries(base)) out[c] = r / d;
      out[displayCurrency] = 1;
      return out;
    },
    [usdRatesForMonth, displayCurrency, usdRates],
  );
  /** Today's USD → display-currency multiplier, for figures stored in USD (projections). */
  const usdToDisplayToday =
    displayCurrency === "USD" ? 1 : 1 / (usdRates[displayCurrency] || 1);
  const todayRateLabel = useMemo(
    () =>
      foreignCurrencies
        .filter((c) => usdRates[c])
        .slice(0, 2)
        .map((c) => `1 ${c} = US$${usdRates[c].toFixed(3)}`)
        .join(", "),
    [foreignCurrencies, usdRates],
  );
  const averageRateLabel = useMemo(
    () =>
      foreignCurrencies
        .slice(0, 2)
        .filter((c) => tenYearRates[c] > 0)
        .map((c) => `1 ${c} = US$${tenYearRates[c].toFixed(3)}`)
        .join(", "),
    [foreignCurrencies, tenYearRates],
  );
  const withoutAverage = useMemo(
    () => foreignCurrencies.filter((c) => !(tenYearRates[c] > 0)),
    [foreignCurrencies, tenYearRates],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<BalanceAccountKind>("Asset");
  const [newAccountType, setNewAccountType] = useState<string>(
    ASSET_ACCOUNT_TYPES[0],
  );
  const [newVestingDate, setNewVestingDate] = useState(() =>
    defaultUnvestedRsuVestingDateIso(),
  );
  const [newAnnualGrowthPercent, setNewAnnualGrowthPercent] = useState("4");
  const [newCurrency, setNewCurrency] = useState("USD");
  const [adding, setAdding] = useState(false);
  const [addMonthKey, setAddMonthKey] = useState("");
  const [addMonthMode, setAddMonthMode] = useState<"single" | "range">(
    "single",
  );
  const [rangeFromKey, setRangeFromKey] = useState(() =>
    formatMonthKey(new Date()),
  );
  const [rangeThroughKey, setRangeThroughKey] = useState(() =>
    formatMonthKey(new Date()),
  );
  const [addingMonth, setAddingMonth] = useState(false);
  const [actionsPanel, setActionsPanel] = useState<"account" | "month" | null>(
    null,
  );
  const [showMonthlyChartInfo, setShowMonthlyChartInfo] = useState(false);
  const [showYearlyChartInfo, setShowYearlyChartInfo] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<Account | null>(null);
  const [archiveConfirmInput, setArchiveConfirmInput] = useState("");
  const [archiving, setArchiving] = useState(false);
  const [archivedConflict, setArchivedConflict] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [restoringArchived, setRestoringArchived] = useState(false);

  const archiveModalElRef = useRef<HTMLDivElement>(null);
  const archiveBsModalRef = useRef<{
    show: () => void;
    hide: () => void;
    dispose: () => void;
  } | null>(null);
  const accountInfoModalElRef = useRef<HTMLDivElement>(null);
  const accountInfoBsModalRef = useRef<{
    show: () => void;
    hide: () => void;
    dispose: () => void;
  } | null>(null);
  const columnVisibilityModalElRef = useRef<HTMLDivElement>(null);
  const columnVisibilityBsModalRef = useRef<{
    show: () => void;
    hide: () => void;
    dispose: () => void;
  } | null>(null);
  const deleteMonthModalElRef = useRef<HTMLDivElement>(null);
  const deleteMonthBsModalRef = useRef<{
    show: () => void;
    hide: () => void;
    dispose: () => void;
  } | null>(null);
  const debouncers = useRef<Map<string, number>>(new Map());
  const saveSeqRef = useRef<Map<string, number>>(new Map());
  const [buffers, setBuffers] = useState<Record<string, string>>({});
  const [savingCellKeys, setSavingCellKeys] = useState<Record<string, number>>(
    {},
  );
  const [pendingSaveMagnitudes, setPendingSaveMagnitudes] = useState<
    Record<string, { seq: number; magnitude: number | null }>
  >({});
  /** `monthKey::accountId` while that balance cell is in edit mode (input visible). */
  const [editingCellKey, setEditingCellKey] = useState<string | null>(null);
  /** When true, balance amount cells cannot be edited (desktop table + mobile cards). Default: locked. */
  const [balanceCellsLocked, setBalanceCellsLocked] = useState(true);
  const [visibleMonthCount, setVisibleMonthCount] = useState(24);
  const [accountDetailsTarget, setAccountDetailsTarget] =
    useState<Account | null>(null);
  const [accountDetailsForm, setAccountDetailsForm] =
    useState<AccountDetailsFormState | null>(null);
  const [savingAccountDetails, setSavingAccountDetails] = useState(false);
  const [accountDetailsArchivedConflict, setAccountDetailsArchivedConflict] =
    useState<{
      id: string;
      message: string;
    } | null>(null);
  const [expandedMobileMonthKey, setExpandedMobileMonthKey] = useState<
    string | null
  >(null);
  const [hiddenColumnIds, setHiddenColumnIds] = useState<string[]>([]);
  const [deleteMonthTargetKey, setDeleteMonthTargetKey] = useState<
    string | null
  >(null);
  const [deleteMonthConfirmInput, setDeleteMonthConfirmInput] = useState("");
  const [deletingMonth, setDeletingMonth] = useState(false);
  const [hiddenColumnsLoadedFromServer, setHiddenColumnsLoadedFromServer] =
    useState(false);
  const [tableView, setTableView] = useState<MbTableView>("sheet");
  const [yearlyRows, setYearlyRows] = useState<YearlyAverageRow[]>([]);
  const [projectionPayload, setProjectionPayload] =
    useState<TrendAndProjectionPayload | null>(null);
  const [monteCarloYearSummaries, setMonteCarloYearSummaries] = useState<
    MonteCarloYearSummaryJson[] | null
  >(null);
  const [yearlyLoading, setYearlyLoading] = useState(false);
  const [yearlyError, setYearlyError] = useState<string | null>(null);

  const typeOptions =
    newKind === "Asset" ? ASSET_ACCOUNT_TYPES : DEBT_ACCOUNT_TYPES;

  const hiddenColumnIdSet = useMemo(
    () => new Set(hiddenColumnIds),
    [hiddenColumnIds],
  );

  const visibleAccounts = useMemo(
    () => accounts.filter((a) => !hiddenColumnIdSet.has(a.id)),
    [accounts, hiddenColumnIdSet],
  );

  const hiddenAccountColumnCount = accounts.length - visibleAccounts.length;

  const applySheetPayload = useCallback(
    (data: {
      accounts?: Account[];
      monthRows?: unknown;
      rates?: unknown;
      ratesByMonth?: unknown;
      tenYearRates?: unknown;
      hiddenColumnIds?: unknown;
    }) => {
      setAccounts(data.accounts ?? []);
      setMonthRows(normalizeMonthRows(data.monthRows));
      setUsdRates(normalizeUsdRates(data.rates));
      // PATCH responses may omit history; keep what we have rather than dropping to today's rate.
      if (data.ratesByMonth !== undefined) {
        setRatesByMonth(normalizeRatesByMonth(data.ratesByMonth));
      }
      if (data.tenYearRates !== undefined) {
        setTenYearRates(normalizeUsdRates(data.tenYearRates));
      }
      if (
        Array.isArray(data.hiddenColumnIds) &&
        data.hiddenColumnIds.every((x) => typeof x === "string")
      ) {
        setHiddenColumnIds(data.hiddenColumnIds);
        setHiddenColumnsLoadedFromServer(true);
      }
    },
    [],
  );

  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(MB_CELLS_LOCKED_STORAGE_KEY) === "0") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: initialises state from localStorage, which is unavailable during SSR/hydration
        setBalanceCellsLocked(false);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useLayoutEffect(() => {
    try {
      const v = localStorage.getItem(MB_TABLE_VIEW_STORAGE_KEY);
      if (v === "yearly" || v === "projections") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: initialises state from localStorage, which is unavailable during SSR/hydration
        setTableView(v);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useLayoutEffect(() => {
    try {
      const mode = localStorage.getItem(MB_FX_MODE_STORAGE_KEY);
      if (mode === "today" || mode === "average") {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: initialises state from localStorage, which is unavailable during SSR/hydration
        setFxMode(mode);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useLayoutEffect(() => {
    try {
      const v = localStorage.getItem(MB_DISPLAY_CURRENCY_STORAGE_KEY);
      if (v && /^[A-Z]{3}$/.test(v)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: initialises state from localStorage, which is unavailable during SSR/hydration
        setDisplayCurrencyChoice(v);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const setDisplayCurrencyPersisted = useCallback((next: string) => {
    setDisplayCurrencyChoice(next);
    try {
      localStorage.setItem(MB_DISPLAY_CURRENCY_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const setFxModePersisted = useCallback((next: MbFxMode) => {
    setFxMode(next);
    try {
      localStorage.setItem(MB_FX_MODE_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const setTableViewPersisted = useCallback((next: MbTableView) => {
    setTableView(next);
    try {
      localStorage.setItem(MB_TABLE_VIEW_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const fetchYearlyAverages = useCallback(async () => {
    setYearlyError(null);
    setYearlyLoading(true);
    try {
      const res = await fetch("/api/monthly-balances/yearly-averages", {
        credentials: "include",
      });
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        setMonteCarloYearSummaries(null);
        return;
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as {
          message?: string;
        };
        throw new Error(j.message ?? "Could not load yearly averages");
      }
      const data = (await res.json()) as {
        rows?: YearlyAverageRow[];
        trendAndProjection?: TrendAndProjectionPayload | null;
      };
      setYearlyRows(Array.isArray(data.rows) ? data.rows : []);
      setProjectionPayload(data.trendAndProjection ?? null);

      const mcRes = await fetch("/api/monthly-balances/monte-carlo-simulation", {
        credentials: "include",
      });
      if (mcRes.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (mcRes.ok) {
        const mcJson = (await mcRes.json().catch(() => ({}))) as {
          simulation?: { monteCarloYearSummaries?: MonteCarloYearSummaryJson[] } | null;
        };
        const summaries = mcJson.simulation?.monteCarloYearSummaries;
        setMonteCarloYearSummaries(
          Array.isArray(summaries) && summaries.length > 0 ? summaries : null,
        );
      } else {
        setMonteCarloYearSummaries(null);
      }
    } catch (e) {
      setYearlyError(
        e instanceof Error ? e.message : "Could not load yearly averages",
      );
      setYearlyRows([]);
      setProjectionPayload(null);
      setMonteCarloYearSummaries(null);
    } finally {
      setYearlyLoading(false);
    }
  }, [router]);

  useEffect(() => {
    if (
      loading ||
      (tableView !== "yearly" && tableView !== "projections")
    ) {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    void fetchYearlyAverages();
  }, [
    loading,
    tableView,
    fetchYearlyAverages,
    monthRows,
    accounts,
    hiddenColumnIds,
  ]);

  useEffect(() => {
    const ids = new Set(accounts.map((a) => a.id));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setHiddenColumnIds((prev) => {
      const next = prev.filter((id) => ids.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [accounts]);

  useEffect(() => {
    if (!hiddenColumnsLoadedFromServer) return;
    const save = async () => {
      try {
        const res = await fetch("/api/monthly-balances", {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            op: "setHiddenColumns",
            accountIds: hiddenColumnIds,
          }),
        });
        if (res.status === 401) {
          router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
          return;
        }
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as {
            message?: string;
          };
          throw new Error(j.message ?? "Could not save hidden columns");
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not save hidden columns",
        );
      }
    };
    void save();
  }, [hiddenColumnIds, hiddenColumnsLoadedFromServer, router]);

  const hideAccountColumn = useCallback((accountId: string) => {
    setHiddenColumnIds((prev) =>
      prev.includes(accountId) ? prev : [...prev, accountId],
    );
  }, []);

  const showAccountColumn = useCallback((accountId: string) => {
    setHiddenColumnIds((prev) => prev.filter((id) => id !== accountId));
  }, []);

  const showAllAccountColumns = useCallback(() => {
    setHiddenColumnIds([]);
  }, []);

  const setAccountColumnVisible = useCallback(
    (accountId: string, visible: boolean) => {
      if (visible) showAccountColumn(accountId);
      else hideAccountColumn(accountId);
    },
    [hideAccountColumn, showAccountColumn],
  );

  const openColumnsModal = useCallback(() => {
    window.setTimeout(() => {
      void import("bootstrap/js/dist/modal").then((mod) => {
        const Modal = mod.default;
        const el = columnVisibilityModalElRef.current;
        if (!el) return;
        columnVisibilityBsModalRef.current = Modal.getOrCreateInstance(el, {
          backdrop: true,
          keyboard: true,
        });
        columnVisibilityBsModalRef.current.show();
      });
    }, 0);
  }, []);

  const openDeleteMonthModal = useCallback(
    (monthKey: string) => {
      if (balanceCellsLocked) return;
      setDeleteMonthTargetKey(monthKey);
      setDeleteMonthConfirmInput("");
      window.setTimeout(() => {
        void import("bootstrap/js/dist/modal").then((mod) => {
          const Modal = mod.default;
          const el = deleteMonthModalElRef.current;
          if (!el) return;
          deleteMonthBsModalRef.current = Modal.getOrCreateInstance(el, {
            backdrop: "static",
            keyboard: false,
          });
          deleteMonthBsModalRef.current.show();
        });
      }, 0);
    },
    [balanceCellsLocked],
  );

  const deleteMonthConfirmPhrase = useMemo(
    () => (deleteMonthTargetKey ? formatMonthLabel(deleteMonthTargetKey) : ""),
    [deleteMonthTargetKey],
  );

  const deleteMonthConfirmValid =
    deleteMonthConfirmPhrase !== "" &&
    deleteMonthConfirmInput.trim() === deleteMonthConfirmPhrase;

  useEffect(() => {
    if (newKind === "Asset") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
      setNewAccountType((prev) =>
        (ASSET_ACCOUNT_TYPES as readonly string[]).includes(prev)
          ? prev
          : ASSET_ACCOUNT_TYPES[0],
      );
    } else {
      setNewAccountType((prev) =>
        (DEBT_ACCOUNT_TYPES as readonly string[]).includes(prev)
          ? prev
          : DEBT_ACCOUNT_TYPES[0],
      );
    }
  }, [newKind]);

  useEffect(() => {
    if (!accountDetailsTarget) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
      setAccountDetailsForm(null);
      setAccountDetailsArchivedConflict(null);
      return;
    }
    setAccountDetailsForm({
      name: accountDetailsTarget.name,
      kind: accountDetailsTarget.kind,
      accountType: accountDetailsTarget.accountType,
      currency: (accountDetailsTarget.currency ?? "USD").toUpperCase(),
      vestingDate: accountDetailsTarget.vestingDate?.trim(),
      annualGrowthPercent:
        typeof accountDetailsTarget.annualGrowthPercent === "number" &&
        Number.isFinite(accountDetailsTarget.annualGrowthPercent)
          ? String(accountDetailsTarget.annualGrowthPercent)
          : "",
      exemptFromNetWorth: Boolean(accountDetailsTarget.exemptFromNetWorth),
    });
    setAccountDetailsArchivedConflict(null);
  }, [accountDetailsTarget]);

  const accountDetailsTypeOptions =
    accountDetailsForm?.kind === "Asset"
      ? ASSET_ACCOUNT_TYPES
      : DEBT_ACCOUNT_TYPES;

  const accountDetailsDirty = useMemo(() => {
    if (!accountDetailsTarget || !accountDetailsForm) return false;
    const cur = accountDetailsForm;
    const orig = accountDetailsTarget;
    const curCur = (cur.currency ?? "").trim().toUpperCase();
    const origCur = (orig.currency ?? "USD").toUpperCase();
    const curVest = (cur.vestingDate ?? "").trim();
    const origVest = (orig.vestingDate ?? "").trim();
    const curGrowth = (cur.annualGrowthPercent ?? "").trim();
    const origGrowth =
      typeof orig.annualGrowthPercent === "number" &&
      Number.isFinite(orig.annualGrowthPercent)
        ? String(orig.annualGrowthPercent)
        : "";
    return (
      cur.name.trim() !== orig.name ||
      cur.kind !== orig.kind ||
      cur.accountType !== orig.accountType ||
      curCur !== origCur ||
      curVest !== origVest ||
      curGrowth !== origGrowth ||
      cur.exemptFromNetWorth !== Boolean(orig.exemptFromNetWorth)
    );
  }, [accountDetailsTarget, accountDetailsForm]);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/monthly-balances", {
        credentials: "include",
      });
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(j.message ?? "Could not load balances");
      }
      const data = (await res.json()) as {
        accounts: Account[];
        monthRows: unknown;
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      applySheetPayload(data);
      setEditingCellKey(null);
      setAccountDetailsTarget(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load balances");
    } finally {
      setLoading(false);
    }
  }, [applySheetPayload, router]);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
      return;
    }
    if (status === "authenticated") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
      void load();
    }
  }, [status, load, router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    if (!mounted) return;
    const el = archiveModalElRef.current;
    if (!el) return;
    const onHidden = () => {
      setArchiveTarget(null);
      setArchiveConfirmInput("");
      setArchiving(false);
    };
    el.addEventListener("hidden.bs.modal", onHidden);
    return () => {
      el.removeEventListener("hidden.bs.modal", onHidden);
    };
  }, [mounted]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const el = accountInfoModalElRef.current;
    if (!el) return;
    const onHidden = () => {
      setAccountDetailsTarget(null);
    };
    el.addEventListener("hidden.bs.modal", onHidden);
    return () => {
      el.removeEventListener("hidden.bs.modal", onHidden);
    };
  }, [mounted]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const el = deleteMonthModalElRef.current;
    if (!el) return;
    const onHidden = () => {
      setDeleteMonthTargetKey(null);
      setDeleteMonthConfirmInput("");
      setDeletingMonth(false);
    };
    el.addEventListener("hidden.bs.modal", onHidden);
    return () => {
      el.removeEventListener("hidden.bs.modal", onHidden);
    };
  }, [mounted]);

  useEffect(() => {
    return () => {
      archiveBsModalRef.current?.dispose();
      archiveBsModalRef.current = null;
      accountInfoBsModalRef.current?.dispose();
      accountInfoBsModalRef.current = null;
      columnVisibilityBsModalRef.current?.dispose();
      columnVisibilityBsModalRef.current = null;
      deleteMonthBsModalRef.current?.dispose();
      deleteMonthBsModalRef.current = null;
    };
  }, []);

  const monthOptionsToAdd = useMemo(() => {
    const existing = new Set(monthRows.map((r) => r.monthKey));
    const now = new Date();
    const opts: { value: string; label: string }[] = [];
    for (let i = 0; i < 120; i += 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = formatMonthKey(d);
      if (!existing.has(key)) {
        opts.push({ value: key, label: formatMonthLabel(key) });
      }
    }
    return opts;
  }, [monthRows]);

  /** Oldest → newest (within last 120 months, not past today). */
  const allMonthsAscending = useMemo(() => {
    const now = new Date();
    const opts: { value: string; label: string }[] = [];
    for (let i = 119; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = formatMonthKey(d);
      opts.push({ value: key, label: formatMonthLabel(key) });
    }
    return opts;
  }, []);

  const monthThroughOptions = useMemo(() => {
    if (!rangeFromKey) return allMonthsAscending;
    return allMonthsAscending.filter((o) => o.value >= rangeFromKey);
  }, [allMonthsAscending, rangeFromKey]);

  const newMonthsInSelectedRange = useMemo(() => {
    if (!rangeFromKey || !rangeThroughKey) return 0;
    const existing = new Set(monthRows.map((r) => r.monthKey));
    return monthKeysInclusiveRange(rangeFromKey, rangeThroughKey).filter(
      (k) => !existing.has(k),
    ).length;
  }, [rangeFromKey, rangeThroughKey, monthRows]);

  useEffect(() => {
    if (monthOptionsToAdd.length > 0 && !addMonthKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
      setAddMonthKey(monthOptionsToAdd[0].value);
    }
  }, [monthOptionsToAdd, addMonthKey]);

  useEffect(() => {
    if (!rangeFromKey || monthThroughOptions.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setRangeThroughKey((t) => {
      if (!t || t < rangeFromKey) return rangeFromKey;
      if (monthThroughOptions.some((o) => o.value === t)) return t;
      return monthThroughOptions[monthThroughOptions.length - 1].value;
    });
  }, [rangeFromKey, monthThroughOptions]);

  const flushSave = useCallback(
    async (
      monthKey: string,
      accountId: string,
      magnitude: number | null,
      saveSeq: number,
    ) => {
      const saveKey = makeCellBufferKey(monthKey, accountId);
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "setCell",
          monthKey,
          accountId,
          amount: magnitude,
        }),
      });
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(j.message ?? "Save failed");
      }
      const data = (await res.json()) as {
        accounts: Account[];
        monthRows: MonthRow[];
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      applySheetPayload(data);
      setSavingCellKeys((prev) => {
        if (prev[saveKey] !== saveSeq) return prev;
        const next = { ...prev };
        delete next[saveKey];
        return next;
      });
      setPendingSaveMagnitudes((prev) => {
        if (prev[saveKey]?.seq !== saveSeq) return prev;
        const next = { ...prev };
        delete next[saveKey];
        return next;
      });
    },
    [applySheetPayload, router],
  );

  const scheduleCellSave = useCallback(
    (monthKey: string, accountId: string, magnitude: number | null) => {
      const key = makeCellBufferKey(monthKey, accountId);
      const nextSeq = (saveSeqRef.current.get(key) ?? 0) + 1;
      saveSeqRef.current.set(key, nextSeq);
      setSavingCellKeys((prev) => ({ ...prev, [key]: nextSeq }));
      setPendingSaveMagnitudes((prev) => ({
        ...prev,
        [key]: { seq: nextSeq, magnitude },
      }));
      const prev = debouncers.current.get(key);
      if (prev) window.clearTimeout(prev);
      const t = window.setTimeout(() => {
        debouncers.current.delete(key);
        void flushSave(monthKey, accountId, magnitude, nextSeq).catch((e) => {
          setError(e instanceof Error ? e.message : "Save failed");
          setSavingCellKeys((prev) => {
            if (prev[key] !== nextSeq) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
          setPendingSaveMagnitudes((prev) => {
            if (prev[key]?.seq !== nextSeq) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
        });
      }, 450);
      debouncers.current.set(key, t);
    },
    [flushSave],
  );

  const handleToggleBalanceCellsLocked = useCallback(() => {
    setBalanceCellsLocked((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MB_CELLS_LOCKED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      if (next) {
        // Locking also hides the Add account/month buttons below -- close
        // any panel that was left open so it doesn't reappear already
        // expanded the next time the sheet is unlocked.
        setActionsPanel(null);
      }
      return next;
    });
  }, []);

  const handleExportMonthlyBalancesCsv = useCallback(() => {
    const csv = buildMonthlyBalancesGroupedTotalsCsv(accounts, monthRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    a.href = url;
    a.download = `monthly-balances-export-${iso}.csv`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [accounts, monthRows]);

  const handleExportAccountDetailsPdf = useCallback(async () => {
    // jsPDF (+ autotable) is ~530KB; load it only when someone actually exports,
    // instead of shipping it with the whole Monthly Balances page.
    const { buildAccountDetailsPdf } = await import("@/lib/monthly-balances-export-pdf");
    const doc = buildAccountDetailsPdf(accounts);
    const d = new Date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    doc.save(`account-details-${iso}.pdf`);
  }, [accounts]);

  /** Commit active cell edit when locking (same as input blur). */
  useEffect(() => {
    if (!balanceCellsLocked || !editingCellKey) return;
    const sep = editingCellKey.indexOf("::");
    if (sep <= 0) return;
    const monthKey = editingCellKey.slice(0, sep);
    const accountId = editingCellKey.slice(sep + 2);
    const account = accounts.find((x) => x.id === accountId);
    const row = monthRows.find((r) => r.monthKey === monthKey);
    const signed =
      typeof row?.balances?.[accountId] === "number" &&
      Number.isFinite(row.balances[accountId])
        ? row.balances[accountId]
        : undefined;
    const raw =
      buffers[editingCellKey] ??
      (account ? signedToDisplayMagnitude(account, signed) : "");
    const mag = parseInputToMagnitude(raw);
    const tkey = makeCellBufferKey(monthKey, accountId);
    const prevT = debouncers.current.get(tkey);
    if (prevT) window.clearTimeout(prevT);
    debouncers.current.delete(tkey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs state from an external source (props/DOM/browser) when it changes
    setBuffers((prev) => {
      const next = { ...prev };
      delete next[editingCellKey];
      return next;
    });
    setEditingCellKey(null);
    const nextSeq = (saveSeqRef.current.get(tkey) ?? 0) + 1;
    saveSeqRef.current.set(tkey, nextSeq);
    setSavingCellKeys((prev) => ({ ...prev, [tkey]: nextSeq }));
    setPendingSaveMagnitudes((prev) => ({
      ...prev,
      [tkey]: { seq: nextSeq, magnitude: mag },
    }));
    void flushSave(monthKey, accountId, mag, nextSeq).catch((err) => {
      setError(err instanceof Error ? err.message : "Save failed");
      setSavingCellKeys((prev) => {
        if (prev[tkey] !== nextSeq) return prev;
        const next = { ...prev };
        delete next[tkey];
        return next;
      });
      setPendingSaveMagnitudes((prev) => {
        if (prev[tkey]?.seq !== nextSeq) return prev;
        const next = { ...prev };
        delete next[tkey];
        return next;
      });
    });
  }, [
    balanceCellsLocked,
    editingCellKey,
    buffers,
    accounts,
    monthRows,
    flushSave,
  ]);

  useEffect(() => {
    if (!editingCellKey) return;
    const sep = editingCellKey.indexOf("::");
    if (sep <= 0) return;
    const monthKey = editingCellKey.slice(0, sep);
    const accountId = editingCellKey.slice(sep + 2);
    const inputId = `cell-${monthKey}-${accountId}`;
    requestAnimationFrame(() => {
      const el = document.getElementById(inputId) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    });
  }, [editingCellKey]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setArchivedConflict(null);
    const name = newName.trim();
    if (!name) return;
    setAdding(true);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "addAccount",
          name,
          kind: newKind,
          accountType: newAccountType,
          currency: newCurrency,
          ...(isUnvestedRsuAsset(newKind, newAccountType)
            ? { vestingDate: newVestingDate }
            : {}),
          ...(isRealEstateAsset(newKind, newAccountType)
            ? { annualGrowthPercent: Number(newAnnualGrowthPercent) }
            : {}),
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        code?: string;
        archivedAccountId?: string;
        accounts?: Account[];
        monthRows?: unknown;
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (
        res.status === 409 &&
        j.code === "ARCHIVED_ACCOUNT_EXISTS" &&
        typeof j.archivedAccountId === "string"
      ) {
        setArchivedConflict({
          id: j.archivedAccountId,
          message:
            j.message ??
            `An archived account named "${name}" already exists. Restore it instead of creating a new one.`,
        });
        return;
      }
      if (!res.ok) {
        throw new Error(j.message ?? "Could not add account");
      }
      if (!Array.isArray(j.accounts) || !Array.isArray(j.monthRows)) {
        throw new Error("Could not add account");
      }
      applySheetPayload(j);
      setNewName("");
      setNewKind("Asset");
      setNewAccountType(ASSET_ACCOUNT_TYPES[0]);
      setNewVestingDate(defaultUnvestedRsuVestingDateIso());
      setNewAnnualGrowthPercent("4");
      setNewCurrency("USD");
      setActionsPanel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add account");
    } finally {
      setAdding(false);
    }
  };

  const openArchiveModal = useCallback((account: Account) => {
    setArchiveTarget(account);
    setArchiveConfirmInput("");
    window.setTimeout(() => {
      void import("bootstrap/js/dist/modal").then((mod) => {
        const Modal = mod.default;
        const el = archiveModalElRef.current;
        if (!el) return;
        archiveBsModalRef.current = Modal.getOrCreateInstance(el, {
          backdrop: "static",
          keyboard: false,
        });
        archiveBsModalRef.current.show();
      });
    }, 0);
  }, []);

  const openAccountInfoModal = useCallback((account: Account) => {
    setAccountDetailsTarget(account);
    window.setTimeout(() => {
      void import("bootstrap/js/dist/modal").then((mod) => {
        const Modal = mod.default;
        const el = accountInfoModalElRef.current;
        if (!el) return;
        accountInfoBsModalRef.current = Modal.getOrCreateInstance(el, {
          backdrop: true,
          keyboard: true,
        });
        accountInfoBsModalRef.current.show();
      });
    }, 0);
  }, []);

  const handleArchiveFromAccountDetails = useCallback(() => {
    const a = accountDetailsTarget;
    if (!a) return;
    const el = accountInfoModalElRef.current;
    const runArchive = () => {
      openArchiveModal(a);
    };
    if (el && accountInfoBsModalRef.current) {
      el.addEventListener("hidden.bs.modal", runArchive, { once: true });
      accountInfoBsModalRef.current.hide();
      return;
    }
    setAccountDetailsTarget(null);
    runArchive();
  }, [accountDetailsTarget, openArchiveModal]);

  const handleSaveAccountDetails = async () => {
    if (!accountDetailsTarget || !accountDetailsForm) return;
    const name = accountDetailsForm.name.trim();
    if (!name) {
      setError("Account name is required.");
      return;
    }
    setSavingAccountDetails(true);
    setError(null);
    setAccountDetailsArchivedConflict(null);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "updateAccount",
          accountId: accountDetailsTarget.id,
          name,
          kind: accountDetailsForm.kind,
          accountType: accountDetailsForm.accountType,
          currency: accountDetailsForm.currency,
          ...(isUnvestedRsuAsset(
            accountDetailsForm.kind,
            accountDetailsForm.accountType,
          )
            ? { vestingDate: accountDetailsForm.vestingDate ?? "" }
            : {}),
          ...(isRealEstateAsset(
            accountDetailsForm.kind,
            accountDetailsForm.accountType,
          )
            ? {
                annualGrowthPercent: Number(
                  accountDetailsForm.annualGrowthPercent ?? "",
                ),
              }
            : {}),
          exemptFromNetWorth: accountDetailsForm.exemptFromNetWorth,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        code?: string;
        archivedAccountId?: string;
        accounts?: Account[];
        monthRows?: unknown;
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (
        res.status === 409 &&
        j.code === "ARCHIVED_ACCOUNT_EXISTS" &&
        typeof j.archivedAccountId === "string"
      ) {
        setAccountDetailsArchivedConflict({
          id: j.archivedAccountId,
          message:
            j.message ??
            `An archived account named "${name}" already exists. Restore it instead of renaming to this name.`,
        });
        return;
      }
      if (!res.ok) {
        throw new Error(j.message ?? "Could not save account");
      }
      if (!Array.isArray(j.accounts) || !Array.isArray(j.monthRows)) {
        throw new Error("Could not save account");
      }
      applySheetPayload(j);
      const id = accountDetailsTarget.id;
      const updated = j.accounts.find((a) => a.id === id);
      if (updated) setAccountDetailsTarget(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save account");
    } finally {
      setSavingAccountDetails(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget || archiveConfirmInput !== ARCHIVE_CONFIRM_PHRASE)
      return;
    setArchiving(true);
    setError(null);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "removeAccount",
          accountId: archiveTarget.id,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        accounts?: Account[];
        monthRows?: unknown;
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (!res.ok) {
        throw new Error(j.message ?? "Could not archive account");
      }
      if (!Array.isArray(j.accounts) || !Array.isArray(j.monthRows)) {
        throw new Error("Could not archive account");
      }
      const id = archiveTarget.id;
      applySheetPayload(j);
      setBuffers((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (k.endsWith(`::${id}`)) delete next[k];
        }
        return next;
      });
      setEditingCellKey(null);
      archiveBsModalRef.current?.hide();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not archive account",
      );
    } finally {
      setArchiving(false);
    }
  };

  const handleRestoreArchivedAccount = async (accountId: string) => {
    setError(null);
    setRestoringArchived(true);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "restoreAccount", accountId }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        accounts?: Account[];
        monthRows?: unknown;
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (!res.ok) {
        throw new Error(j.message ?? "Could not restore account");
      }
      if (!Array.isArray(j.accounts) || !Array.isArray(j.monthRows)) {
        throw new Error("Could not restore account");
      }
      applySheetPayload(j);
      setArchivedConflict(null);
      setAccountDetailsArchivedConflict(null);
      setActionsPanel(null);
      setEditingCellKey(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not restore account",
      );
    } finally {
      setRestoringArchived(false);
    }
  };

  const handleConfirmDeleteMonth = async () => {
    if (!deleteMonthTargetKey || deletingMonth || !deleteMonthConfirmValid)
      return;
    const targetKey = deleteMonthTargetKey;
    setDeletingMonth(true);
    setError(null);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "removeMonth", monthKey: targetKey }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        message?: string;
        accounts?: Account[];
        monthRows?: unknown;
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (!res.ok) {
        throw new Error(j.message ?? "Could not delete month");
      }
      if (!Array.isArray(j.accounts) || !Array.isArray(j.monthRows)) {
        throw new Error("Could not delete month");
      }
      applySheetPayload(j);
      setBuffers((prev) => {
        const next = { ...prev };
        const prefix = `${targetKey}::`;
        for (const k of Object.keys(next)) {
          if (k.startsWith(prefix)) delete next[k];
        }
        return next;
      });
      setExpandedMobileMonthKey((prev) => (prev === targetKey ? null : prev));
      setEditingCellKey(null);
      deleteMonthBsModalRef.current?.hide();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete month");
    } finally {
      setDeletingMonth(false);
    }
  };

  const handleAddMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addMonthKey) return;
    setAddingMonth(true);
    setError(null);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "addMonth", monthKey: addMonthKey }),
      });
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (res.status === 409) {
        setError("That month is already in the table.");
        return;
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(j.message ?? "Could not add month");
      }
      const data = (await res.json()) as {
        accounts: Account[];
        monthRows: MonthRow[];
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      applySheetPayload(data);
      setActionsPanel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add month");
    } finally {
      setAddingMonth(false);
    }
  };

  const handleAddMonthRange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rangeFromKey || !rangeThroughKey) return;
    setAddingMonth(true);
    setError(null);
    try {
      const res = await fetch("/api/monthly-balances", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "addMonthRange",
          fromMonthKey: rangeFromKey,
          throughMonthKey: rangeThroughKey,
        }),
      });
      if (res.status === 401) {
        router.replace(MONTHLY_BALANCES_LOGIN_CALLBACK);
        return;
      }
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(j.message ?? "Could not add months");
      }
      const data = (await res.json()) as {
        accounts: Account[];
        monthRows: MonthRow[];
        rates?: unknown;
        hiddenColumnIds?: unknown;
      };
      applySheetPayload(data);
      setActionsPanel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add months");
    } finally {
      setAddingMonth(false);
    }
  };

  const getSigned = (
    monthKey: string,
    accountId: string,
  ): number | undefined => {
    const row = monthRows.find((r) => r.monthKey === monthKey);
    const v = row?.balances?.[accountId];
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };

  const netUsdBarChartPoints = useMemo((): NetUsdBarPoint[] => {
    const getSignedLocal = (
      monthKey: string,
      accountId: string,
    ): number | undefined => {
      const row = monthRows.find((r) => r.monthKey === monthKey);
      const v = row?.balances?.[accountId];
      return typeof v === "number" && Number.isFinite(v) ? v : undefined;
    };
    const chronological = [...monthRows].sort((a, b) =>
      monthKeyCompareDesc(b.monthKey, a.monthKey),
    );
    return chronological.map((row) => {
      const summary = netSummaryForMonth(
        row.monthKey,
        accounts,
        getSignedLocal,
        ratesForMonth(row.monthKey),
      );
      const d = parseMonthKey(row.monthKey);
      const shortLabel =
        d?.toLocaleString(undefined, { month: "short", year: "2-digit" }) ??
        row.monthKey;
      if (summary.kind === "ok") {
        return {
          monthKey: row.monthKey,
          shortLabel,
          kind: "ok" as const,
          netUsd: summary.net,
          homeEquityUsd: homeEquityUsdForMonth(
            accounts,
            (id) => getSignedLocal(row.monthKey, id),
            ratesForMonth(row.monthKey),
          ),
        };
      }
      if (summary.kind === "empty") {
        return { monthKey: row.monthKey, shortLabel, kind: "empty" as const };
      }
      return { monthKey: row.monthKey, shortLabel, kind: "mixed" as const };
    });
  }, [monthRows, accounts, ratesForMonth]);

  /** Net-worth change versus the previous recorded month (rows are newest first). */
  const netChangeByMonth = useMemo(() => {
    const out = new Map<string, { change: number; pct: number | null } | null>();
    const nets = monthRows.map((row) => {
      const s = netSummaryForMonth(
        row.monthKey,
        accounts,
        (m, id) => {
          const v = monthRows.find((r) => r.monthKey === m)?.balances?.[id];
          return typeof v === "number" && Number.isFinite(v) ? v : undefined;
        },
        ratesForMonth(row.monthKey),
      );
      return s.kind === "ok" ? s.net : null;
    });
    monthRows.forEach((row, i) => {
      const cur = nets[i];
      const prev = nets[i + 1];
      out.set(
        row.monthKey,
        cur !== null && prev !== undefined && prev !== null
          ? {
              change: cur - prev,
              pct: Math.abs(prev) > 1e-9 ? ((cur - prev) / Math.abs(prev)) * 100 : null,
            }
          : null,
      );
    });
    return out;
  }, [monthRows, accounts, ratesForMonth]);

  /** Headline figures for the summary strip: latest net worth, its change, and assets / debts. */
  const summaryStats = useMemo(() => {
    const okPoints = netUsdBarChartPoints.filter(
      (pt): pt is NetUsdBarPoint & { kind: "ok"; netUsd: number } =>
        pt.kind === "ok",
    );
    const latest = okPoints[okPoints.length - 1];
    if (!latest) return null;
    const prev = okPoints[okPoints.length - 2] ?? null;
    const d = parseMonthKey(latest.monthKey);
    let yearAgo: (typeof okPoints)[number] | null = null;
    if (d) {
      const key = `${d.getFullYear() - 1}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      yearAgo = okPoints.find((pt) => pt.monthKey === key) ?? null;
    }
    let assets = 0;
    let debts = 0;
    const row = monthRows.find((r) => r.monthKey === latest.monthKey);
    const latestRates = ratesForMonth(latest.monthKey);
    for (const a of accounts) {
      if (a.exemptFromNetWorth) continue;
      const v = row?.balances?.[a.id];
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      const rate = latestRates[(a.currency ?? "USD").toUpperCase()];
      if (!rate) continue;
      if (a.kind === "Debt") debts += Math.abs(v) * rate;
      else assets += v * rate;
    }
    return {
      monthKey: latest.monthKey,
      net: latest.netUsd,
      monthChange: prev ? latest.netUsd - prev.netUsd : null,
      yearChange: yearAgo ? latest.netUsd - yearAgo.netUsd : null,
      assets,
      debts,
    };
  }, [netUsdBarChartPoints, monthRows, accounts, ratesForMonth]);

  /**
   * Year averages for the chart. The stored rows use today's rate; in "Rate at the time" mode
   * they are recomputed here from the monthly points, which already use month-end rates.
   */
  const yearlyRowsForView = useMemo((): YearlyAverageRow[] => {
    // Stored rows are USD at today's rate; with other currencies on the sheet, derive them from
    // the monthly points, which already use the chosen currency and rate mode.
    if (!hasForeignCurrency) return yearlyRows;
    const byYear = new Map<number, { sum: number; count: number }>();
    for (const pt of netUsdBarChartPoints) {
      if (pt.kind !== "ok") continue;
      const year = Number.parseInt(pt.monthKey.slice(0, 4), 10);
      if (!Number.isFinite(year)) continue;
      const agg = byYear.get(year) ?? { sum: 0, count: 0 };
      agg.sum += pt.netUsd;
      agg.count += 1;
      byYear.set(year, agg);
    }
    if (byYear.size === 0) return yearlyRows;
    return [...byYear.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([year, { sum, count }]) => ({
        year,
        averageNetUsd: Math.round((sum / count) * 100) / 100,
        monthCount: count,
      }));
  }, [hasForeignCurrency, yearlyRows, netUsdBarChartPoints]);

  const isDesktopTable = useMediaMinMd();

  const renderAccountBalanceEditor = (monthKey: string, a: Account) => {
    const signed = getSigned(monthKey, a.id);
    const key = makeCellBufferKey(monthKey, a.id);
    const buffer = buffers[key];
    const display =
      buffer !== undefined ? buffer : signedToDisplayMagnitude(a, signed);
    const isSavingCell = savingCellKeys[key] !== undefined;
    const pendingForCell = pendingSaveMagnitudes[key];
    const usePendingDisplay =
      isSavingCell &&
      pendingForCell !== undefined &&
      pendingForCell.seq === savingCellKeys[key];
    const displayAmount = usePendingDisplay
      ? magnitudeToGroupedAmountDisplay(pendingForCell.magnitude)
      : signedToGroupedAmountDisplay(a, signed);
    const inputId = `cell-${monthKey}-${a.id}`;
    const displayText = displayAmount.trim() === "" ? "—" : displayAmount;
    if (balanceCellsLocked) {
      return (
        <span
          className="monthly-balances-cell-display monthly-balances-cell-display--locked"
          aria-label={`${a.name} for ${formatMonthLabel(monthKey)}: ${displayAmount === "" || displayAmount.trim() === "" ? "empty" : displayAmount}. Editing locked.`}
        >
          {displayText}
        </span>
      );
    }
    if (editingCellKey === key) {
      return (
        <>
          <label className="visually-hidden" htmlFor={inputId}>
            {a.name} balance for {formatMonthLabel(monthKey)}
          </label>
          <input
            id={inputId}
            className="form-control form-control-sm monthly-balances-cell-input text-end"
            inputMode="decimal"
            placeholder="—"
            value={display}
            onChange={(e) => {
              const v = e.target.value;
              setBuffers((prev) => ({ ...prev, [key]: v }));
              const mag = parseInputToMagnitude(v);
              scheduleCellSave(monthKey, a.id, mag);
            }}
            onBlur={() => {
              const mag = parseInputToMagnitude(
                buffers[key] ?? signedToDisplayMagnitude(a, signed),
              );
              setBuffers((prev) => {
                const next = { ...prev };
                delete next[key];
                return next;
              });
              const tkey = makeCellBufferKey(monthKey, a.id);
              const nextSeq = (saveSeqRef.current.get(tkey) ?? 0) + 1;
              saveSeqRef.current.set(tkey, nextSeq);
              setSavingCellKeys((prev) => ({ ...prev, [tkey]: nextSeq }));
              setPendingSaveMagnitudes((prev) => ({
                ...prev,
                [tkey]: { seq: nextSeq, magnitude: mag },
              }));
              void flushSave(monthKey, a.id, mag, nextSeq).catch((err) => {
                setError(err instanceof Error ? err.message : "Save failed");
                setSavingCellKeys((prev) => {
                  if (prev[tkey] !== nextSeq) return prev;
                  const next = { ...prev };
                  delete next[tkey];
                  return next;
                });
                setPendingSaveMagnitudes((prev) => {
                  if (prev[tkey]?.seq !== nextSeq) return prev;
                  const next = { ...prev };
                  delete next[tkey];
                  return next;
                });
              });
              const prevT = debouncers.current.get(tkey);
              if (prevT) window.clearTimeout(prevT);
              debouncers.current.delete(tkey);
              setEditingCellKey(null);
            }}
          />
        </>
      );
    }
    return (
      <button
        type="button"
        className="monthly-balances-cell-display"
        aria-label={`${a.name} for ${formatMonthLabel(monthKey)}: ${displayAmount === "" || displayAmount.trim() === "" ? "empty" : displayAmount}. Click to edit.`}
        onClick={() => setEditingCellKey(key)}
      >
        {displayText}
      </button>
    );
  };

  if (status === "loading") {
    return (
      <div className="d-flex align-items-center justify-content-center py-5 gap-2 text-secondary">
        <span className="spinner-border spinner-border-sm" aria-hidden />
        <span>Loading…</span>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return (
      <div className="d-flex align-items-center justify-content-center py-5 gap-2 text-secondary">
        <span className="spinner-border spinner-border-sm" aria-hidden />
        <span>Redirecting to sign in…</span>
      </div>
    );
  }

  return (
    <>
      {error ? (
        <div className="alert glass-alert-danger mb-3" role="alert">
          {error}
        </div>
      ) : null}

      <section
        className="card glass-card mb-3 monthly-balances-page-heading"
        aria-label="Monthly Balances"
      >
        <div className="card-body monthly-balances-page-heading-body py-3 px-3 px-sm-4">
          <h2 className="h5 mb-0">Monthly Balances</h2>
        </div>
      </section>

      {loading ? (
        <div
          className="monthly-balances-sheet-loading card glass-card d-flex flex-column align-items-center justify-content-center gap-3 py-5 px-3 text-secondary mb-4 flex-grow-1"
          role="status"
          aria-live="polite"
          aria-busy="true"
          style={{ minHeight: "12rem" }}
        >
          <span className="spinner-border" aria-hidden />
          <span className="small">Loading table…</span>
        </div>
      ) : (
        <>
            {accounts.length === 0 && monthRows.length === 0 ? (
              <p className="text-secondary small mb-3">
                The table is empty until you add a month and/or an account.
                Use <strong>Add new month</strong> or{" "}
                <strong>Add new account</strong> to begin.
              </p>
            ) : accounts.length === 0 && monthRows.length > 0 ? (
              <p className="text-secondary small mb-3">
                You have month rows. Use <strong>Add new account</strong> to add
                balance columns and enter amounts.
              </p>
            ) : null}

            <section
              className="monthly-balances-chart-view-section mb-3"
              aria-labelledby="mb-chart-view-heading"
            >
              <h3
                id="mb-chart-view-heading"
                className="monthly-balances-chart-view-section__subheading"
              >
                Charts
              </h3>
              <div className="monthly-balances-toolbar mb-3">
                <div className="monthly-balances-toolbar-inner">
                  <div
                    className="mb-bar mb-bar--tabs"
                    role="group"
                    aria-label="Monthly Sheet, Year Averages, or Projections"
                  >
                    {(
                      [
                        ["sheet", "Monthly Sheet", "bi-table"],
                        ["yearly", "Year Averages", "bi-calendar3"],
                        ["projections", "Projections", "bi-graph-up-arrow"],
                      ] as const
                    ).map(([key, label, icon]) => (
                      <button
                        key={key}
                        type="button"
                        className={`mb-bar__item${tableView === key ? " is-active" : ""}`}
                        aria-pressed={tableView === key}
                        onClick={() => setTableViewPersisted(key)}
                      >
                        <i className={`bi ${icon} mb-bar__icon`} aria-hidden />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {hasForeignCurrency ? (
                <div className="mb-fx-row mb-3">
                  <div
                    className="segmented"
                    role="group"
                    aria-label="Currency to show totals in"
                  >
                    {displayCurrencyOptions.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`segmented__btn${displayCurrency === c ? " is-active" : ""}`}
                        aria-pressed={displayCurrency === c}
                        onClick={() => setDisplayCurrencyPersisted(c)}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  {tableView !== "projections" ? (
                  <div
                    className="segmented segmented--fill-phone segmented--natural"
                    role="group"
                    aria-label="Exchange rate used to convert balances to USD"
                  >
                    {(
                      [
                        ["historical", "Rate at the Time"],
                        ["today", "Today\u2019s Rate"],
                        ["average", "10-Year Average"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`segmented__btn${fxMode === key ? " is-active" : ""}`}
                        aria-pressed={fxMode === key}
                        onClick={() => setFxModePersisted(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  ) : null}
                  <p className="mb-fx-row__note">
                    {tableView === "projections"
                      ? `Projections are converted at today\u2019s rate${todayRateLabel ? ` (${todayRateLabel})` : ""}.`
                      : fxMode === "historical"
                      ? "Each month is converted at its month-end rate, so totals include currency moves."
                      : fxMode === "average"
                      ? `Every month is converted at the average rate of the last 10 years${averageRateLabel ? ` (${averageRateLabel})` : ""}, so changes reflect balances only.${withoutAverage.length ? ` No average is available for ${withoutAverage.join(", ")}, so today\u2019s rate is used.` : ""}`
                      : `Every month is converted at today\u2019s rate${todayRateLabel ? ` (${todayRateLabel})` : ""}, so changes reflect balances only.`}
                  </p>
                </div>
              ) : null}

            {tableView === "sheet" ? (
              accounts.length === 0 && monthRows.length === 0 ? null : (
                <>
                  {accounts.length > 0 && visibleAccounts.length === 0 ? (
                    <div
                      className="alert alert-secondary glass-alert mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2"
                      role="status"
                    >
                      <span className="small mb-0">
                        All account columns are hidden. Use{" "}
                        <strong>Columns</strong> to show accounts again.
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm filter-apply-button text-nowrap"
                        onClick={() => openColumnsModal()}
                      >
                        Open Columns
                      </button>
                    </div>
                  ) : null}
                  {accounts.length > 0 && monthRows.length > 0 ? (
                    <section
                      className="monthly-balances-net-chart-section mb-3"
                      aria-labelledby="mb-net-usd-chart-heading"
                    >
                      <div className="mb-summary">
                        <div className="mb-summary__top">
                          <h2
                            id="mb-net-usd-chart-heading"
                            className="mb-summary__label"
                          >
                            {summaryStats
                              ? `Net worth, ${formatMonthLabelShort(summaryStats.monthKey)}`
                              : "Net worth"}
                          </h2>
                          <button
                            type="button"
                            className="btn btn-link p-0 monthly-balances-account-info-btn mb-summary__info"
                            onClick={() => setShowMonthlyChartInfo((v) => !v)}
                            aria-expanded={showMonthlyChartInfo}
                            aria-controls="mb-net-usd-chart-caption"
                            aria-label="About this chart"
                            title="About this chart"
                          >
                            <i className="bi bi-info-circle" aria-hidden />
                          </button>
                        </div>
                        {summaryStats ? (
                          <div className="mb-summary__row">
                            <span className="mb-summary__value">
                              {wholeMoney(displayCurrency).format(summaryStats.net)}
                            </span>
                            <span className="mb-summary__chips">
                              {(
                                [
                                  ["this month", summaryStats.monthChange],
                                  ["this year", summaryStats.yearChange],
                                ] as const
                              ).map(([label, delta]) =>
                                delta === null ? null : (
                                  <span
                                    key={label}
                                    className={`mb-chip ${
                                      Math.round(delta) === 0
                                        ? ""
                                        : delta > 0
                                          ? "mb-chip--up"
                                          : "mb-chip--down"
                                    }`}
                                  >
                                    {formatSignedWholeMoney(delta, displayCurrency)}{" "}
                                    <span className="mb-chip__label">
                                      {label}
                                    </span>
                                  </span>
                                ),
                              )}
                            </span>
                          </div>
                        ) : null}
                      </div>
                      {showMonthlyChartInfo ? (
                        <p
                          id="mb-net-usd-chart-caption"
                          className="small mb-2 mb-md-3"
                        >
                          Monthly net worth ({displayCurrency}) trend, earliest on the left.
                        </p>
                      ) : null}
                      <DisplayCurrencyContext.Provider value={displayCurrency}><MonthlyNetUsdBarChart points={netUsdBarChartPoints} /></DisplayCurrencyContext.Provider>
                      {summaryStats ? (
                        <dl className="mb-facts">
                          <div>
                            <dt>Assets</dt>
                            <dd>{wholeMoney(displayCurrency).format(summaryStats.assets)}</dd>
                          </div>
                          <div>
                            <dt>Debts</dt>
                            <dd>{wholeMoney(displayCurrency).format(summaryStats.debts)}</dd>
                          </div>
                          <div>
                            <dt>Months tracked</dt>
                            <dd>{monthRows.length}</dd>
                          </div>
                        </dl>
                      ) : null}
                    </section>
                  ) : null}
                </>
              )
            ) : tableView === "yearly" ? (
            <section
              className="monthly-balances-net-chart-section mb-4"
              aria-labelledby="mb-yearly-averages-heading"
            >
              <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                <h2
                  id="mb-yearly-averages-heading"
                  className="mb-0 monthly-balances-net-chart-section__title"
                >
                  Average Monthly Net ({displayCurrency}) by Year
                </h2>
                <button
                  type="button"
                  className="btn btn-link p-0 monthly-balances-account-info-btn"
                  onClick={() => setShowYearlyChartInfo((v) => !v)}
                  aria-expanded={showYearlyChartInfo}
                  aria-controls="mb-yearly-averages-caption"
                  aria-label="About this chart"
                  title="About this chart"
                >
                  <i className="bi bi-info-circle" aria-hidden />
                </button>
              </div>
              {showYearlyChartInfo ? (
                <p
                  id="mb-yearly-averages-caption"
                  className="small text-secondary mb-3 mb-lg-4"
                >
                  Mean of monthly Net ({displayCurrency}) for each calendar year. Uses the same
                  Net rules as the monthly sheet (exemptions, FX) — column
                  visibility does not affect Net ({displayCurrency}).
                </p>
              ) : null}
              {yearlyLoading ? (
                <div
                  className="d-flex flex-column align-items-center justify-content-center gap-2 py-5 text-secondary"
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                >
                  <span className="spinner-border spinner-border-sm" aria-hidden />
                  <span className="small">Loading yearly averages…</span>
                </div>
              ) : yearlyError ? (
                <div className="alert alert-danger glass-alert mb-0" role="alert">
                  {yearlyError}
                </div>
              ) : yearlyRows.length === 0 ? (
                <p className="text-secondary small mb-0">
                  No yearly averages yet. Add balances on the monthly sheet and
                  save; averages sync when the sheet updates or when you open this
                  page.
                </p>
              ) : (
                <DisplayCurrencyContext.Provider value={displayCurrency}><YearlyNetUsdBarChart rows={yearlyRowsForView} /></DisplayCurrencyContext.Provider>
              )}
              {yearlyRows.length > 0 && !yearlyLoading && !yearlyError ? (
                <p className="small text-secondary monthly-balances-footnote mb-0 mt-3">
                  <i className="bi bi-info-circle me-1" aria-hidden />
                  Each point is the mean monthly Net ({displayCurrency}) for that year; the sub-label shows how many months were included.
                </p>
              ) : null}
            </section>
            ) : (
            <section
              className="monthly-balances-net-chart-section mb-4"
              aria-labelledby="mb-projections-heading"
            >
              <h2
                id="mb-projections-heading"
                className="h6 fw-semibold mb-2 monthly-balances-net-chart-section__title"
              >
                Net Worth Projections
              </h2>
              {yearlyLoading ? (
                <div
                  className="d-flex flex-column align-items-center justify-content-center gap-2 py-5 text-secondary"
                  role="status"
                  aria-live="polite"
                  aria-busy="true"
                >
                  <span className="spinner-border spinner-border-sm" aria-hidden />
                  <span className="small">Loading projections…</span>
                </div>
              ) : yearlyError ? (
                <div className="alert alert-danger glass-alert mb-0" role="alert">
                  {yearlyError}
                </div>
              ) : (
                <DisplayCurrencyContext.Provider value={displayCurrency}>
                <NetWorthProjectionCharts
                  projection={projectionPayload}
                  monteCarloYearSummaries={monteCarloYearSummaries}
                  usdToDisplay={usdToDisplayToday}
                />
                </DisplayCurrencyContext.Provider>
              )}
            </section>
            )}

            </section>

            <section
            className="monthly-balances-toolbar monthly-balances-table-toolbar mb-3"
            aria-label="Balance table tools"
          >
            <div className="monthly-balances-toolbar-inner">
              <div className="mb-bar" role="toolbar" aria-label="Sheet tools">
                <button
                  type="button"
                  className={`mb-bar__item${balanceCellsLocked ? "" : " is-active mb-bar__item--unlocked"}`}
                  onClick={handleToggleBalanceCellsLocked}
                  aria-pressed={!balanceCellsLocked}
                  title={
                    balanceCellsLocked
                      ? "Unlock the sheet to edit balances"
                      : "Lock the sheet (read-only)"
                  }
                >
                  <i
                    className={`bi ${balanceCellsLocked ? "bi-lock-fill" : "bi-unlock"} mb-bar__icon`}
                    aria-hidden
                  />
                  <span>{balanceCellsLocked ? "Locked" : "Unlocked"}</span>
                </button>

                <div className="dropdown mb-bar__dropdown">
                  <button
                    type="button"
                    className="mb-bar__item"
                    data-bs-toggle="dropdown"
                    aria-expanded="false"
                    disabled={balanceCellsLocked}
                    title={
                      balanceCellsLocked
                        ? "Unlock the sheet to add accounts or months"
                        : "Add an account or a month"
                    }
                  >
                    <i className="bi bi-plus-lg mb-bar__icon" aria-hidden />
                    <span>Add</span>
                    <i className="bi bi-chevron-down mb-bar__chevron" aria-hidden />
                  </button>
                  <ul className="dropdown-menu mb-bar__menu">
                    <li>
                      <button
                        type="button"
                        className="dropdown-item d-flex align-items-center gap-2"
                        onClick={() => setActionsPanel("account")}
                      >
                        <i className="bi bi-wallet2" aria-hidden />
                        Account
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className="dropdown-item d-flex align-items-center gap-2"
                        onClick={() => setActionsPanel("month")}
                      >
                        <i className="bi bi-calendar-plus" aria-hidden />
                        Month
                      </button>
                    </li>
                  </ul>
                </div>

                <div className="dropdown mb-bar__dropdown">
                  <button
                    type="button"
                    className="mb-bar__item"
                    data-bs-toggle="dropdown"
                    aria-expanded="false"
                    title="Export, upload, or manage columns"
                  >
                    <span>Data</span>
                    <i className="bi bi-chevron-down mb-bar__chevron" aria-hidden />
                  </button>
                  <ul className="dropdown-menu dropdown-menu-end mb-bar__menu">
                    <li>
                      <button
                        type="button"
                        className="dropdown-item d-flex align-items-center gap-2"
                        disabled={loading || monthRows.length === 0}
                        onClick={handleExportMonthlyBalancesCsv}
                      >
                        <i className="bi bi-file-earmark-arrow-down" aria-hidden />
                        Export CSV
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className="dropdown-item d-flex align-items-center gap-2"
                        disabled={loading || accounts.length === 0}
                        onClick={handleExportAccountDetailsPdf}
                      >
                        <i className="bi bi-file-earmark-pdf" aria-hidden />
                        Export Account Details
                      </button>
                    </li>
                    <li>
                      <Link
                        href="/monthly-balances/upload"
                        className="dropdown-item d-flex align-items-center gap-2"
                      >
                        <i className="bi bi-file-earmark-arrow-up" aria-hidden />
                        Upload from CSV
                      </Link>
                    </li>
                    {accounts.length > 0 ? (
                      <li>
                        <button
                          type="button"
                          className="dropdown-item d-flex align-items-center gap-2"
                          onClick={() => openColumnsModal()}
                        >
                          <i className="bi bi-layout-three-columns" aria-hidden />
                          Columns
                          {hiddenAccountColumnCount > 0 ? (
                            <span className="badge text-bg-secondary ms-auto">
                              {hiddenAccountColumnCount}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ) : null}
                  </ul>
                </div>
              </div>

              <p className="mb-bar__status" role="status">
                {balanceCellsLocked
                  ? "Locked: balances are read-only. Unlock to edit figures or add accounts and months."
                  : "Unlocked: click any figure to change it. Changes save as you type."}
              </p>

              <div className="monthly-balances-toolbar-expand">
                <div className="mb-0">
                  <div
                    id="mb-panel-add-account"
                    role="region"
                    aria-label="Add account"
                    className={`collapse monthly-balances-action-panel ${actionsPanel === "account" ? "show" : ""}`}
                  >
                    <div className="accordion-body rounded-3 border mb-0">
                      <p className="small text-secondary mb-3">
                        Enter a friendly name, asset or debt, account type, and
                        the currency balances will use. Debt balances are stored
                        as negative amounts for net math; enter positive numbers
                        (for example the amount owed).
                      </p>
                      {archivedConflict ? (
                        <div
                          className="alert alert-warning glass-alert mb-3 d-flex flex-column flex-sm-row align-items-sm-center gap-2"
                          role="status"
                        >
                          <span className="flex-grow-1 small mb-0">
                            {archivedConflict.message}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm filter-apply-button text-nowrap"
                            disabled={restoringArchived}
                            onClick={() =>
                              void handleRestoreArchivedAccount(
                                archivedConflict.id,
                              )
                            }
                          >
                            {restoringArchived ? (
                              <>
                                <span
                                  className="spinner-border spinner-border-sm me-2"
                                  aria-hidden
                                />
                                Restoring…
                              </>
                            ) : (
                              "Restore Archived Account"
                            )}
                          </button>
                        </div>
                      ) : null}
                      <form className="row g-3" onSubmit={handleAddAccount}>
                        <div className="col-md-4">
                          <label
                            htmlFor="mb-account-name"
                            className="form-label fw-semibold"
                          >
                            Account name
                          </label>
                          <input
                            id="mb-account-name"
                            className="form-control search-input-glass"
                            value={newName}
                            onChange={(e) => {
                              setNewName(e.target.value);
                              setArchivedConflict(null);
                            }}
                            placeholder="e.g. Main checking"
                            maxLength={120}
                            autoComplete="off"
                          />
                        </div>
                        <div className="col-md-4">
                          <label
                            htmlFor="mb-kind"
                            className="form-label fw-semibold"
                          >
                            Asset or debt
                          </label>
                          <select
                            id="mb-kind"
                            className="form-select glass-select"
                            value={newKind}
                            onChange={(e) =>
                              setNewKind(e.target.value as BalanceAccountKind)
                            }
                          >
                            <option value="Asset">Asset</option>
                            <option value="Debt">Debt</option>
                          </select>
                        </div>
                        <div className="col-md-4">
                          <label
                            htmlFor="mb-account-type"
                            className="form-label fw-semibold"
                          >
                            Account type
                          </label>
                          <select
                            id="mb-account-type"
                            className="form-select glass-select"
                            value={newAccountType}
                            onChange={(e) => {
                              const v = e.target.value;
                              setNewAccountType(v);
                              if (newKind === "Asset" && v === "Unvested RSU") {
                                setNewVestingDate(
                                  defaultUnvestedRsuVestingDateIso(),
                                );
                              }
                              if (newKind === "Asset" && v === "Real Estate") {
                                setNewAnnualGrowthPercent((prev) =>
                                  prev.trim() !== "" ? prev : "4",
                                );
                              }
                            }}
                          >
                            {typeOptions.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                        {newKind === "Asset" &&
                        newAccountType === "Unvested RSU" ? (
                          <div className="col-md-4">
                            <label
                              htmlFor="mb-rsu-vesting"
                              className="form-label fw-semibold"
                            >
                              Vesting date
                            </label>
                            <input
                              id="mb-rsu-vesting"
                              type="date"
                              className="form-control search-input-glass"
                              value={newVestingDate}
                              onChange={(e) =>
                                setNewVestingDate(e.target.value)
                              }
                              disabled={adding}
                            />
                          </div>
                        ) : null}
                        {newKind === "Asset" &&
                        newAccountType === "Real Estate" ? (
                          <div className="col-md-4">
                            <label
                              htmlFor="mb-real-estate-growth"
                              className="form-label fw-semibold"
                            >
                              Annual Growth (%)
                            </label>
                            <input
                              id="mb-real-estate-growth"
                              type="number"
                              inputMode="decimal"
                              min={-99}
                              max={100}
                              step="0.01"
                              className="form-control search-input-glass"
                              value={newAnnualGrowthPercent}
                              onChange={(e) =>
                                setNewAnnualGrowthPercent(e.target.value)
                              }
                              disabled={adding}
                            />
                          </div>
                        ) : null}
                        <div className="col-12 col-lg-8">
                          <CurrencySearchCombobox
                            id="mb-currency-combobox"
                            value={newCurrency}
                            onChange={setNewCurrency}
                            disabled={adding}
                          />
                        </div>
                        <div className="col-12 d-flex justify-content-end">
                          <button
                            type="submit"
                            className="btn filter-apply-button"
                            disabled={
                              adding ||
                              !newName.trim() ||
                              (isUnvestedRsuAsset(newKind, newAccountType) &&
                                !newVestingDate.trim()) ||
                              (isRealEstateAsset(newKind, newAccountType) &&
                                newAnnualGrowthPercent.trim() === "")
                            }
                          >
                            {adding ? (
                              <>
                                <span
                                  className="spinner-border spinner-border-sm me-2"
                                  aria-hidden
                                />
                                Adding…
                              </>
                            ) : (
                              "Save Account"
                            )}
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>

                  <div
                    id="mb-panel-add-month"
                    role="region"
                    aria-label="Add month"
                    className={`collapse monthly-balances-action-panel ${actionsPanel === "month" ? "show" : ""}`}
                  >
                    <div className="accordion-body rounded-3 border mb-0">
                      <p className="small text-secondary mb-3">
                        Add one month at a time, or add every month in a range
                        (skipping months already in the table). You can add
                        months before accounts; balance columns appear after
                        your first account.
                      </p>
                      <fieldset className="mb-3">
                        <legend className="form-label fw-semibold small mb-2">
                          How to add
                        </legend>
                        <div className="d-flex flex-wrap gap-3">
                          <div className="form-check">
                            <input
                              className="form-check-input"
                              type="radio"
                              name="mb-add-month-mode"
                              id="mb-add-month-mode-single"
                              checked={addMonthMode === "single"}
                              onChange={() => setAddMonthMode("single")}
                            />
                            <label
                              className="form-check-label"
                              htmlFor="mb-add-month-mode-single"
                            >
                              Single month
                            </label>
                          </div>
                          <div className="form-check">
                            <input
                              className="form-check-input"
                              type="radio"
                              name="mb-add-month-mode"
                              id="mb-add-month-mode-range"
                              checked={addMonthMode === "range"}
                              onChange={() => setAddMonthMode("range")}
                            />
                            <label
                              className="form-check-label"
                              htmlFor="mb-add-month-mode-range"
                            >
                              Month range
                            </label>
                          </div>
                        </div>
                      </fieldset>

                      {addMonthMode === "single" ? (
                        <form
                          className="d-flex flex-column flex-sm-row gap-2 align-items-stretch align-items-sm-end"
                          onSubmit={handleAddMonth}
                        >
                          <div
                            className="flex-grow-1"
                            style={{ minWidth: "12rem" }}
                          >
                            <label
                              htmlFor="mb-add-month"
                              className="form-label fw-semibold small mb-1"
                            >
                              Month
                            </label>
                            <select
                              id="mb-add-month"
                              className="form-select glass-select"
                              value={addMonthKey}
                              onChange={(e) => setAddMonthKey(e.target.value)}
                              disabled={monthOptionsToAdd.length === 0}
                            >
                              {monthOptionsToAdd.length === 0 ? (
                                <option value="">
                                  All available months are already in the table
                                </option>
                              ) : (
                                monthOptionsToAdd.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                          <button
                            type="submit"
                            className="btn filter-apply-button"
                            disabled={
                              addingMonth || monthOptionsToAdd.length === 0
                            }
                          >
                            {addingMonth ? (
                              <>
                                <span
                                  className="spinner-border spinner-border-sm me-2"
                                  aria-hidden
                                />
                                Adding…
                              </>
                            ) : (
                              <>
                                <i
                                  className="bi bi-calendar-check me-1"
                                  aria-hidden
                                />
                                Add Month to Table
                              </>
                            )}
                          </button>
                        </form>
                      ) : (
                        <form
                          className="d-flex flex-column gap-3"
                          onSubmit={handleAddMonthRange}
                        >
                          <div className="row g-3 align-items-end">
                            <div className="col-12 col-sm-6">
                              <label
                                htmlFor="mb-range-from"
                                className="form-label fw-semibold small mb-1"
                              >
                                From month
                              </label>
                              <select
                                id="mb-range-from"
                                className="form-select glass-select"
                                value={rangeFromKey}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setRangeFromKey(v);
                                  setRangeThroughKey((t) => (t < v ? v : t));
                                }}
                                disabled={allMonthsAscending.length === 0}
                              >
                                {allMonthsAscending.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="col-12 col-sm-6">
                              <label
                                htmlFor="mb-range-through"
                                className="form-label fw-semibold small mb-1"
                              >
                                Through month
                              </label>
                              <select
                                id="mb-range-through"
                                className="form-select glass-select"
                                value={rangeThroughKey}
                                onChange={(e) =>
                                  setRangeThroughKey(e.target.value)
                                }
                                disabled={monthThroughOptions.length === 0}
                              >
                                {monthThroughOptions.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <p className="small text-secondary mb-0">
                            {newMonthsInSelectedRange === 0
                              ? "Every month in this range is already in the table. Change the range or use Single month."
                              : `${newMonthsInSelectedRange} new month row${newMonthsInSelectedRange === 1 ? "" : "s"} will be added (existing months in the range are skipped).`}
                          </p>
                          <div>
                            <button
                              type="submit"
                              className="btn filter-apply-button"
                              disabled={
                                addingMonth || newMonthsInSelectedRange === 0
                              }
                            >
                              {addingMonth ? (
                                <>
                                  <span
                                    className="spinner-border spinner-border-sm me-2"
                                    aria-hidden
                                  />
                                  Adding…
                                </>
                              ) : (
                                <>
                                  <i
                                    className="bi bi-calendar-range me-1"
                                    aria-hidden
                                  />
                                  Add Months in Range
                                </>
                              )}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

            {accounts.length === 0 && monthRows.length === 0 ? null : (
            <>
              {tableView !== "sheet" &&
              accounts.length > 0 &&
              visibleAccounts.length === 0 ? (
                <div
                  className="alert alert-secondary glass-alert mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2"
                  role="status"
                >
                  <span className="small mb-0">
                    All account columns are hidden. Use <strong>Columns</strong>{" "}
                    to show accounts again.
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm filter-apply-button text-nowrap"
                    onClick={() => openColumnsModal()}
                  >
                    Open Columns
                  </button>
                </div>
              ) : null}
              {isDesktopTable ? (
                <div className="monthly-balances-ledger mb-4">
                <div
                  className="monthly-balances-table-viewport"
                  role="region"
                  aria-label="Monthly balance sheet"
                >
                  <table className="table monthly-balances-table mb-0">
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          className="monthly-balances-sticky-col monthly-balances-corner-th"
                        >
                          Month
                        </th>
                        {visibleAccounts.map((a) => (
                          <th
                            key={a.id}
                            scope="col"
                            className="text-end monthly-balances-account-col"
                          >
                            <div className="monthly-balances-account-head">
                              <div className="monthly-balances-account-title-wrap">
                                <span className="monthly-balances-account-name">
                                  {a.name}
                                </span>
                                <span className="monthly-balances-account-currency">
                                  {a.currency}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn btn-link p-0 monthly-balances-account-info-btn"
                                onClick={() => openAccountInfoModal(a)}
                                aria-label={`Account details for ${a.name}`}
                                title="Account details"
                              >
                                <i className="bi bi-info-circle" aria-hidden />
                              </button>
                            </div>
                          </th>
                        ))}
                        {accounts.length > 0 ? (
                          <th
                            scope="col"
                            className="text-end monthly-balances-change-col monthly-balances-corner-th"
                            title="Change in net worth since the previous recorded month."
                          >
                            Change
                          </th>
                        ) : null}
                        {accounts.length > 0 ? (
                          <th
                            scope="col"
                            className="text-end monthly-balances-net-col monthly-balances-corner-th"
                            title="Sum of all account amounts (including hidden columns) converted to US dollars using stored FX rates. Only accounts marked exempt from net worth are excluded."
                          >
                            Net ({displayCurrency})
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>
                      {monthRows.slice(0, visibleMonthCount).map((row) => {
                        const summary = netSummaryForMonth(
                          row.monthKey,
                          accounts,
                          getSigned,
                          ratesForMonth(row.monthKey),
                          displayCurrency,
                        );
                        const netText =
                          summary.kind === "ok"
                            ? formatMoneyAmount(summary.net, summary.currency)
                            : "—";
                        const netClass =
                          summary.kind === "ok" ? "" : "text-secondary";
                        const changeInfo = netChangeByMonth.get(row.monthKey) ?? null;
                        const change = changeInfo?.change ?? null;
                        const changePct = changeInfo?.pct ?? null;
                        const changeText =
                          change === null ? "—" : formatSignedWhole(change);
                        const changeClass =
                          change === null || Math.round(change) === 0
                            ? "text-secondary"
                            : change > 0
                              ? "text-success"
                              : "text-danger";
                        return (
                          <tr key={row.monthKey}>
                            <th
                              scope="row"
                              className="monthly-balances-sticky-col monthly-balances-month-label"
                            >
                              <div className="d-flex align-items-center justify-content-between gap-2">
                                <span className="flex-grow-1 text-nowrap">
                                  {formatMonthLabelShort(row.monthKey)}
                                </span>
                                {!balanceCellsLocked ? (
                                  <button
                                    type="button"
                                    className="btn btn-link btn-sm p-0 text-danger flex-shrink-0"
                                    onClick={() =>
                                      openDeleteMonthModal(row.monthKey)
                                    }
                                    aria-label={`Delete month row ${formatMonthLabel(row.monthKey)}`}
                                    title="Delete month row"
                                  >
                                    <i className="bi bi-trash" aria-hidden />
                                  </button>
                                ) : null}
                              </div>
                            </th>
                            {visibleAccounts.map((a) => (
                              <td
                                key={a.id}
                                className="align-middle text-end monthly-balances-account-col"
                              >
                                {renderAccountBalanceEditor(row.monthKey, a)}
                              </td>
                            ))}
                            {accounts.length > 0 ? (
                              <td
                                className={`text-end monthly-balances-change-col monthly-balances-change-cell ${changeClass}`}
                              >
                                {changeText}
                                {changePct !== null && Math.round(change ?? 0) !== 0 ? (
                                  <span className="monthly-balances-change-pct">
                                    {formatSignedPercent(changePct)}
                                  </span>
                                ) : null}
                              </td>
                            ) : null}
                            {accounts.length > 0 ? (
                              <td
                                className={`text-end monthly-balances-net-col monthly-balances-net-cell ${netClass}`}
                                title={
                                  summary.kind === "mixed"
                                    ? "Net is in USD using stored FX rates. A rate is missing or invalid for at least one account currency in this row."
                                    : summary.kind === "ok"
                                      ? "Net is the sum of entered amounts for all accounts (including hidden columns) converted to USD. Only accounts exempt from net worth are excluded."
                                      : undefined
                                }
                              >
                                {netText}
                              </td>
                            ) : null}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {monthRows.length > visibleMonthCount ? (
                  <button
                    type="button"
                    className="monthly-balances-more-btn"
                    onClick={() => setVisibleMonthCount((n) => n + 24)}
                  >
                    Show Earlier Months
                    <span className="text-secondary">
                      {" "}
                      ({monthRows.length - visibleMonthCount} More)
                    </span>
                  </button>
                ) : null}
                </div>
              ) : (
                <section className="mb-4" aria-label="Balances by month">
                  <div className="monthly-balances-mobile-stack" role="list">
                    {monthRows.map((row) => {
                      const summary = netSummaryForMonth(
                        row.monthKey,
                        accounts,
                        getSigned,
                        ratesForMonth(row.monthKey),
                        displayCurrency,
                      );
                      const netText =
                        summary.kind === "ok"
                          ? formatMoneyAmount(summary.net, summary.currency)
                          : "—";
                      const netClass =
                        summary.kind === "empty"
                          ? "text-secondary"
                          : summary.kind === "mixed"
                            ? "text-secondary"
                            : summary.net >= 0
                              ? "text-success"
                              : "text-danger";
                      return (
                        <article
                          key={row.monthKey}
                          className="monthly-balances-month-card"
                          role="listitem"
                        >
                          <div className="d-flex align-items-stretch gap-1 monthly-balances-month-card__header-row">
                            <button
                              type="button"
                              className="monthly-balances-month-card__header monthly-balances-month-card__toggle flex-grow-1 min-w-0"
                              onClick={() =>
                                setExpandedMobileMonthKey((prev) =>
                                  prev === row.monthKey ? null : row.monthKey,
                                )
                              }
                              aria-expanded={
                                expandedMobileMonthKey === row.monthKey
                              }
                              aria-controls={`mb-mobile-month-body-${row.monthKey}`}
                            >
                              <h3 className="monthly-balances-month-card__title">
                                {formatMonthLabel(row.monthKey)}
                              </h3>
                              {accounts.length > 0 ? (
                                <div
                                  className={`monthly-balances-month-card__net ${netClass}`}
                                  title={
                                    summary.kind === "mixed"
                                      ? "Net is in USD using stored FX rates. A rate is missing or invalid for at least one account currency in this row."
                                      : summary.kind === "ok"
                                        ? "Net is the sum of entered amounts for all accounts (including hidden columns) converted to USD. Only accounts exempt from net worth are excluded."
                                        : undefined
                                  }
                                >
                                  <span className="monthly-balances-month-card__net-label">
                                    Net ({displayCurrency})
                                  </span>
                                  <span className="monthly-balances-month-card__net-value">
                                    {netText}
                                  </span>
                                </div>
                              ) : null}
                              <i
                                className={`bi ${expandedMobileMonthKey === row.monthKey ? "bi-chevron-up" : "bi-chevron-down"} monthly-balances-month-card__chevron`}
                                aria-hidden
                              />
                            </button>
                            {!balanceCellsLocked ? (
                              <button
                                type="button"
                                className="btn btn-outline-danger btn-sm align-self-stretch monthly-balances-month-delete-btn flex-shrink-0 px-2"
                                onClick={() =>
                                  openDeleteMonthModal(row.monthKey)
                                }
                                aria-label={`Delete month ${formatMonthLabel(row.monthKey)}`}
                                title="Delete month row"
                              >
                                <i className="bi bi-trash" aria-hidden />
                              </button>
                            ) : null}
                          </div>
                          {expandedMobileMonthKey === row.monthKey ? (
                            accounts.length > 0 ? (
                              <div
                                id={`mb-mobile-month-body-${row.monthKey}`}
                                className="monthly-balances-month-card__body"
                              >
                                {visibleAccounts.map((a) => (
                                  <div
                                    key={a.id}
                                    className="monthly-balances-mobile-account-row"
                                  >
                                    <div className="monthly-balances-mobile-account-row__info">
                                      <div className="monthly-balances-mobile-account-row__name-line">
                                        <span className="monthly-balances-mobile-account-name">
                                          {a.name}
                                        </span>
                                        <button
                                          type="button"
                                          className="btn btn-link p-0 monthly-balances-account-info-btn"
                                          onClick={() =>
                                            openAccountInfoModal(a)
                                          }
                                          aria-label={`Account details for ${a.name}`}
                                          title="Account details"
                                        >
                                          <i
                                            className="bi bi-info-circle"
                                            aria-hidden
                                          />
                                        </button>
                                      </div>
                                      <span className="monthly-balances-mobile-currency-pill">
                                        {a.currency}
                                      </span>
                                    </div>
                                    <div className="monthly-balances-mobile-account-row__value">
                                      {renderAccountBalanceEditor(
                                        row.monthKey,
                                        a,
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p
                                id={`mb-mobile-month-body-${row.monthKey}`}
                                className="small text-secondary mb-0 monthly-balances-month-card__empty"
                              >
                                Add an account to enter balances for this month.
                              </p>
                            )
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
              {accounts.length > 0 ? (
                <p className="small text-secondary monthly-balances-footnote mb-0">
                  <i className="bi bi-info-circle me-1" aria-hidden />
                  <strong>Net</strong> is in <strong>USD</strong>, converting
                  each cell from its account currency using stored rates. Rates
                  refresh when you sign in and when this sheet loads or updates
                  if a currency’s rate is missing or older than 24 hours. Debts
                  count as negative in the sum. Accounts marked exempt from net
                  worth in Account details are omitted from Net, as are balances
                  in columns you hide via <strong>Columns</strong>. If a rate is
                  unavailable for a currency in a row, Net shows an em dash.
                </p>
              ) : (
                <p className="small text-secondary monthly-balances-footnote mb-0">
                  <i className="bi bi-info-circle me-1" aria-hidden />
                  Net and balance cells appear after you add your first account.
                </p>
              )}
              {monthRows.length > 0 ? (
                <p className="small text-secondary monthly-balances-footnote mb-0 mt-2">
                  <i className="bi bi-info-circle me-1" aria-hidden />
                  To <strong>delete a month row</strong>, choose{" "}
                  <strong>Edit</strong> (not <strong>Locked</strong>), then use
                  the trash icon on that row. You must confirm by typing the
                  month label exactly as shown (for example “May 2026”).
                </p>
              ) : null}
            </>
            )}
        </>
      )}

      {mounted && typeof document !== "undefined"
        ? createPortal(
            <>
              <div
                ref={archiveModalElRef}
                className="modal fade"
                id={MB_ARCHIVE_ACCOUNT_MODAL_ID}
                tabIndex={-1}
                aria-labelledby={`${MB_ARCHIVE_ACCOUNT_MODAL_ID}-label`}
                aria-hidden="true"
              >
                <div className="modal-dialog modal-dialog-centered">
                  <div className="modal-content score-breakdown-modal">
                    <div className="modal-header">
                      <h5
                        className="modal-title"
                        id={`${MB_ARCHIVE_ACCOUNT_MODAL_ID}-label`}
                      >
                        Archive account?
                      </h5>
                      <button
                        type="button"
                        className="btn-close"
                        data-bs-dismiss="modal"
                        aria-label="Close"
                      />
                    </div>
                    <div className="modal-body">
                      {archiveTarget ? (
                        <>
                          <p className="mb-3">
                            <strong>{archiveTarget.name}</strong> will be hidden
                            from this table. Balances stay in your data and
                            reappear if you restore this account later.
                          </p>
                          <p className="small text-secondary mb-2">
                            To confirm, type{" "}
                            <strong>{ARCHIVE_CONFIRM_PHRASE}</strong> (case
                            sensitive) in the box below.
                          </p>
                          <label
                            htmlFor="mb-archive-confirm-input"
                            className="form-label fw-semibold"
                          >
                            Confirmation
                          </label>
                          <input
                            id="mb-archive-confirm-input"
                            className="form-control search-input-glass"
                            autoComplete="off"
                            value={archiveConfirmInput}
                            onChange={(e) =>
                              setArchiveConfirmInput(e.target.value)
                            }
                            placeholder={ARCHIVE_CONFIRM_PHRASE}
                            disabled={archiving}
                          />
                        </>
                      ) : null}
                    </div>
                    <div className="modal-footer">
                      <button
                        type="button"
                        className="btn glass-btn glass-btn-secondary"
                        data-bs-dismiss="modal"
                        disabled={archiving}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn glass-btn glass-btn-primary"
                        disabled={
                          archiving ||
                          archiveConfirmInput !== ARCHIVE_CONFIRM_PHRASE ||
                          !archiveTarget
                        }
                        onClick={() => void handleConfirmArchive()}
                      >
                        {archiving ? (
                          <>
                            <span
                              className="spinner-border spinner-border-sm me-2"
                              aria-hidden
                            />
                            Archiving…
                          </>
                        ) : (
                          "Archive Account"
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div
                ref={accountInfoModalElRef}
                className="modal fade"
                id={MB_ACCOUNT_INFO_MODAL_ID}
                tabIndex={-1}
                aria-labelledby={`${MB_ACCOUNT_INFO_MODAL_ID}-label`}
                aria-hidden="true"
              >
                <div className="modal-dialog modal-dialog-centered">
                  <div className="modal-content score-breakdown-modal">
                    <div className="modal-header">
                      <h5
                        className="modal-title"
                        id={`${MB_ACCOUNT_INFO_MODAL_ID}-label`}
                      >
                        Account details
                      </h5>
                      <button
                        type="button"
                        className="btn-close"
                        data-bs-dismiss="modal"
                        aria-label="Close"
                      />
                    </div>
                    <div className="modal-body">
                      {accountDetailsTarget && accountDetailsForm ? (
                        <>
                          {accountDetailsArchivedConflict ? (
                            <div
                              className="alert alert-warning glass-alert mb-3 d-flex flex-column flex-sm-row align-items-sm-center gap-2"
                              role="status"
                            >
                              <span className="flex-grow-1 small mb-0">
                                {accountDetailsArchivedConflict.message}
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm filter-apply-button text-nowrap"
                                disabled={restoringArchived || balanceCellsLocked}
                                onClick={() =>
                                  void handleRestoreArchivedAccount(
                                    accountDetailsArchivedConflict.id,
                                  )
                                }
                              >
                                {restoringArchived ? (
                                  <>
                                    <span
                                      className="spinner-border spinner-border-sm me-2"
                                      aria-hidden
                                    />
                                    Restoring…
                                  </>
                                ) : (
                                  "Restore Archived Account"
                                )}
                              </button>
                            </div>
                          ) : null}
                          <div className="row g-3">
                            <div className="col-12">
                              <label
                                htmlFor="mb-info-account-name"
                                className="form-label fw-semibold small mb-1"
                              >
                                Account name
                              </label>
                              <input
                                id="mb-info-account-name"
                                className="form-control search-input-glass form-control-sm"
                                value={accountDetailsForm.name}
                                onChange={(e) => {
                                  setAccountDetailsArchivedConflict(null);
                                  setAccountDetailsForm((prev) =>
                                    prev
                                      ? { ...prev, name: e.target.value }
                                      : prev,
                                  );
                                }}
                                maxLength={120}
                                autoComplete="off"
                                disabled={savingAccountDetails || balanceCellsLocked}
                              />
                            </div>
                            <div className="col-12 col-sm-6">
                              <label
                                htmlFor="mb-info-kind"
                                className="form-label fw-semibold small mb-1"
                              >
                                Asset or debt
                              </label>
                              <select
                                id="mb-info-kind"
                                className="form-select glass-select form-select-sm"
                                value={accountDetailsForm.kind}
                                onChange={(e) => {
                                  const kind = e.target
                                    .value as BalanceAccountKind;
                                  setAccountDetailsArchivedConflict(null);
                                  setAccountDetailsForm((prev) => {
                                    if (!prev) return prev;
                                    const accountType =
                                      kind === "Asset"
                                        ? (
                                            ASSET_ACCOUNT_TYPES as readonly string[]
                                          ).includes(prev.accountType)
                                          ? prev.accountType
                                          : ASSET_ACCOUNT_TYPES[0]
                                        : (
                                              DEBT_ACCOUNT_TYPES as readonly string[]
                                            ).includes(prev.accountType)
                                          ? prev.accountType
                                          : DEBT_ACCOUNT_TYPES[0];
                                    const vestingDate = isUnvestedRsuAsset(
                                      kind,
                                      accountType,
                                    )
                                      ? prev.vestingDate?.trim() ||
                                        defaultUnvestedRsuVestingDateIso()
                                      : undefined;
                                    const annualGrowthPercent =
                                      isRealEstateAsset(kind, accountType)
                                        ? prev.annualGrowthPercent?.trim() ||
                                          "4"
                                        : undefined;
                                    return {
                                      ...prev,
                                      kind,
                                      accountType,
                                      vestingDate,
                                      annualGrowthPercent,
                                    };
                                  });
                                }}
                                disabled={savingAccountDetails || balanceCellsLocked}
                              >
                                <option value="Asset">Asset</option>
                                <option value="Debt">Debt</option>
                              </select>
                            </div>
                            <div className="col-12 col-sm-6">
                              <label
                                htmlFor="mb-info-account-type"
                                className="form-label fw-semibold small mb-1"
                              >
                                Account type
                              </label>
                              <select
                                id="mb-info-account-type"
                                className="form-select glass-select form-select-sm"
                                value={accountDetailsForm.accountType}
                                onChange={(e) => {
                                  const accountType = e.target.value;
                                  setAccountDetailsArchivedConflict(null);
                                  setAccountDetailsForm((prev) => {
                                    if (!prev) return prev;
                                    const vestingDate = isUnvestedRsuAsset(
                                      prev.kind,
                                      accountType,
                                    )
                                      ? prev.vestingDate?.trim() ||
                                        defaultUnvestedRsuVestingDateIso()
                                      : undefined;
                                    const annualGrowthPercent =
                                      isRealEstateAsset(prev.kind, accountType)
                                        ? prev.annualGrowthPercent?.trim() ||
                                          "4"
                                        : undefined;
                                    return {
                                      ...prev,
                                      accountType,
                                      vestingDate,
                                      annualGrowthPercent,
                                    };
                                  });
                                }}
                                disabled={savingAccountDetails || balanceCellsLocked}
                              >
                                {accountDetailsTypeOptions.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {accountDetailsForm.kind === "Asset" &&
                            accountDetailsForm.accountType ===
                              "Unvested RSU" ? (
                              <div className="col-12">
                                <label
                                  htmlFor="mb-info-rsu-vesting"
                                  className="form-label fw-semibold small mb-1"
                                >
                                  Vesting date
                                </label>
                                <input
                                  id="mb-info-rsu-vesting"
                                  type="date"
                                  className="form-control search-input-glass form-control-sm"
                                  value={accountDetailsForm.vestingDate ?? ""}
                                  onChange={(e) => {
                                    setAccountDetailsArchivedConflict(null);
                                    setAccountDetailsForm((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            vestingDate: e.target.value,
                                          }
                                        : prev,
                                    );
                                  }}
                                  disabled={savingAccountDetails || balanceCellsLocked}
                                />
                              </div>
                            ) : null}
                            {accountDetailsForm.kind === "Asset" &&
                            accountDetailsForm.accountType === "Real Estate" ? (
                              <div className="col-12">
                                <label
                                  htmlFor="mb-info-real-estate-growth"
                                  className="form-label fw-semibold small mb-1"
                                >
                                  Annual Growth (%)
                                </label>
                                <input
                                  id="mb-info-real-estate-growth"
                                  type="number"
                                  inputMode="decimal"
                                  min={-99}
                                  max={100}
                                  step="0.01"
                                  className="form-control search-input-glass form-control-sm"
                                  value={
                                    accountDetailsForm.annualGrowthPercent ?? ""
                                  }
                                  onChange={(e) => {
                                    setAccountDetailsArchivedConflict(null);
                                    setAccountDetailsForm((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            annualGrowthPercent: e.target.value,
                                          }
                                        : prev,
                                    );
                                  }}
                                  disabled={savingAccountDetails || balanceCellsLocked}
                                />
                              </div>
                            ) : null}
                            <div className="col-12">
                              <CurrencySearchCombobox
                                id="mb-info-currency-combobox"
                                value={accountDetailsForm.currency}
                                onChange={(c) => {
                                  setAccountDetailsArchivedConflict(null);
                                  setAccountDetailsForm((prev) =>
                                    prev ? { ...prev, currency: c } : prev,
                                  );
                                }}
                                disabled={savingAccountDetails || balanceCellsLocked}
                              />
                            </div>
                          </div>
                          <div className="row g-2 mt-2">
                            <div className="col-12">
                              <div className="form-check d-flex align-items-start gap-2 mb-0">
                                <input
                                  className="form-check-input mt-1"
                                  type="checkbox"
                                  id="mb-info-exempt-net-worth"
                                  checked={
                                    accountDetailsForm.exemptFromNetWorth
                                  }
                                  onChange={(e) => {
                                    setAccountDetailsArchivedConflict(null);
                                    setAccountDetailsForm((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            exemptFromNetWorth:
                                              e.target.checked,
                                          }
                                        : prev,
                                    );
                                  }}
                                  disabled={savingAccountDetails || balanceCellsLocked}
                                />
                                <label
                                  className="form-check-label small fw-semibold mb-0"
                                  htmlFor="mb-info-exempt-net-worth"
                                >
                                  Exempt from Net Worth
                                </label>
                              </div>
                              <p className="small text-secondary mb-0 mt-1 ms-4">
                                When checked, this account’s balances are
                                omitted from each month’s{" "}
                                <strong>Net ({displayCurrency})</strong> total (balances still
                                appear in the grid).
                              </p>
                            </div>
                            <div className="col-12">
                              <div className="form-check d-flex align-items-start gap-2 mb-0">
                                <input
                                  className="form-check-input mt-1"
                                  type="checkbox"
                                  id="mb-info-hide-column"
                                  checked={hiddenColumnIdSet.has(
                                    accountDetailsTarget.id,
                                  )}
                                  onChange={(e) =>
                                    setAccountColumnVisible(
                                      accountDetailsTarget.id,
                                      !e.target.checked,
                                    )
                                  }
                                  disabled={savingAccountDetails || balanceCellsLocked}
                                />
                                <label
                                  className="form-check-label small fw-semibold mb-0"
                                  htmlFor="mb-info-hide-column"
                                >
                                  Hide this account column
                                </label>
                              </div>
                              <p className="small text-secondary mb-0 mt-1 ms-4">
                                Hides this account from the desktop and mobile
                                table until you show it again in{" "}
                                <strong>Columns</strong>.
                              </p>
                            </div>
                          </div>
                          {accountDetailsForm.kind === "Debt" ? (
                            <p className="small text-secondary mt-3 mb-0">
                              Debt balances are stored as negative amounts for
                              net totals; enter positive numbers in cells for
                              the amount owed.
                            </p>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                    <div className="modal-footer d-flex flex-wrap align-items-center justify-content-between gap-2">
                      <button
                        type="button"
                        className="btn btn-sm filter-clear-button"
                        disabled={
                          !accountDetailsTarget ||
                          savingAccountDetails ||
                          balanceCellsLocked
                        }
                        aria-label="Archive account"
                        onClick={() => {
                          handleArchiveFromAccountDetails();
                        }}
                      >
                        <i className="bi bi-trash me-1" aria-hidden />
                        Archive
                      </button>
                      <div className="d-flex flex-wrap align-items-center gap-2">
                        {accountDetailsDirty ? (
                          <button
                            type="button"
                            className="btn glass-btn glass-btn-primary"
                            disabled={
                              savingAccountDetails ||
                              balanceCellsLocked ||
                              !accountDetailsForm?.name.trim() ||
                              (accountDetailsForm != null &&
                                isUnvestedRsuAsset(
                                  accountDetailsForm.kind,
                                  accountDetailsForm.accountType,
                                ) &&
                                !(accountDetailsForm.vestingDate ?? "").trim()) ||
                              (accountDetailsForm != null &&
                                isRealEstateAsset(
                                  accountDetailsForm.kind,
                                  accountDetailsForm.accountType,
                                ) &&
                                !(
                                  accountDetailsForm.annualGrowthPercent ?? ""
                                ).trim())
                            }
                            onClick={() => void handleSaveAccountDetails()}
                          >
                            {savingAccountDetails ? (
                              <>
                                <span
                                  className="spinner-border spinner-border-sm me-2"
                                  aria-hidden
                                />
                                Saving…
                              </>
                            ) : (
                              "Save"
                            )}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn glass-btn glass-btn-secondary"
                          data-bs-dismiss="modal"
                          disabled={savingAccountDetails}
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div
                ref={deleteMonthModalElRef}
                className="modal fade"
                id={MB_DELETE_MONTH_MODAL_ID}
                tabIndex={-1}
                aria-labelledby={`${MB_DELETE_MONTH_MODAL_ID}-label`}
                aria-hidden="true"
              >
                <div className="modal-dialog modal-dialog-centered">
                  <div className="modal-content score-breakdown-modal">
                    <div className="modal-header">
                      <h5
                        className="modal-title"
                        id={`${MB_DELETE_MONTH_MODAL_ID}-label`}
                      >
                        Delete month row?
                      </h5>
                      <button
                        type="button"
                        className="btn-close"
                        data-bs-dismiss="modal"
                        aria-label="Close"
                        disabled={deletingMonth}
                      />
                    </div>
                    <div className="modal-body">
                      {deleteMonthTargetKey ? (
                        <>
                          <p className="mb-3">
                            This removes the{" "}
                            <strong>
                              {formatMonthLabel(deleteMonthTargetKey)}
                            </strong>{" "}
                            row and all balance values stored for that month.
                            This cannot be undone.
                          </p>
                          <p className="small text-secondary mb-2">
                            To confirm, type the month label exactly as shown in
                            the table (e.g.{" "}
                            <strong>{deleteMonthConfirmPhrase}</strong>).
                          </p>
                          <label
                            htmlFor="mb-delete-month-confirm-input"
                            className="form-label fw-semibold"
                          >
                            Month year
                          </label>
                          <input
                            id="mb-delete-month-confirm-input"
                            className="form-control search-input-glass"
                            autoComplete="off"
                            value={deleteMonthConfirmInput}
                            onChange={(e) =>
                              setDeleteMonthConfirmInput(e.target.value)
                            }
                            placeholder={deleteMonthConfirmPhrase}
                            disabled={deletingMonth}
                          />
                        </>
                      ) : null}
                    </div>
                    <div className="modal-footer">
                      <button
                        type="button"
                        className="btn glass-btn glass-btn-secondary"
                        data-bs-dismiss="modal"
                        disabled={deletingMonth}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={
                          !deleteMonthConfirmValid ||
                          deletingMonth ||
                          !deleteMonthTargetKey
                        }
                        onClick={() => void handleConfirmDeleteMonth()}
                      >
                        {deletingMonth ? (
                          <>
                            <span
                              className="spinner-border spinner-border-sm me-2"
                              aria-hidden
                            />
                            Deleting…
                          </>
                        ) : (
                          "Delete Month"
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div
                ref={columnVisibilityModalElRef}
                className="modal fade"
                id={MB_COLUMN_VISIBILITY_MODAL_ID}
                tabIndex={-1}
                aria-labelledby={`${MB_COLUMN_VISIBILITY_MODAL_ID}-label`}
                aria-hidden="true"
              >
                <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                  <div className="modal-content score-breakdown-modal">
                    <div className="modal-header">
                      <h5
                        className="modal-title"
                        id={`${MB_COLUMN_VISIBILITY_MODAL_ID}-label`}
                      >
                        Column visibility
                      </h5>
                      <button
                        type="button"
                        className="btn-close"
                        data-bs-dismiss="modal"
                        aria-label="Close"
                      />
                    </div>
                    <div className="modal-body">
                      <p className="small text-secondary mb-3">
                        Choose which accounts appear as columns in the sheet.
                        This preference is saved to your account.
                      </p>
                      <ul className="list-group list-group-flush">
                        {accounts.map((a) => (
                          <li
                            key={a.id}
                            className="list-group-item d-flex align-items-center justify-content-between gap-2 border-secondary border-opacity-25 bg-transparent px-0"
                          >
                            <span className="small text-break pe-2">
                              {a.name}{" "}
                              <span className="text-secondary">
                                ({a.currency})
                              </span>
                            </span>
                            <div className="form-check form-switch flex-shrink-0 mb-0">
                              <input
                                className="form-check-input"
                                type="checkbox"
                                role="switch"
                                id={`mb-col-vis-${a.id}`}
                                checked={!hiddenColumnIdSet.has(a.id)}
                                onChange={(e) =>
                                  setAccountColumnVisible(
                                    a.id,
                                    e.target.checked,
                                  )
                                }
                              />
                              <label
                                className="visually-hidden"
                                htmlFor={`mb-col-vis-${a.id}`}
                              >
                                Show column for {a.name}
                              </label>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="modal-footer">
                      <button
                        type="button"
                        className="btn btn-sm glass-btn glass-btn-secondary"
                        onClick={showAllAccountColumns}
                        disabled={hiddenColumnIds.length === 0}
                      >
                        Show All Columns
                      </button>
                      <button
                        type="button"
                        className="btn glass-btn glass-btn-primary"
                        data-bs-dismiss="modal"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </>
  );
}
