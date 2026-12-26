import { assertValid } from "@/foods/repo";
import type { UsdaRawFood } from "./sr-legacy";

/**
 * Curado automático del SR Legacy (plan 10, ADR-0011): lo que seguro no sirve en Argentina sale acá, con reglas que
 * se pueden revisar. Lo que queda se traduce en tandas (plan 10, Task 10), y ahí también se puede descartar.
 */

/** Categorías enteras que no se usan. */
export const USDA_EXCLUDED_CATEGORIES: ReadonlyMap<string, string> = new Map([
  ["Baby Foods", "para bebés"],
  ["Fast Foods", "comida rápida"],
  ["Restaurant Foods", "comida rápida"],
  ["Meals, Entrees, and Side Dishes", "plato armado"],
  ["Branded Food Products Database", "marca"],
  ["American Indian/Alaska Native Foods", "no aplica"],
  ["Quality Control Materials", "no aplica"],
]);

/** Marcas que el SR Legacy escribe con mayúscula inicial. Las que van en mayúsculas las toma la regla de abajo. */
const BRANDS =
  /\b(Archway|Pepperidge Farm|Udi's|Pillsbury|Nabisco|Glutino|Van's|Schar|Martha White|George Weston|Keebler|Bimbo|Kraft|Kellogg|Quaker|General Mills|Hershey|Nestle|Campbell|Heinz|Kashi|Mission Foods|Oscar Mayer|Hormel|Tyson|Stouffer|Lance|Ovaltine|Gerber|Beech-Nut|Malt-O-Meal|Ralston|Andrea's|Crunchmaster|Rudi's|Interstate Brands|Mary's Gone Crackers|Sage Valley|Continental Mills|Mckee Baking|Reddi Wip)\b/;

/** Verduras, frutas y legumbres que no se consiguen acá o casi no se comen. */
const NOT_AVAILABLE =
  /^(Amaranth leaves|Arrowhead|Balsam-pear|Bamboo shoots|Borage|Breadfruit|Burdock root|Butterbur|Cardoon|Celtuce|Chrysanthemum|Collards|Cowpeas|Dandelion greens|Dock|Drumstick|Eppaw|Fiddlehead ferns|Fireweed|Grape leaves|Hyacinth[- ]beans|Jew's ear|Jute|Kanpyo|Lambsquarters|Lotus root|Malabar spinach|Mothbeans|Mountain yam|Mungo beans|Mustard greens|Mustard spinach|Natto|New Zealand spinach|Okara|Papad|Pepeao|Pigeon ?peas|Plantains|Poi|Pokeberry shoots|Pumpkin flowers|Pumpkin leaves|Purslane|Salsify|Seaweed|Sesbania flower|Sweet potato leaves|Taro|Tree fern|Turnip greens|Vinespinach|Water convolvulus|Waterchestnuts|Waxgourd|Winged bean|Yam\b|Yambean|Yardlong bean|Yautia|Yokan|Abiyuch|Acerola|Baobab|Carissa|Custard-apple|Durian|Groundcherries|Guanabana|Horned melon|Jackfruit|Java-plum|Jujube|Litchis|Loganberries|Longans|Mammy-apple|Mangosteen|Nance|Naranjilla|Oheloberries|Rambutan|Rose-apples|Roselle|Rowal|Sapodilla|Sapote|Soursop|Sugar-apples)\b/i;

/** Embutidos y fiambres armados de Estados Unidos. */
const US_LUNCHEON =
  /^(Barbecue loaf|Beerwurst|Bockwurst|Cheesefurter|Corned beef loaf|Dutch brand loaf|Ham and cheese|Ham salad spread|Headcheese|Honey roll sausage|Lebanon bologna|Liver cheese|Liverwurst spread|Luncheon sausage|Luxury loaf|Macaroni and cheese loaf|Mother's loaf|Olive loaf|Peppered loaf|Pickle and pimiento loaf|Picnic loaf|Poultry salad sandwich spread|Roast beef spread|Sandwich spread|Scrapple|Swisswurst|Thuringer|Yachtwurst|Chicken spread|Bacon and beef sticks)\b/i;

/** Panificados, postres, aderezos, snacks y bebidas típicos de allá, sin equivalente acá. */
const US_ONLY = [
  /gravy/i,
  /^Formulated bar/i,
  /^Soup, .*\bcanned\b/i,
  /^Salad dressing, (?!mayonnaise)/i,
  /^(Margarine-like|Shortening|Frostings|Frozen novelties|Toppings|Pie fillings|Cream substitute|Fish oil|Puddings|Succotash|Dessert topping|Whipped topping|Whipped cream substitute|Eggnog|Sour dressing|Rennin|Hush puppies|Popovers|Toaster pastries|Taco shells|Tostada shells|French toast|Ice cream (sandwich|bar|sundae|cookie))\b/i,
  /^(Muffins?|Bagels|Waffles?|Biscuits|Danish pastry|English muffins|Sweet rolls|Pie crust|Pie|Cream puff)\b/i,
  /^Cookies, (?!butter|chocolate chip|oatmeal|shortbread|vanilla wafers)/i,
  /^Snacks, (granola bars?|trail mix|fruit leather|corn-based|tortilla chips|rice cakes|pork skins|banana chips|beef sticks|taro chips|sweet potato chips|vegetable chips|potato sticks|onion-flavored rings|cheese puffs|crisped rice bar)/i,
  /^Beverages, (Energy drink|fruit-flavored drink|Malted drink mix|coffee substitute|Cocktail mix)/i,
];

type Rule = { reason: string; test: (food: UsdaRawFood) => boolean };

const matches = (pattern: RegExp) => (food: UsdaRawFood) => pattern.test(food.en);

/** Las reglas, en orden: la primera que se cumple da el motivo. */
export const USDA_RULES: readonly Rule[] = [
  { reason: "para bebés", test: matches(/babyfood|infant formula|toddler/i) },
  {
    reason: "no aplica",
    test: matches(/USDA Commodity|school lunch|military|\bration\b|Food Distribution Program|\bCCC\b|\b(Navajo|Hopi|Apache|Shoshone|Cheyenne|Inupiat|Yupik|Alaska)\b/i),
  },
  { reason: "comida rápida", test: matches(/fast food|restaurant/i) },
  // Una palabra de tres letras o más en mayúsculas es una marca en el SR Legacy (KRAFT, KELLOGG'S, OCEAN SPRAY).
  { reason: "marca", test: matches(/\b[A-Z][A-Z'&.-]{2,}\b/) },
  { reason: "marca", test: matches(BRANDS) },
  { reason: "importado", test: matches(/^(Beef|Lamb|Veal), (New Zealand|Australian)/i) },
  // La "ternera" de acá es carne vacuna joven; la veal de la USDA es de ternero de leche, que casi no se vende.
  { reason: "no se come acá", test: matches(/^Veal\b/i) },
  { reason: "no se consigue", test: matches(NOT_AVAILABLE) },
  { reason: "no se consigue", test: matches(/^Game meat, (?!rabbit)|^(Ostrich|Emu|Pheasant|Squab|Guinea hen|Goose|Quail)\b/i) },
  { reason: "variante de EE. UU.", test: matches(/^Turkey, (young hen|young tom|fryer-roasters|all classes)|^Chicken, (capons|cornish game hens|roasting|stewing)/i) },
  { reason: "variante de EE. UU.", test: matches(/^(Chicken|Turkey|Duck)\b.*(skin only|giblets and neck|, back, |rotisserie|fried, batter)/i) },
  { reason: "variante", test: matches(/^Alcoholic beverages?, wine, table, (red|white), /i) },
  { reason: "grasa sola", test: matches(/separable fat|seam fat only|external fat only/i) },
  { reason: "promedio de cortes", test: matches(/composite of/i) },
  { reason: "de EE. UU.", test: matches(US_LUNCHEON) },
  { reason: "de EE. UU.", test: (food) => US_ONLY.some((p) => p.test(food.en)) },
];

/**
 * Variantes que no cambian los macros (o casi): el grado de la carne, el recorte de grasa, con o sin sal, enriquecido
 * o no, y el tipo de almíbar o de leche. De cada familia queda una, la primera de `PREFERRED` que aparezca.
 */
const VARIANT_PARTS: readonly RegExp[] = [
  /, (all grades|choice|select|prime)\b/g,
  /, trimmed to (0|1\/8|1\/4|1\/2)" fat/g,
  /, (with|without)( added)? salt( added)?/g,
  /, (un)?enriched/g,
  /, (not )?fortified/g,
  /, (no salt added|low sodium|reduced sodium)/g,
  /, (extra heavy|heavy|light|extra light) syrup( pack)?|, (juice|water) pack/g,
  /, prepared with (whole|reduced fat \(2%\)|2%|1%|lowfat \(1%\)|nonfat|skim|fat free) milk/g,
  /, regular pack|, (drained solids|solids and liquids)(, rinsed with tap water)?/g,
];

/**
 * Cuál se queda de cada familia: lo más común acá (todas las calidades, sin sal agregada, almíbar pesado, leche
 * entera y, en lata, escurrido). Cada patrón pesa más que todos los que siguen juntos.
 */
const PREFERRED: readonly RegExp[] = [
  /, all grades\b/,
  /, choice\b/,
  /, without( added)? salt/,
  /, enriched/,
  /, heavy syrup/,
  /, prepared with whole milk/,
  /, drained solids(?!, rinsed)/,
  /, trimmed to 1\/8" fat/,
  /, trimmed to 0" fat/,
];

export function variantKey(en: string): string {
  return VARIANT_PARTS.reduce((key, part) => key.replace(part, ""), en);
}

function preference(en: string): number {
  return PREFERRED.reduce((score, pattern, i) => (pattern.test(en) ? score + 2 ** (PREFERRED.length - i) : score), 0);
}

export type Dropped = { fdcId: number; en: string; reason: string };

/** Separa lo que pasa a traducir de lo que sale, con el motivo. Determinista: el mismo CSV da la misma lista. */
export function curateUsda(foods: readonly UsdaRawFood[]): { kept: UsdaRawFood[]; dropped: Dropped[] } {
  const dropped: Dropped[] = [];
  const families = new Map<string, UsdaRawFood>();
  for (const food of [...foods].sort((a, b) => a.fdcId - b.fdcId)) {
    const reason =
      USDA_EXCLUDED_CATEGORIES.get(food.category) ?? USDA_RULES.find((rule) => rule.test(food))?.reason ?? rangeProblem(food);
    if (reason) {
      dropped.push({ fdcId: food.fdcId, en: food.en, reason });
      continue;
    }
    const key = variantKey(food.en);
    const current = families.get(key);
    if (!current) {
      families.set(key, food);
    } else if (preference(food.en) > preference(current.en)) {
      dropped.push({ fdcId: current.fdcId, en: current.en, reason: "variante" });
      families.set(key, food);
    } else {
      dropped.push({ fdcId: food.fdcId, en: food.en, reason: "variante" });
    }
  }
  const kept = [...families.values()].sort((a, b) => a.fdcId - b.fdcId);
  return { kept, dropped: dropped.sort((a, b) => a.fdcId - b.fdcId) };
}

/** Fuera de los rangos de la app (`assertValid`): por ejemplo, las grasas puras de 902 kcal. */
function rangeProblem(food: UsdaRawFood): string | null {
  try {
    assertValid({ name: food.en, ...food });
    return null;
  } catch {
    return "fuera de rango";
  }
}
