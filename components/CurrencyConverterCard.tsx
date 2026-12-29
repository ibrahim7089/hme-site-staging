"use client";
import { useState } from "react";
import Link from "next/link";
import FlagIcon from "./FlagIcon";
import { Clock3, MapPin, MessageCircle } from "lucide-react";
import { parsePublishedRate, type Rate, type TransferRate } from "@/lib/rates";
import { site } from "@/lib/site";

type Mode = "exchange" | "transfer";

export default function CurrencyConverterCard({
  exchangeRates,
  transferRates,
}: {
  exchangeRates: Rate[];
  transferRates: TransferRate[];
}) {
  const [mode, setMode] = useState<Mode>("exchange");
  const [amount, setAmount] = useState("1000");
  const [code, setCode] = useState(exchangeRates[0]?.code || transferRates[0]?.currency || "");

  const availableRates = mode === "exchange"
    ? exchangeRates.map((rate) => ({ code: rate.code, name: rate.name, country: rate.country, rate: rate.sell }))
    : transferRates.map((rate) => ({ code: rate.currency, name: rate.country, country: rate.countryCode, rate: rate.rate }))
  const rate = availableRates.find((entry) => entry.code === code) ?? availableRates[0];
  const result = (() => {
    const n = parseFloat(amount);
    const currentRate = rate ? parsePublishedRate(rate.rate) : null;
    if (!Number.isFinite(n) || n <= 0 || currentRate === null) return null;
    return (mode === "exchange" ? n / currentRate : n * currentRate).toLocaleString(undefined, { maximumFractionDigits: 2 });
  })();

  if (availableRates.length === 0 || !rate) {
    return (
      <div className="overflow-hidden rounded-card border border-[#7FB2F5]/25 bg-gradient-to-b from-[#0A244E] to-[#071B3C] p-6 text-white shadow-deep sm:p-7">
        <span className="mb-5 grid h-12 w-12 place-items-center rounded-xl bg-white/10">
          <Clock3 className="h-6 w-6 text-[#7FB2F5]" />
        </span>
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[#7FB2F5]">Latest rates</p>
        <h3 className="font-display text-2xl font-extrabold">Online rates are being updated</h3>
        <p className="mt-3 text-sm leading-relaxed text-[#B9C8E0]">
          Contact a branch for the latest available rate before you exchange or send money.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <a href={site.whatsapp} target="_blank" rel="noreferrer" className="btn-red">
            <MessageCircle className="h-4 w-4" /> WhatsApp Us
          </a>
          <Link href="/locate-us" className="btn-ghost">
            <MapPin className="h-4 w-4" /> Find a Branch
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-card border border-[#7FB2F5]/25 bg-gradient-to-b from-[#0A244E] to-[#071B3C] p-6 text-white shadow-deep sm:p-7">
      <h3 className="mb-1 font-display text-lg font-extrabold">Currency Converter</h3>
      <p className="mb-5 text-[13px] text-[#B9C8E0]">
        See how much your Ringgit is worth &mdash; indicative rates, confirmed at the branch.
      </p>

      <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl bg-white/5 p-1">
        {(["exchange", "transfer"] as Mode[]).map((m) => (
          <button key={m} onClick={() => setMode(m)}
            className={`rounded-lg py-2 text-[13px] font-bold transition ${mode === m ? "bg-white text-navy" : "text-[#B9C8E0] hover:text-white"}`}>
            {m === "exchange" ? "Exchange Rate" : "Money Transfer Rate"}
          </button>
        ))}
      </div>

      <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7189AC]">
        You send
      </label>
      <div className="mb-4 flex items-center rounded-xl border border-[#7FB2F5]/25 bg-white/5 px-4 py-3">
        <input
          type="number"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-full bg-transparent font-mono text-lg font-semibold text-white outline-none placeholder:text-[#7189AC]"
          placeholder="1000"
        />
        <span className="flex-none font-display text-sm font-bold text-[#7FB2F5]">MYR</span>
      </div>

      <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7189AC]">
        Recipient gets
      </label>
      <div className="mb-5 flex items-center gap-3 rounded-xl border border-[#7FB2F5]/25 bg-white/5 px-4 py-3">
        <span className="flex-1 truncate font-mono text-lg font-semibold text-white">
          {result ?? "Rate unavailable"}
        </span>
        <FlagIcon country={rate.country} className="h-5 w-7" />
        <select value={rate.code} onChange={(e) => setCode(e.target.value)}
          className="flex-none rounded-lg border border-[#7FB2F5]/25 bg-[#0A244E] px-2 py-1.5 font-display text-sm font-bold text-white outline-none">
          {availableRates.map((entry) => (
            <option key={entry.code} value={entry.code}>{entry.code}</option>
          ))}
        </select>
      </div>

      <Link href={mode === "exchange" ? "/rates" : "/money-transfer-rates"} className="btn-red w-full">
        {mode === "exchange" ? "View Full Exchange Rates" : "View Full Money Transfer Rates"}
      </Link>
      <p className="mt-3 text-center text-[10.5px] text-[#7189AC]">Rates are indicative only and subject to change.</p>
    </div>
  );
}
