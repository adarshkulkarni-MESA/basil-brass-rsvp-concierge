// Event photography (PRD 10.3): chosen by event type, by time of day, and dressed by state.
// All files live in /public/images (no runtime third-party requests); credits in CREDITS.md.

export interface Photo {
  src: string;
  alt: string;
  credit: string;
}

const P = (file: string, alt: string, credit: string): Photo => ({ src: `/images/${file}.webp`, alt, credit });

export const PHOTOS = {
  heroMorning: P("hero-morning", "A long table dressed with pink and white flowers in soft daylight", "Thomas William"),
  heroEvening: P("hero-evening", "A long candlelit dinner table with flowers at dusk", "M F"),
  heroNight: P("hero-night", "A dark, intimate room with a large floral arrangement", "Soham Banerjee"),
  dinner: P("dinner", "A dinner table set with candles, glassware and white plates", "Nadia Valko"),
  gala: P("gala", "A ballroom with long tables under chandeliers", "Lucas T Photography"),
  candelabra: P("candelabra", "A brass candelabra holding many white candles", "Jonathan Borba"),
  candleTable: P("candle-table", "A place setting with a lit candle and flowers", "Tómas Rekstad"),
  garden: P("garden", "An outdoor table set under a pergola in a garden", "Steffen Lemmerzahl"),
  gardenEvening: P("garden-evening", "An outdoor table with flowers and candles on a lawn", "milla Huyskens"),
  resort: P("resort", "A calm white covered patio over an infinity pool", "Rosemary Media"),
  venueHall: P("venue-hall", "An elegant banquet hall set with round tables", "Matt Benson"),
  heritage: P("heritage", "A sandstone heritage courtyard with arched windows", "Rishi Chhapia"),
  botanical: P("botanical", "Flowers in a vase on a polished wooden table in a sunlit room", "Lucy Green"),
  plated: P("plated", "A finely plated dish on a ceramic plate", "Delightin Dee"),
} as const;

export type PhotoKey = keyof typeof PHOTOS;

const THEMES: { match: RegExp; photos: PhotoKey[] }[] = [
  { match: /\b(gala|banquet|ball|awards?|soir[eé]e|reception|wedding)\b/i, photos: ["gala", "venueHall"] },
  { match: /\b(launch|conference|summit|seminar|town ?hall|meet(ing|up)?|keynote|forum)\b/i, photos: ["venueHall", "gala"] },
  { match: /\b(retreat|resort|getaway|staycation|pool)\b/i, photos: ["resort", "garden"] },
  { match: /\b(offsite|off-site|garden|lawn|picnic|brunch|lunch|outdoor)\b/i, photos: ["garden", "gardenEvening", "resort"] },
  { match: /\b(heritage|palace|haveli|wada|fort|mahal)\b/i, photos: ["heritage"] },
  { match: /\b(dinner|supper|dine|dining|banquet|feast|tasting)\b/i, photos: ["dinner", "candleTable", "candelabra"] },
];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Photo for an event: by keywords in its name, varied deterministically by event id. */
export function eventPhoto(name: string, id = name): Photo {
  for (const t of THEMES) if (t.match.test(name)) return PHOTOS[t.photos[hash(id) % t.photos.length]];
  return PHOTOS.botanical;
}

/**
 * Welcome hero (PRD 10.3): a set for the visitor's time of day, opening on that hour's hero.
 * Each set keeps its own light, so a sunny morning never crossfades into a near-black frame.
 */
export function heroSequence(hour: number): Photo[] {
  if (hour >= 5 && hour < 16) return [PHOTOS.heroMorning, PHOTOS.botanical, PHOTOS.dinner];
  if (hour >= 16 && hour < 21) return [PHOTOS.heroEvening, PHOTOS.candleTable, PHOTOS.gala];
  return [PHOTOS.heroNight, PHOTOS.heroEvening, PHOTOS.candelabra];
}

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning.";
  if (hour >= 12 && hour < 17) return "Good afternoon.";
  if (hour >= 17 && hour < 22) return "Good evening.";
  return "Working late.";
}
