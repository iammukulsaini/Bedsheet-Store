export const BEDSHEET_SIZES = [
  "Single",
  "Double",
  "Queen",
  "King",
  "Fitted Queen",
  "Fitted King",
] as const;

export const COMMON_COLOURS = [
  "Ivory",
  "Sage",
  "Sand",
  "Terracotta",
  "Indigo",
  "Dusty Rose",
  "Slate",
  "Natural Linen",
] as const;

export const COMMON_MATERIALS = [
  "Cotton Sateen",
  "Organic Cotton",
  "Cotton Percale",
  "Linen Blend",
  "Pure Linen",
  "Combed Cotton",
] as const;

export const COMMON_PATTERNS = [
  "Solid",
  "Hand Block Print",
  "Striped",
  "Floral",
  "Checkered",
  "Textured Weave",
] as const;

export const STARTER_CATEGORIES = [
  {
    name: "Cotton Sateen",
    slug: "cotton-sateen",
    description: "Lustrous, breathable long-staple cotton weaves with a soft drape.",
    sortOrder: 1,
  },
  {
    name: "Organic Cotton",
    slug: "organic-cotton",
    description: "Crisp, unbleached and gently dyed everyday bedding.",
    sortOrder: 2,
  },
  {
    name: "Linen Blend",
    slug: "linen-blend",
    description: "Relaxed European flax and cotton blends suited to warm nights.",
    sortOrder: 3,
  },
  {
    name: "Hand Block Print",
    slug: "hand-block-print",
    description: "Artisan-stamped cotton sheets inspired by Indian craft traditions.",
    sortOrder: 4,
  },
] as const;

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function abbreviateToken(value: string, length: number): string {
  const cleaned = value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return cleaned.slice(0, length) || "XX";
}

const SIZE_CODES: Record<string, string> = {
  SINGLE: "SG",
  DOUBLE: "DB",
  QUEEN: "QN",
  KING: "KG",
  "FITTED QUEEN": "FQ",
  "FITTED KING": "FK",
};

export function suggestVariantSku(productSlugOrName: string, size: string, colour: string): string {
  const productCode = abbreviateToken(productSlugOrName.replace(/-/g, ""), 6);
  const normalizedSize = size.trim().toUpperCase();
  const sizeCode = SIZE_CODES[normalizedSize] ?? abbreviateToken(size, 2);
  const colourCode = abbreviateToken(colour, 3);
  return `ML-${productCode}-${sizeCode}-${colourCode}`;
}
