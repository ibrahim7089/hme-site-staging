import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import RatesTabs from "@/components/RatesTabs";
import { getPublishedBranches, getPublishedRates, getPublishedTransferRates } from "@/lib/cms";
import { getPublicRateSettings } from "@/lib/rate-management";

export const metadata: Metadata = {
  title: "Exchange & Money Transfer Rates | HME Malaysia",
  description:
    "Review HME currency exchange and international money transfer rates when published, or contact a branch for the latest available rate.",
};

export default async function RatesPage() {
  const [published, transferRates, branches, settings] = await Promise.all([
    getPublishedRates(),
    getPublishedTransferRates(),
    getPublishedBranches(),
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
        branches={branches.map(({ id, name, state, kind }) => ({ id, name, state, kind: kind || 'branch' }))}
        lastUpdated={published.effectiveAt}
        disclaimerText={published.disclaimer}
        settings={settings}
      />
    </>
  );
}
