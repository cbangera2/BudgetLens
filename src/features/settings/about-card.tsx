import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import packageMetadata from "../../../package.json"

const footerLinks = [
  { label: "GitHub", href: "https://github.com/cbangera2/BudgetLens" },
  { label: "Report an issue", href: "https://github.com/cbangera2/BudgetLens/issues" },
  {
    label: "CreditKarmaExtractor",
    href: "https://github.com/cbangera2/CreditKarmaExtractor",
  },
] as const

export function AboutCard() {
  return (
    <Card aria-label="BudgetLens resources">
      <CardHeader>
        <CardTitle>About</CardTitle>
        <CardDescription>
          BudgetLens v{packageMetadata.version} <span aria-hidden="true">·</span> © 2026 Chirag
          Bangera
        </CardDescription>
      </CardHeader>
      <CardContent>
        <nav aria-label="BudgetLens links">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            {footerLinks.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </CardContent>
    </Card>
  )
}
