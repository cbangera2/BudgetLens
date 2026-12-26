/** Reads the city/state/country text that card processors append to merchant names. */

const US_STATES = new Set(
  (
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV " +
    "NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"
  ).split(" "),
)

const CITY_ALIASES: Record<string, readonly string[]> = {
  "new york": ["nyc"],
  "los angeles": ["lax"],
  "san francisco": ["sfo"],
}

export interface Destination {
  city: string
  state: string | null
}

export function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** "Austin, TX" → city and state; anything else is just a city. */
export function parseDestination(value: string): Destination {
  const match = /^(.*?),\s*([A-Za-z]{2})\s*$/.exec(value.trim())
  const state = match?.[2]?.toUpperCase()
  return match && state && US_STATES.has(state)
    ? { city: normalizeText(match[1] ?? ""), state }
    : { city: normalizeText(value), state: null }
}

/** The US state a merchant string ends with, ignoring a trailing card suffix. */
export function merchantState(description: string): string | null {
  const trimmed = description.replace(/\s*-\s*\d{4}\s*$/, "").trim()
  const match = /[\s,]([A-Z]{2})$/.exec(trimmed)
  const code = match?.[1]
  return code && US_STATES.has(code) ? code : null
}

export function mentionsCity(description: string, destinations: readonly Destination[]): boolean {
  const text = ` ${normalizeText(description)} `
  return destinations.some(({ city }) =>
    [city, ...(CITY_ALIASES[city] ?? [])].some((name) => name && text.includes(` ${name} `)),
  )
}
