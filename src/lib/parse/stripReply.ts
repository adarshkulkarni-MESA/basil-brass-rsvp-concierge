// "Send less" (PRD 7.2, 11 Q2): strip quoted history and signature before the model sees it.

const QUOTE_HEADERS = [
  /^On .{0,200}wrote:\s*$/im, // Gmail / Apple
  /^-{2,}\s*Original Message\s*-{2,}/im, // Outlook
  /^_{5,}/m,
  /^From:\s.+$/im,
  /^Sent from my /im,
  /^Get Outlook for /im,
];

export function stripReply(raw: string): string {
  let text = raw.replace(/\r\n/g, "\n");
  let cut = text.length;
  for (const re of QUOTE_HEADERS) {
    const m = re.exec(text);
    if (m && m.index < cut) cut = m.index;
  }
  text = text.slice(0, cut);
  // Drop ">" quoted lines and the conventional "-- " signature delimiter.
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    if (/^--\s*$/.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    lines.push(line);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 2000);
}

export function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}
