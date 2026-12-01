export function scopeSelector(selector: string, scope: string): string;
export function scopeSelectorList(list: string, scope: string): string;
export function scopeCss(options: { scope: string; include: RegExp }): {
  postcssPlugin: string;
  Once(root: unknown, helpers: { result: { opts: { from?: string } } }): void;
};
