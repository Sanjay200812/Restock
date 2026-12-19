/**
 * An emoji for an item, from words in its name (English, and common Telugu and
 * Hindi words as shops type them). Used when the seller has not added a photo.
 * Longer, more specific words are listed before general ones.
 */
const RULES: [RegExp, string][] = [
  [/rice bran|sunflower|groundnut oil|mustard oil|coconut oil|\boil\b|నూనె|तेल/i, '🫙'],
  [/takeaway|take away|parcel box|food container|meal box|container/i, '🥡'],
  [/paper cup|plastic cup|glass(es)?\b|\bcups?\b|straw/i, '🥤'],
  [/paper plate|\bplates?\b|బఫే|पत्तल/i, '🍽️'],
  [/spoon|fork|cutlery/i, '🥄'],
  [/tissue|napkin/i, '🧻'],
  [/foil|cling|wrap/i, '🧻'],
  [/carry bag|cover|\bbags?\b|pouch/i, '🛍️'],
  [/\bbox(es)?\b|carton|డబ్బా|डिब्बा/i, '📦'],
  [/soap|సబ్బు|साबुन/i, '🧼'],
  [/shampoo|lotion|cream|face wash/i, '🧴'],
  [/toothpaste|toothbrush|brush/i, '🪥'],
  [/detergent|washing powder|surf|bleach|phenyl|floor clean|cleaner/i, '🧽'],
  [/broom|mop/i, '🧹'],
  [/tea|chai|టీ|चाय/i, '🍵'],
  [/coffee|కాఫీ|कॉफी/i, '☕'],
  [/milk|పాలు|दूध/i, '🥛'],
  [/juice|soft drink|cola|soda/i, '🧃'],
  [/water bottle|\bwater\b|నీళ్ళు|पानी/i, '💧'],
  [/curd|yogurt|పెరుగు|दही/i, '🥣'],
  [/butter|ghee|నెయ్యి|घी/i, '🧈'],
  [/cheese|paneer|पनीर/i, '🧀'],
  [/egg|గుడ్డు|अंडा/i, '🥚'],
  [/bread|bun|pav|బ్రెడ్|ब्रेड/i, '🍞'],
  [/cake|pastry/i, '🍰'],
  [/biscuit|cookie|బిస్కెట్|बिस्कुट/i, '🍪'],
  [/chips|namkeen|mixture/i, '🍟'],
  [/chocolate/i, '🍫'],
  [/sweet|laddu|mithai|candy|స్వీట్|मिठाई/i, '🍬'],
  [/rice|biyyam|బియ్యం|चावल/i, '🍚'],
  [/atta|wheat|maida|flour|rava|sooji|గోధుమ|आटा|गेहूं/i, '🌾'],
  [/dal|pulse|lentil|chana|gram|పప్పు|दाल/i, '🫘'],
  [/sugar|jaggery|బెల్లం|చక్కెర|चीनी|गुड़/i, '🍯'],
  [/salt|ఉప్పు|नमक/i, '🧂'],
  [/chilli|chili|mirchi|కారం|मिर्च/i, '🌶️'],
  [/turmeric|haldi|పసుపు|हल्दी/i, '🟡'],
  [/masala|spice|jeera|cumin|pepper|మసాలా|मसाला/i, '🧂'],
  [/onion|ఉల్లి|प्याज/i, '🧅'],
  [/potato|aloo|బంగాళ|आलू/i, '🥔'],
  [/tomato|టమాటా|टमाटर/i, '🍅'],
  [/garlic|వెల్లుల్లి|लहसुन/i, '🧄'],
  [/vegetable|sabzi|కూరగాయ|सब्जी/i, '🥬'],
  [/banana|అరటి|केला/i, '🍌'],
  [/apple|సేబు|सेब/i, '🍎'],
  [/mango|మామిడి|आम/i, '🥭'],
  [/fruit|పండ్లు|फल/i, '🍇'],
  [/noodle|pasta|maggi/i, '🍜'],
  [/chicken|meat|mutton|fish/i, '🍗'],
  [/pen\b|pencil|notebook|paper\b|stationery/i, '✏️'],
  [/battery|bulb|light/i, '💡'],
  [/gas|cylinder/i, '🔥'],
];

export function itemEmoji(name: string, fallback: string): string {
  for (const [re, emoji] of RULES) if (re.test(name)) return emoji;
  return fallback;
}
