/**
 * Colour and icon for every category. Defaults use theme colour names so they
 * follow the selected colour theme; a user's custom colour is a `#rrggbb` hex.
 */
export const CATEGORY_COLORS = [
  "violet",
  "sage",
  "rose",
  "sky",
  "indigo",
  "magenta",
  "brick",
  "amber",
  "teal",
  "slate",
] as const

export type CategoryColorName = (typeof CATEGORY_COLORS)[number]

export const CATEGORY_ICONS = [
  "arrow-left-right",
  "baby",
  "banknote",
  "briefcase",
  "bus",
  "car",
  "clapperboard",
  "credit-card",
  "dumbbell",
  "gift",
  "graduation-cap",
  "heart-pulse",
  "house",
  "landmark",
  "lamp",
  "paw-print",
  "percent",
  "piggy-bank",
  "plane",
  "plug",
  "receipt",
  "repeat",
  "shield",
  "shopping-bag",
  "shopping-cart",
  "sparkles",
  "tag",
  "trending-up",
  "users",
  "utensils",
  "wallet",
  "wrench",
] as const

export type CategoryIconName = (typeof CATEGORY_ICONS)[number]

export interface CategoryStyle {
  color: string
  icon: CategoryIconName
}

export type CategoryStyles = Record<string, CategoryStyle>

export const UNCATEGORIZED = "Uncategorized"

/** First match wins, so narrower patterns come before broader ones. */
const DEFAULTS: ReadonlyArray<[RegExp, CategoryColorName, CategoryIconName]> = [
  [/^uncategori[sz]ed$/, "slate", "tag"],
  [/^other\b/, "slate", "tag"],
  [/p2p|person|zelle|venmo/, "magenta", "users"],
  [/credit card/, "slate", "credit-card"],
  [/transfer/, "slate", "arrow-left-right"],
  [/invest|brokerage|retirement/, "indigo", "trending-up"],
  [/dividend|interest/, "sage", "percent"],
  [/income|salary|payroll|paycheck/, "sage", "banknote"],
  [/surplus|saving/, "teal", "piggy-bank"],
  [/transit|rideshare|transport/, "sky", "bus"],
  [/auto loan/, "indigo", "car"],
  [/auto|car\b|gas|fuel|parking/, "indigo", "car"],
  [/grocer/, "sage", "shopping-cart"],
  [/dining|food|restaurant|coffee/, "amber", "utensils"],
  [/travel|vacation|flight|hotel/, "sky", "plane"],
  [/subscri/, "violet", "repeat"],
  [/software|business|work/, "indigo", "briefcase"],
  [/mortgage|rent|housing/, "brick", "house"],
  [/home|garden|furnish/, "brick", "lamp"],
  [/utilit|bill|phone|internet/, "teal", "plug"],
  [/health|medical|pharmacy|wellness|fitness/, "rose", "heart-pulse"],
  [/insurance/, "teal", "shield"],
  [/education|tuition|school/, "indigo", "graduation-cap"],
  [/entertain|movie|music|game/, "violet", "clapperboard"],
  [/shop|cloth|merchandise/, "magenta", "shopping-bag"],
  [/gift|donation|charity/, "rose", "gift"],
  [/kid|child/, "amber", "baby"],
  [/pet/, "brick", "paw-print"],
  [/personal care|beauty|salon/, "magenta", "sparkles"],
  [/tax/, "brick", "landmark"],
  [/fee|charge/, "rose", "receipt"],
  [/loan|debt/, "brick", "landmark"],
  [/cash|check|atm/, "sage", "wallet"],
  [/repair|service/, "amber", "wrench"],
]

export function categoryName(category: string | null | undefined): string {
  return category?.trim() || UNCATEGORIZED
}

export function defaultCategoryStyle(category: string | null | undefined): CategoryStyle {
  const name = categoryName(category).toLocaleLowerCase()
  const match = DEFAULTS.find(([pattern]) => pattern.test(name))
  if (match) return { color: match[1], icon: match[2] }
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return { color: CATEGORY_COLORS[hash % (CATEGORY_COLORS.length - 1)] ?? "slate", icon: "tag" }
}

export function isCategoryColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ((CATEGORY_COLORS as readonly string[]).includes(value) || /^#[\da-f]{6}$/i.test(value))
  )
}

export function isCategoryIcon(value: unknown): value is CategoryIconName {
  return (CATEGORY_ICONS as readonly unknown[]).includes(value)
}

/** Keeps valid entries only; unknown colours or icons fall back to the default. */
export function parseCategoryStyles(value: unknown): CategoryStyles {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {}
  const styles: Array<[string, CategoryStyle]> = []
  for (const [name, entry] of Object.entries(value)) {
    if (!name.trim() || typeof entry !== "object" || entry === null) continue
    const color: unknown = "color" in entry ? entry.color : undefined
    const icon: unknown = "icon" in entry ? entry.icon : undefined
    const fallback = defaultCategoryStyle(name)
    styles.push([
      name,
      {
        color: isCategoryColor(color) ? color : fallback.color,
        icon: isCategoryIcon(icon) ? icon : fallback.icon,
      },
    ])
  }
  return Object.fromEntries(styles)
}

export function categoryStyle(
  category: string | null | undefined,
  styles: CategoryStyles,
): CategoryStyle {
  const name = categoryName(category)
  return (
    (Object.prototype.hasOwnProperty.call(styles, name) ? styles[name] : undefined) ??
    defaultCategoryStyle(name)
  )
}

/** A CSS colour for SVG fills and inline styles. */
export function cssColor(color: string): string {
  return color.startsWith("#") ? color : `var(--cat-${color})`
}
