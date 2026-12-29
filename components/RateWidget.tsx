import Link from "next/link";
import SectionHeading from "./SectionHeading";
import BranchRatesTable from "./BranchRatesTable";
import { getPublishedBranches, getPublishedRates } from "@/lib/cms";
import { getPublicRateSettings } from "@/lib/rate-management";

export default async function RateWidget() {
  const [published, branches, settings] = await Promise.all([
    getPublishedRates(),
    getPublishedBranches(),
    getPublicRateSettings(),
  ]);
  return (
    <section className="py-16 md:py-20" id="rates">
      <div className="wrap">
        <SectionHeading eyebrow="Exchange Rates" title="Popular currency rates"
          lead="Review published buy and sell rates, then confirm the final rate with your chosen branch." />
        <div className="mt-9">
          <BranchRatesTable
            branches={branches.map(({ id, name, state, kind }) => ({ id, name, state, kind: kind || 'branch' }))}
            fallbackRates={published.rates}
            buyLabel={settings.buy_label}
            sellLabel={settings.sell_label}
            helperText={settings.helper_text}
            branchHelperText={settings.branch_helper_text}
            disclaimer={settings.disclaimer_text || published.disclaimer || ''}
            lastUpdated={published.effectiveAt}
          />
        </div>
        <div className="mt-7 flex justify-end">
          <Link href="/rates" className="btn-primary">View Full Rates</Link>
        </div>
      </div>
    </section>
  );
}
