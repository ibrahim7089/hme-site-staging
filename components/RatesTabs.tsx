"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import FlagIcon from "./FlagIcon";
import BranchRatesTable from "./BranchRatesTable";
import RateUnavailableNotice from "./RateUnavailableNotice";
import {
  parsePublishedRate,
  type Rate,
  type TransferRate,
} from "@/lib/rates";
import type { Branch } from "@/lib/branches";

type Tab = "fx" | "remittance";

type RatesTabsProps = {
  rates: Rate[];
  transferRates: TransferRate[];
  branches: Branch[];
  perBranchBranches: Branch[];
  initialBranchId?: string;
  lastUpdated?: string | null;
  disclaimerText?: string | null;
  settings: Record<string, string>;
};

export default function RatesTabs({
  rates: popularRates,
  transferRates,
  branches,
  perBranchBranches,
  initialBranchId = "",
  lastUpdated = null,
  disclaimerText = "",
  settings,
}: RatesTabsProps) {
  const [active, setActive] = useState<Tab>("fx");

  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === "#remittance") setActive("remittance");
    };
    const timeout = window.setTimeout(syncHash, 0);
    window.addEventListener("hashchange", syncHash);

    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("hashchange", syncHash);
    };
  }, []);

  return (
    <section className="py-14 md:py-16">
      <div className="wrap">
        <div className="mb-8 inline-flex max-w-full gap-1 rounded-full bg-cloud p-1" role="tablist" aria-label="Rate type">
          {([
            { id: "fx", label: "Currency Exchange" },
            { id: "remittance", label: "Money Transfer" },
          ] as const).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active === id}
              onClick={() => setActive(id)}
              className={`whitespace-nowrap rounded-full px-5 py-2.5 text-sm font-bold transition ${
                active === id
                  ? "bg-navy text-white shadow-soft"
                  : "text-slate2 hover:text-navy"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {active === "fx" && (
          <BranchRatesTable
            branches={branches}
            perBranchBranches={perBranchBranches}
            initialBranchId={initialBranchId}
            defaultBranchId={settings.default_branch_id}
            fallbackRates={popularRates}
            buyLabel={settings.buy_label}
            sellLabel={settings.sell_label}
            helperText={settings.helper_text}
            branchHelperText={settings.branch_helper_text}
            disclaimer={settings.disclaimer_text || disclaimerText || ""}
            lastUpdated={lastUpdated}
          />
        )}

        {active === "remittance" && (
          transferRates.some((rate) => parsePublishedRate(rate.rate) !== null) ? (
            <>
              <div className="overflow-hidden rounded-card border border-line shadow-soft">
                <div className="grid grid-cols-[1.6fr_1fr_1fr] bg-navy px-4 py-3.5 font-display text-xs font-bold uppercase tracking-widest text-[#B9C8E0] sm:px-6">
                  <span>Destination</span>
                  <span className="text-right">Currency</span>
                  <span className="text-right">Rate / MYR 1.00</span>
                </div>
                {transferRates.map((rate, index) => (
                  <div key={`${rate.countryCode}:${rate.currency}`}
                    className={`grid grid-cols-[1.6fr_1fr_1fr] items-center px-4 py-4 sm:px-6 ${index % 2 ? "bg-cloud" : "bg-white"}`}>
                    <span className="flex items-center gap-2 font-display text-sm font-bold text-navy sm:gap-3">
                      <FlagIcon country={rate.countryCode} className="hidden h-6 w-8 sm:block" />{rate.country}
                    </span>
                    <span className="text-right text-sm text-slate2">{rate.currency}</span>
                    <span className="text-right font-mono text-sm font-semibold text-brand-blue">{rate.rate}</span>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
                <p className="max-w-xl text-xs text-slate2">{settings.disclaimer_text || disclaimerText}</p>
                <Link href="/locate-us" className="btn-primary">Find a Branch to Send</Link>
              </div>
            </>
          ) : <RateUnavailableNotice />
        )}
      </div>
    </section>
  );
}
