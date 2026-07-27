/** Split Excel-style composite site labels such as "Meerut - Office" or "Meerut/Office". */
export function parseSiteComposite(raw: string): { parent: string; child: string } | null {
  const trimmed = raw.trim()
  const match = trimmed.match(/^(.+?)\s*[-–—/|>]\s*(.+)$/)
  if (!match) return null
  const parent = match[1]?.trim() ?? ''
  const child = match[2]?.trim() ?? ''
  if (!parent || !child) return null
  return { parent, child }
}

export function siteCompositeLabels(parentName: string, childName: string): string[] {
  return [
    `${parentName} - ${childName}`,
    `${parentName}/${childName}`,
    `${parentName} | ${childName}`,
    `${parentName} > ${childName}`,
  ]
}

export function siteParentChildKey(parentName: string, childName: string): string {
  return `${parentName.trim().toLowerCase()}::${childName.trim().toLowerCase()}`
}

/** Build the alias key used for master mapping when Site Name (main) and Ref (sub-site) differ. */
export function siteResolutionAlias(mainRaw: string, refRaw: string): string {
  const main = mainRaw.trim()
  const ref = refRaw.trim()
  if (main && ref && main.toLowerCase() !== ref.toLowerCase()) {
    return `${main} - ${ref}`
  }
  return main || ref
}
