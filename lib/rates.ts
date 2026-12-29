export type Rate = {
  code: string;
  name: string;
  country: string;
  buy: string;
  sell: string;
};

export type TransferRate = {
  countryCode: string;
  country: string;
  currency: string;
  rate: string;
  fee?: string;
};

export function parsePublishedRate(value: string): number | null {
  const rate = Number(value);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export function displayPublishedRate(value: string): string {
  return parsePublishedRate(value) === null ? "Unavailable" : value;
}
