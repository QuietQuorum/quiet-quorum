// What the public council file may show. The council opens without a password (council.json, and
// council.enc.json too, because its key is published for the films), but RATIONMEAL's lessons are worked
// out from the owner's own real tickets: their numbers stay out of both files. The rules themselves stay.

/** The council data without anything counted from the owner's own tickets. Pure. */
export function publicCouncil(council) {
  const r = council.rationmeal;
  if (!r) return council;
  const { basis, lessons, ...rest } = r;   // basis = how many tickets the lessons were drawn from
  return { ...council, rationmeal: { ...rest, lessons: (lessons || []).map(({ key, teacher, text }) => ({ key, teacher, text })) } };
}
