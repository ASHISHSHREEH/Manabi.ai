/** Where a tap on the help contact leads: an email, a web link, or nothing for plain text
 *  such as a LINE id. Only https links, so an admin's text can never run code. */
export function contactHref(contact: string): string | null {
  const text = contact.trim();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text)) return `mailto:${text}`;
  if (/^https:\/\/\S+$/i.test(text)) return text;
  return null;
}
