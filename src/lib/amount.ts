/** The dollars and cents in what was typed, or NaN when it cannot be read as an amount. A dot is the decimal point and commas
 * before it mark thousands. Without a dot, a comma with at most two digits after it is the decimal point, which is what
 * many phones' number pads type: "1,500" is 1500 and "12,50" is 12.5. Nothing typed is 0. */
export function amountIn(text: string): number {
  const m = /^([\d,]*)\.(\d*)$/.exec(text) ?? /^(0|\d*(?=,\d{0,2}$)),(\d*)$/.exec(text) ?? /^([\d,]*)$/.exec(text);
  return m ? Number(`${m[1].replace(/,/g, "") || 0}.${(m[2] ?? "").slice(0, 2) || 0}`) : NaN;
}
