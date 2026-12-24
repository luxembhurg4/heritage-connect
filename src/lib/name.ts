/**
 * Guess the given name from one free-text name field: words before a middle
 * initial (E., C., ...), otherwise the first word only.
 */
export function firstName(name: string) {
  const cleaned = name
    .trim()
    .replace(/\s+(?:jr|sr|ii|iii|iv|v)\.?$/i, "");
  const comma = cleaned.indexOf(",");
  const hasComma = comma >= 0;
  const parts = (hasComma ? cleaned.slice(comma + 1) : cleaned)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "";
  // With "Last, First" the middle initial is the last token, so include it.
  const end = hasComma ? parts.length : parts.length - 1;
  const middle = parts.findIndex(
    (part, i) => i > 0 && i < end && /^[A-Za-z]\.?$/.test(part),
  );
  return middle > 0 ? parts.slice(0, middle).join(" ") : (parts[0] ?? "");
}
