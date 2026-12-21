// What the council file may show. RATIONMEAL's lessons are worked out from the owner's own real tickets: their
// numbers stay out of the file (written when the council was public for two days). The rules themselves stay.

/** The council data without anything counted from the owner's own tickets. Pure. */
export function publicCouncil(council) {
  const r = council.rationmeal;
  if (!r) return council;
  const { basis, lessons, ...rest } = r;   // basis = how many tickets the lessons were drawn from
  return { ...council, rationmeal: { ...rest, lessons: (lessons || []).map(({ key, teacher, text }) => ({ key, teacher, text })) } };
}
