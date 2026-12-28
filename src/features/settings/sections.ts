export const SETTINGS_SECTIONS = [
  ["appearance", "Appearance"],
  ["categories", "Categories"],
  ["rules", "Rules"],
  ["paycheck", "Paycheck"],
  ["profiles", "Import profiles"],
  ["data", "Data & backup"],
  ["advanced", "Advanced"],
  // Shown only in self-hosted server mode.
  ["server", "Server"],
  ["about", "About"],
] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number][0]

export const SETTINGS_SECTION_IDS = SETTINGS_SECTIONS.map(([id]) => id)
