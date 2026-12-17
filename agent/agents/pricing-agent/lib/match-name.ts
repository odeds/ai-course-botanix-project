export function matchName(value: string, options: string[]) {
  const match = options.find((option) => option.toLowerCase() === value.toLowerCase());
  if (match) return { found: true, value: match };
  return { found: false, value, options };
}
