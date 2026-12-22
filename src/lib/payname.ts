// The name an owner may put on their own public pay link. Whoever opens the link reads it on our domain, so it cannot
// pose as Nest or as the money itself, and it carries nothing a reader cannot see.

/** The name as it is signed and stored: one form of each letter, single spaces. */
export const tidyName = (raw: string) => raw.normalize("NFKC").replace(/\s+/gu, " ").trim();

/** Why a tidied name cannot be used, or null when it can. */
export function nameProblem(name: string): string | null {
  const long = [...name].length;
  if (long < 2 || long > 40) return "Use 2 to 40 characters.";
  // Letters (with the marks some scripts need), numbers and plain punctuation: no hidden or direction-changing characters.
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,&'’-]*$/u.test(name) || !/\p{L}/u.test(name) || /\p{M}{4}|\p{Default_Ignorable_Code_Point}/u.test(name)) return "Use letters, numbers, spaces and . , & ' - only.";
  if (/\.\p{L}{2}|^0x[\da-f .-]*$/iu.test(name)) return "Leave out web and wallet addresses.";
  if (/\p{Script=Latin}/u.test(name) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(name)) return "Use letters from one alphabet.";
  // ponytail: a short list of whole words, so "Nestor" and "Basecamp" pass and a determined look-alike can too. Nobody
  // checks who a name belongs to (the Terms say so); grow the list if someone abuses it.
  if (/coinbase|basepay|nestpay|\b(nest|base|usdc)\b/i.test(name.normalize("NFD").replace(/\p{M}/gu, ""))) return "Use your own name, not a service's.";
  return null;
}
