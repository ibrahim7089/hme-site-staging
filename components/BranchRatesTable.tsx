"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import FlagIcon from "./FlagIcon";
import RateUnavailableNotice from "./RateUnavailableNotice";
import type { Branch } from "@/lib/branches";
import type { Rate } from "@/lib/rates";

type BranchRate = {
  itemId: string;
  code: string;
  name: string;
  countryCode: string;
  quoteUnit: number;
  decimals: number;
  tierLabel: string;
  denominations: string;
  buy: string;
  sell: string;
  updatedAt: string;
};

type PublicRatesResponse = {
  branches: Array<Pick<Branch, "id" | "name" | "state" | "phone" | "whatsapp">>;
  branchId: string;
  branchName: string;
  branchPhone?: string;
  branchWhatsapp?: string;
  rates?: BranchRate[];
  updatedAt?: string | null;
  stale?: boolean;
  settings?: Record<string, string>;
  error?: string;
};

type Props = {
  branches: Branch[];
  perBranchBranches: Branch[];
  fallbackRates: Rate[];
  buyLabel: string;
  sellLabel: string;
  helperText: string;
  branchHelperText: string;
  disclaimer: string;
  lastUpdated?: string | null;
  initialBranchId?: string;
  defaultBranchId?: string;
  maxItems?: number;
};

const STORAGE_KEY = "hme-selected-rates-branch";

