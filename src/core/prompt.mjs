/** Extract a concise subject from a natural-language video brief. */
export function getPromptTopic(prompt) {
  const text = String(prompt || "").trim();
  if (!text) return null;

  const explicitHeading = text.match(
    /^\s*(?:#{1,6}\s*)?(?:(?:AI\s+)?MASTER\s+PROMPT|TOPIC|SUBJECT|VIDEO IDEA|NICHE)\s*[:—-]\s*(.{3,120})\s*$/im
  );
  if (explicitHeading?.[1]) return explicitHeading[1].trim();

  const aboutPhrase = text.match(
    /\b(?:video|documentary|story|episode|explainer|animation|short)\b[^\n.!?]{0,100}?\b(?:about|on|explaining|covering)\s+([^,;\n.!?]{3,120})/i
  );
  if (aboutPhrase?.[1]) return aboutPhrase[1].trim();

  const labeledTopic = text.match(/^\s*(?:main\s+)?(?:topic|subject|focus)\s*(?:is|:|—|-)\s*(.{3,120})\s*$/im);
  if (labeledTopic?.[1]) return labeledTopic[1].trim();

  const firstLine = text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) || "";
  const lead = firstLine
    .replace(/^please\s+/i, "")
    .replace(/^(?:create|write|make|produce)\s+(?:an?\s+)?(?:\d+[- ]?(?:second|minute)\s+)?(?:youtube\s+)?(?:video|short|documentary|story|animation)\s+(?:about|on)\s+/i, "")
    .trim();

  const colonHeading = lead.match(/^(.{8,120}?):(?=\s|$)/);
  if (colonHeading?.[1]) return colonHeading[1].trim();

  const firstSentence = lead.match(/^(.{8,120}?)(?:[.!?](?:\s|$)|,\s)/);
  if (firstSentence?.[1]) return firstSentence[1].trim();

  const compactLead = lead.length > 120 ? `${lead.slice(0, 117).replace(/\s+\S*$/, "")}...` : lead;
  if (compactLead.length >= 8 && !/^(?:act as|you are|your task|instructions?\b)/i.test(compactLead)) return compactLead;
  return null;
}
