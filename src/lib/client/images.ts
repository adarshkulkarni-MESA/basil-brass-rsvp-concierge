// Event photography (PRD 10.3): chosen by event type, by time of day, and dressed by state.
// All files live in /public/images (no runtime third-party requests); credits in CREDITS.md.

export interface Photo {
  src: string;
  alt: string;
  credit: string;
}

const P = (file: string, alt: string, credit: string): Photo => ({ src: `/images/${file}.webp`, alt, credit });

export const PHOTOS = {
  heroMorning: P("hero-morning", "A long garden dinner table in soft morning light, dressed with white roses and basil", "AI-generated for Basil & Brass"),
  heroEvening: P("hero-evening", "A candlelit banquet table in a sandstone heritage courtyard at dusk", "AI-generated for Basil & Brass"),
  heroNight: P("hero-night", "An intimate night dinner under string lights, with candles and deep green velvet", "AI-generated for Basil & Brass"),
  dinner: P("dinner", "A dinner table set with ivory candles, crystal glasses and folded menus", "AI-generated for Basil & Brass"),
  gala: P("gala", "A grand ballroom set with round tables under crystal chandeliers", "AI-generated for Basil & Brass"),
  candelabra: P("candelabra", "A brass candelabra with ivory candles against deep green drapery and fresh basil", "AI-generated for Basil & Brass"),
  candleTable: P("candle-table", "A place setting with a lit candle, brass cutlery, basil and marigold", "AI-generated for Basil & Brass"),
  garden: P("garden", "A lunch table under a wooden pergola in a lush garden", "AI-generated for Basil & Brass"),
  gardenEvening: P("garden-evening", "A long garden table at twilight under festoon lights", "AI-generated for Basil & Brass"),
  resort: P("resort", "A white covered patio beside an infinity pool with green hills beyond", "AI-generated for Basil & Brass"),
  venueHall: P("venue-hall", "A banquet hall set with round tables for a launch, with a stage and warm light", "AI-generated for Basil & Brass"),
  heritage: P("heritage", "A heritage courtyard with carved arches and a long dining table at dusk", "AI-generated for Basil & Brass"),
  botanical: P("botanical", "White and peach flowers with basil in a brass vase in a sunlit room", "AI-generated for Basil & Brass"),
  plated: P("plated", "A finely plated tasting-menu dish on a handmade ceramic plate", "AI-generated for Basil & Brass"),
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
