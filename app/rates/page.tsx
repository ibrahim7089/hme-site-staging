import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import RatesTabs from "@/components/RatesTabs";
import { getPublishedBranches, getPublishedRates, getPublishedTransferRates } from "@/lib/cms";
import { getPublicBranchOptions, getPublicRateSettings } from "@/lib/rate-management";

export const metadata: Metadata = {
  title: "Exchange & Money Transfer Rates | HME Malaysia",
  description:
    "Review HME currency exchange and international money transfer rates when published, or contact a branch for the latest available rate.",
};

export default async function RatesPage({ searchParams }: { searchParams: Promise<{ branch?: string | string[] }> }) {
  const params = await searchParams
  const initialBranchId = Array.isArray(params.branch) ? params.branch[0] || "" : params.branch || ""
  const [published, transferRates, branches, perBranchBranches, settings] = await Promise.all([
    getPublishedRates(),
    getPublishedTransferRates(),
    getPublishedBranches(),
    getPublicBranchOptions(),
    getPublicRateSettings(),
  ]);
  return (
    <>
      <PageHero
        pageKey="rates"
        eyebrow="Rates"
        title="Rates with no guesswork"
        lead="Switch between currency exchange and money transfer. Published rates are indicative; final rates are confirmed at the branch."
      />
      <RatesTabs
        rates={published.rates}
        transferRates={transferRates.rates}
        branches={branches}
        perBranchBranches={perBranchBranches}
        initialBranchId={initialBranchId}
        lastUpdated={published.effectiveAt}
        disclaimerText={published.disclaimer}
        settings={settings}
      />
    </>
  );
}
