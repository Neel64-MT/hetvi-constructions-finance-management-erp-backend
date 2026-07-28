/** Split spaced composite labels such as "Meerut - Office" or "Meerut / Office".
 * Does NOT split hyphenated names like "Amethi-2" or "HW-Office". */
export function parseSiteComposite(raw: string): { parent: string; child: string } | null {
  const trimmed = raw.trim()
  const match =
    trimmed.match(/^(.+?)\s+[-–—]\s+(.+)$/) ??
    trimmed.match(/^(.+?)\s*[/|>]\s*(.+)$/)
  if (!match) return null
  const parent = match[1]?.trim() ?? ''
  const child = match[2]?.trim() ?? ''
  if (!parent || !child) return null
  // Numeric-only child (e.g. "Amethi - 2") is a site name variant, not a reference site.
  if (/^\d+$/.test(child)) return null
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

/** Build alias key for Site Name composites (e.g. "Meerut - Office"), not Excel Ref. */
export function siteResolutionAlias(mainRaw: string, childRaw: string): string {
  const main = mainRaw.trim()
  const child = childRaw.trim()
  if (main && child && main.toLowerCase() !== child.toLowerCase()) {
    return `${main} - ${child}`
  }
  return main || child
}
