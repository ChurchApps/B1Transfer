type Values = Record<string, string | number>;
let lookup = (_key: string, english: string) => english;

// Reads the shared Locale through EnvironmentHelper instead of importing it, because the backup worker and the
// tests run these helpers without the shared package. Until it is connected the English text is used.
export class Locale {
  static connect(find: typeof lookup) { lookup = find; }

  static label(key: string, english: string, values?: Values) { return this.fill(lookup(key, english), values); }

  static fill(text: string, values: Values = {}) { return text.replace(/\{(\w+)\}/g, (slot, name) => String(values[name] ?? slot)); }
}
