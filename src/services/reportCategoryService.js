const PRESET_CATEGORY_IDS = new Set(['cheating', 'harassment', 'spam']);

export function normalizeReportCategories(rawCategories = []) {
  if (!Array.isArray(rawCategories)) return [];

  const categories = [];
  for (const entry of rawCategories) {
    if (typeof entry === 'string') {
      const id = entry.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      if (!id || PRESET_CATEGORY_IDS.has(id)) continue;
      categories.push({ id, label: entry.trim(), staffRoleIds: [] });
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const label = String(entry.label ?? '').trim();
    const id = String(entry.id ?? label.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30);
    if (!label || !id || PRESET_CATEGORY_IDS.has(id)) continue;
    categories.push({
      id,
      label: label.slice(0, 40),
      staffRoleIds: Array.isArray(entry.staffRoleIds)
        ? entry.staffRoleIds.filter((roleId) => /^\d+$/.test(String(roleId)))
        : [],
    });
  }
  const other = categories.find((entry) => entry.id === 'other');
  const customCategories = categories.filter((entry) => entry.id !== 'other').slice(0, 4);
  return [
    other ?? { id: 'other', label: 'Other', staffRoleIds: [] },
    ...customCategories,
  ].slice(0, 5);
}
