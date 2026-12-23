export function safeDateFormat(
  value: Date | string | number | null | undefined,
  options: Intl.DateTimeFormatOptions = {},
  locale?: string,
  fallback = '—',
) {
  if (value === null || value === undefined || value === '') return fallback;
  try {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return fallback;
  }
}
