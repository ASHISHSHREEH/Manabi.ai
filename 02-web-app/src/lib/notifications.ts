interface Versioned {
  id: string;
  updated_at?: string | null;
}

/** Changes when the admin edits or re-publishes, so that counts as new again. */
export function notificationKey(n: Versioned): string {
  return n.updated_at ? `${n.id}@${n.updated_at}` : n.id;
}

/** Keys of the notifications the student has not looked at yet. */
export function unseenKeys(items: Versioned[], seen: Iterable<string>): string[] {
  const known = new Set(seen);
  return items.map(notificationKey).filter((key) => !known.has(key));
}
