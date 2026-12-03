// A notification row is a few plain lines, not a document. Bots write Markdown and commands; shown
// raw in a small row they read as noise ("**Shabbat in Miami**", a full curl line).

/** Markdown markers removed, whitespace collapsed, cut at `limit` characters on a word where possible. */
export function notificationText(text: unknown, limit = 220): string {
  if (typeof text !== "string") return "";
  const plain = text
    .replace(/```[a-z]*\n?/gi, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    // Emphasis hugs its words; a lone "*" between numbers is arithmetic and stays.
    .replace(/(^|[\s(])[*_](?=\S)([^*_\n]+?)(?<=\S)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= limit) return plain;
  const cut = plain.slice(0, limit);
  const space = cut.lastIndexOf(" ");
  return `${(space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