export default function BranchRatesTable({
  branches,
  perBranchBranches,
  fallbackRates,
  buyLabel,
  sellLabel,
  helperText,
  branchHelperText,
  disclaimer,
  lastUpdated,
  initialBranchId = "",
  defaultBranchId = "",
  maxItems,
}: Props) {
  const eligible = perBranchBranches.length ? perBranchBranches : branches;
  const [branchId, setBranchId] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchPhone, setBranchPhone] = useState("");
  const [branchWhatsapp, setBranchWhatsapp] = useState("");
  const [branchRates, setBranchRates] = useState<BranchRate[] | null>(null);
  const [branchUpdatedAt, setBranchUpdatedAt] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const effectiveBranches = useMemo(
    () => eligible.filter((branch) => perBranchBranches.length === 0 || perBranchBranches.some((entry) => entry.id === branch.id)),
    [eligible, perBranchBranches],
  );

  const loadBranch = useCallback(async (nextBranchId: string, updateUrl = true) => {
    if (!nextBranchId) {
      setBranchId("");
      setBranchName("");
      setBranchRates(null);
      setBranchUpdatedAt(null);
      setStale(false);
      setError("");
      if (updateUrl) window.history.replaceState({}, "", "/rates");
      return;
    }

    setLoading(true);
    setError("");
    setBranchRates(null);
    setBranchId(nextBranchId);
    try {
      const response = await fetch(`/api/rates?branch=${encodeURIComponent(nextBranchId)}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const data = await response.json() as PublicRatesResponse;
      if (!response.ok) throw new Error(data.error || "Unable to load branch rates");
      setBranchName(data.branchName || "");
      setBranchPhone(data.branchPhone || "");
      setBranchWhatsapp(data.branchWhatsapp || "");
      setBranchRates(Array.isArray(data.rates) ? data.rates : []);
      setBranchUpdatedAt(data.updatedAt || null);
      setStale(data.stale === true);
      window.localStorage.setItem(STORAGE_KEY, nextBranchId);
      if (updateUrl) {
        const url = new URL(window.location.href);
        url.searchParams.set("branch", nextBranchId);
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load branch rates");
      setBranchRates([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!perBranchBranches.length) return;
    const shared = initialBranchId || new URLSearchParams(window.location.search).get("branch") || "";
    const stored = window.localStorage.getItem(STORAGE_KEY) || "";
    const first = effectiveBranches[0]?.id || "";
    const candidate = shared || stored || (effectiveBranches.some((branch) => branch.id === defaultBranchId) ? defaultBranchId : first);
    const timeout = window.setTimeout(() => {
      if (candidate && effectiveBranches.some((branch) => branch.id === candidate)) {
        void loadBranch(candidate, Boolean(initialBranchId || new URLSearchParams(window.location.search).get("branch")));
      } else if (shared) {
        setError("This branch is unknown or has no published rates.");
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [defaultBranchId, effectiveBranches, initialBranchId, loadBranch, perBranchBranches.length]);

  useEffect(() => {
    if (!branchId) return;
    const interval = window.setInterval(() => {
      void loadBranch(branchId, false);
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [branchId, loadBranch]);

  function whatsappUrl(rate: BranchRate) {
    const tier = rate.tierLabel ? ` ${rate.tierLabel}` : "";
    const denominations = rate.denominations ? ` (${rate.denominations})` : "";
    const message = `Hi HME, I would like to reserve ${rate.quoteUnit} ${rate.code}${tier}${denominations} at ${branchName}. Please confirm availability and the final rate.`;
    const base = branchWhatsapp || "";
    if (!base) return `https://wa.me/?text=${encodeURIComponent(message)}`;
    const separator = base.includes("?") ? "&" : "?";
    return `${base}${separator}text=${encodeURIComponent(message)}`;
  }

  const visibleRates = maxItems ? branchRates?.slice(0, maxItems) : branchRates;
  const hasBranchRates = Boolean(visibleRates?.length);
  const fallback = perBranchBranches.length === 0;

  if (fallback) {
    return (
      <div>
        {fallbackRates.length > 0 ? (
          <div className="overflow-hidden rounded-card border border-line shadow-soft">
            <div className="grid grid-cols-[1.5fr_1fr_1fr] bg-navy px-4 py-3.5 font-display text-xs font-bold uppercase tracking-widest text-[#B9C8E0] sm:px-6">
              <span>Currency</span><span className="text-right">{buyLabel}</span><span className="text-right">{sellLabel}</span>
            </div>
            {fallbackRates.map((rate, index) => (
              <div key={rate.code} className={`grid grid-cols-[1.5fr_1fr_1fr] items-center px-4 py-4 sm:px-6 ${index % 2 ? "bg-cloud" : "bg-white"}`}>
                <span className="flex items-center gap-2 sm:gap-3">
                  <FlagIcon country={rate.country} className="hidden h-6 w-8 sm:block" />
                  <span><b className="block font-display text-sm text-navy">{rate.code}</b><small className="text-xs text-slate2">{rate.name}</small></span>
                </span>
                <span className="text-right font-mono text-sm font-semibold text-brand-blue">{rate.buy}</span>
                <span className="text-right font-mono text-sm font-semibold text-brand-red">{rate.sell}</span>
              </div>
            ))}
          </div>
        ) : <RateUnavailableNotice />}
        {helperText && <p className="mt-4 text-xs text-slate2">{helperText}</p>}
        <p className="mt-2 text-xs text-slate2">{lastUpdated ? `Last updated: ${lastUpdated}. ` : ""}{disclaimer}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <label className="grid max-w-xl gap-1.5 text-sm font-semibold text-navy" htmlFor="rates-branch-select">
          Select Branch
          <select
            id="rates-branch-select"
            value={branchId}
            onChange={(event) => void loadBranch(event.target.value)}
            className="rounded-lg border border-line bg-white px-3 py-3 text-base text-navy"
          >
            <option value="">Choose a branch</option>
            {effectiveBranches.map((branch) => (
              <option key={branch.id} value={branch.id}>{branch.name} · {branch.state}</option>
            ))}
          </select>
        </label>
        {branchHelperText && <p className="mt-2 text-xs text-slate2">{branchHelperText}</p>}
      </div>

      {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{error}</p>}

      {loading ? (
        <div className="overflow-hidden rounded-card border border-line bg-cloud p-4" role="status" aria-label="Loading branch rates">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="mb-3 grid grid-cols-[1.5fr_1fr_1fr] gap-3 rounded-card bg-white px-4 py-5 last:mb-0">
              <span className="h-5 animate-pulse rounded bg-line" />
              <span className="h-5 animate-pulse rounded bg-line" />
              <span className="h-5 animate-pulse rounded bg-line" />
            </div>
          ))}
        </div>
      ) : stale ? (
        <div className="rounded-card border border-amber-200 bg-amber-50 p-6 text-navy" role="status">
          <strong className="block text-lg">Please contact this branch for today&apos;s rate</strong>
          <p className="mt-2 text-sm text-slate2">{branchName}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {branchPhone && <a className="btn-primary" href={`tel:${branchPhone}`}>Call {branchPhone}</a>}
            {branchWhatsapp && <a className="btn-red" href={branchWhatsapp} target="_blank" rel="noreferrer">WhatsApp branch</a>}
          </div>
        </div>
      ) : hasBranchRates ? (
        <div>
          <div className="mb-3 grid grid-cols-[minmax(0,1.7fr)_1fr_1fr] gap-3 px-4 text-xs font-bold uppercase tracking-wider text-slate2 sm:px-6">
            <span>Currency</span><span className="text-right">{buyLabel}</span><span className="text-right">{sellLabel}</span>
          </div>
          <div className="space-y-3">
            {visibleRates?.map((rate) => (
              <article key={rate.itemId} className="rounded-card border border-line bg-white p-4 shadow-soft sm:px-6">
                <div className="grid grid-cols-[minmax(0,1.7fr)_1fr_1fr] items-center gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <FlagIcon country={rate.countryCode} className="hidden h-7 w-10 flex-none sm:block" />
                    <div className="min-w-0">
                      <b className="block font-display text-sm text-navy">
                        {rate.quoteUnit} {rate.code}{rate.tierLabel ? ` ${rate.tierLabel}` : ""}
                      </b>
                      <small className="block text-xs text-slate2">
                        {rate.code}{rate.tierLabel ? ` ${rate.tierLabel}` : ""}{rate.denominations ? ` (${rate.denominations})` : ""} / {rate.name}
                      </small>
                    </div>
                  </div>
                  <strong className="text-right font-mono text-sm font-bold text-brand-blue sm:text-base">{Number(rate.buy).toFixed(rate.decimals)}</strong>
                  <strong className="text-right font-mono text-sm font-bold text-brand-red sm:text-base">{Number(rate.sell).toFixed(rate.decimals)}</strong>
                </div>
                <div className="mt-3 flex justify-end border-t border-line pt-3">
                  <a className="btn-red px-4 py-2 text-xs" href={whatsappUrl(rate)} target="_blank" rel="noreferrer">Reserve this currency</a>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : branchId ? (
        <div className="rounded-card border border-line bg-white p-6 text-sm text-slate2" role="status">
          This branch has no published rates yet.
        </div>
      ) : (
        <div className="rounded-card border border-line bg-white p-6 text-sm text-slate2" role="status">
          Select a branch to view its live exchange rates.
        </div>
      )}

      {helperText && <p className="mt-4 text-xs text-slate2">{helperText}</p>}
      {branchUpdatedAt && !stale && <p className="mt-2 text-xs text-slate2">Last updated: {new Date(branchUpdatedAt.replace(" ", "T")).toLocaleString()}</p>}
      {disclaimer && <p className="mt-2 text-xs text-slate2">{disclaimer}</p>}
    </div>
  );
}
