/**
 * Fills {placeholders} in a strings.en.ts template. Values are inserted as plain text;
 * the result must still be rendered with textContent / el().
 * Throws on a missing value so a wording change can't silently show "{version}".
 */
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{([a-zA-Z]{1,30})\}/g, (_match, key: string) => {
    const value = values[key];
    if (value === undefined) {
      throw new Error(`Missing template value: ${key}`);
    }
    return String(value);
  });
}
