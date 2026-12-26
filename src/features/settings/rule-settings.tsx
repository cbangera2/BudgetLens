import { useMappingProfiles } from "@/features/imports/mapping-profiles"
import { MappingProfilesSection } from "@/features/imports/mapping-profiles-section"
import { RulesSection } from "@/features/rules/rules-section"
import { useTransactionRules } from "@/features/rules/store"

export function RuleSettings() {
  const [rules, actions] = useTransactionRules()
  return <RulesSection rules={rules} actions={actions} />
}

export function ImportProfileSettings() {
  const [profiles, actions] = useMappingProfiles()
  return <MappingProfilesSection profiles={profiles} actions={actions} />
}
