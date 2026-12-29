"use client";

import { useState } from "react";
import FlagIcon from "./FlagIcon";
import RateUnavailableNotice from "./RateUnavailableNotice";
import type { Rate } from "@/lib/rates";

type Branch = { id: string; name: string; state: string; kind: string };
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

type Props = {
  branches: Branch[];
  fallbackRates: Rate[];
  buyLabel: string;
  sellLabel: string;
  helperText: string;
  branchHelperText: string;
  disclaimer: string;
  lastUpdated?: string | null;
};

export default function BranchRatesTable({
  branches,
  fallbackRates,
  buyLabel,
  sellLabel,
  helperText,
  branchHelperText,
  disclaimer,
  lastUpdated,
}: Props) {
  const [branchId, setBranchId] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchRates, setBranchRates] = useState<BranchRate[] | null>(null);
  const [branchUpdatedAt, setBranchUpdatedAt] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function selectBranch(nextBranchId: string) {
    setBranchId(nextBranchId);
    setError("");
    setBranchRates(null);
    setBranchName("");
    setBranchUpdatedAt(null);
    setStale(false);
    if (!nextBranchId) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/public/rates?branch_id=${encodeURIComponent(nextBranchId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load branch rates");
      setBranchName(data.branchName || "");
      if (Array.isArray(data.rates) && data.rates.length > 0) setBranchRates(data.rates);
      setBranchUpdatedAt(data.updatedAt || null);
      setStale(data.stale === true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load branch rates");
    } finally {
      setLoading(false);
    }
  }

  const hasBranchRates = Boolean(branchRates?.length);
  const updatedAt = hasBranchRates ? branchUpdatedAt : lastUpdated;

  return (
    <div>
      {branches.length > 0 && (
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-sm font-semibold text-navy">
            Rates by branch
            <select
              value={branchId}
              onChange={(event) => void selectBranch(event.target.value)}
              className="min-w-[240px] rounded-lg border border-line bg-white px-3 py-2.5"
            >
              <option value="">All branches · standard published rates</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name} · {branch.state}</option>
              ))}
            </select>
          </label>
          <p className="pb-2 text-xs text-slate2">{branchHelperText}</p>
        </div>
      )}

      {loading && <p className="mb-4 text-sm text-slate2" role="status">Loading branch rates…</p>}
      {error && <p className="mb-4 text-sm text-red-700" role="alert">{error}</p>}
      {stale && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">These branch rates may be out of date. Confirm the current rate with the branch.</p>}

      {hasBranchRates ? (
        <div className="overflow-hidden rounded-card border border-line shadow-soft">
          <div className="grid grid-cols-[1.5fr_1fr_1fr] bg-navy px-4 py-3.5 font-display text-xs font-bold uppercase tracking-widest text-[#B9C8E0] sm:px-6">
            <span>Currency</span><span className="text-right">{buyLabel} (MYR)</span><span className="text-right">{sellLabel} (MYR)</span>
          </div>
          {branchRates?.map((rate, index) => (
            <div key={rate.itemId} className={`grid grid-cols-[1.5fr_1fr_1fr] items-center px-4 py-4 sm:px-6 ${index % 2 ? "bg-cloud" : "bg-white"}`}>
              <span className="flex min-w-0 items-center gap-2 sm:gap-3">
                <FlagIcon country={rate.countryCode} className="hidden h-6 w-8 flex-none sm:block" />
                <span className="min-w-0">
                  <b className="block font-display text-sm text-navy">{rate.quoteUnit} {rate.code}{rate.tierLabel ? ` ${rate.tierLabel}` : ""}</b>
                  <small className="block truncate text-xs text-slate2">{rate.name}{rate.denominations ? ` · ${rate.denominations}` : ""}</small>
                </span>
              </span>
              <span className="text-right font-mono text-sm font-semibold text-brand-blue">{Number(rate.buy).toFixed(rate.decimals)}</span>
              <span className="text-right font-mono text-sm font-semibold text-brand-red">{Number(rate.sell).toFixed(rate.decimals)}</span>
            </div>
          ))}
        </div>
      ) : fallbackRates.length > 0 ? (
        <div className="overflow-hidden rounded-card border border-line shadow-soft">
          <div className="grid grid-cols-[1.5fr_1fr_1fr] bg-navy px-4 py-3.5 font-display text-xs font-bold uppercase tracking-widest text-[#B9C8E0] sm:px-6">
            <span>Currency</span><span className="text-right">{buyLabel} (MYR)</span><span className="text-right">{sellLabel} (MYR)</span>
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
      <p className="mt-2 text-xs text-slate2">
        {branchName ? `${branchName} · ` : ""}
        {updatedAt ? `Last updated: ${updatedAt}. ` : ""}
        {disclaimer}
      </p>
    </div>
  );
}
