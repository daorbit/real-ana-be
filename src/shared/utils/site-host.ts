export function hostOf(value: string): string {
  return String(value)
    .trim()
    .replace(/^sc-domain:/i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./i, "")
    .toLowerCase();
}

export function sameSiteHost(a: string, b: string): boolean {
  const left = hostOf(a);
  const right = hostOf(b);
  return Boolean(left) && left === right;
}
