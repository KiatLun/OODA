/**
 * Capability Category names are compared ignoring case and repeated spaces,
 * so "Transmission", "transmission" and "TRANSMISSION" are one category.
 */

/** The spelling to show: trimmed, with runs of whitespace collapsed to one space. */
export function displayCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

/** The key two category names are compared by. Stored as `nameKey` on the node. */
export function categoryKey(name: string): string {
  return displayCategoryName(name).toLowerCase()
}
