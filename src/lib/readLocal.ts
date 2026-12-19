import { builtInTerms, mergeTerms, nameHas, type SearchIntent } from './searchTerms';

/**
 * Reads a spoken or typed stock request in the browser, without any AI:
 * quantity (digits or number words), unit, product words and an area name, in
 * English, Telugu and Hindi, including English product names said inside a
 * Telugu or Hindi sentence ("టేక్‌అవే బాక్సులు", "टेकअवे बॉक्स").
 *
 * `clear` says whether this is enough to search directly. Only when it is not
 * does the panel ask the server (one Gemini request at most).
 */

const NUMBERS: Record<string, number> = {
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  twentyfive: 25, thirty: 30, forty: 40, fifty: 50, hundred: 100, dozen: 12,
  // Telugu
  ఒకటి: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, అయిదు: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, తొమ్మిది: 9, పది: 10,
  పదకొండు: 11, పన్నెండు: 12, పదిహేను: 15, ఇరవై: 20, ఇరవైఐదు: 25, ముప్పై: 30, నలభై: 40, యాభై: 50, వంద: 100, డజను: 12,
  // Hindi
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, छे: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11,
  बारह: 12, पंद्रह: 15, बीस: 20, पच्चीस: 25, तीस: 30, चालीस: 40, पचास: 50, सौ: 100, दर्जन: 12,
  // Telugu and Hindi said in English letters
  okati: 1, rendu: 2, moodu: 3, nalugu: 4, aidu: 5, padi: 10, ek: 1, teen: 3, char: 4, panch: 5, das: 10, bees: 20,
};

/** Units, as StockLoop stores them. Only a unit right after the number counts as the unit. */
const UNITS: Record<string, string> = {
  pack: 'pack', packs: 'pack', packet: 'pack', packets: 'pack', pkt: 'pack', pouch: 'pack', pouches: 'pack',
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', g: 'g', gram: 'g', grams: 'g', gm: 'g',
  litre: 'litre', litres: 'litre', liter: 'litre', liters: 'litre', ltr: 'litre', l: 'litre', ml: 'ml',
  box: 'box', boxes: 'box', bag: 'bag', bags: 'bag', piece: 'piece', pieces: 'piece', pcs: 'piece', bottle: 'bottle',
  bottles: 'bottle', tin: 'tin', tins: 'tin', carton: 'carton', cartons: 'carton', dozen: 'dozen', loaf: 'loaf', loaves: 'loaf',
  // Telugu
  ప్యాక్: 'pack', ప్యాక్లు: 'pack', ప్యాక్స్: 'pack', ప్యాకులు: 'pack', ప్యాకెట్: 'pack', ప్యాకెట్లు: 'pack', ప్యాకెట్ల: 'pack',
  ప్యాకెట్స్: 'pack', కిలో: 'kg', కిలోలు: 'kg', కేజీ: 'kg', కేజీలు: 'kg', లీటర్: 'litre', లీటర్లు: 'litre', లీటరు: 'litre',
  బాటిల్: 'bottle', బాటిల్స్: 'bottle', బాటిళ్లు: 'bottle', సీసాలు: 'bottle', బాక్స్: 'box', బాక్సులు: 'box', బాక్సుల: 'box',
  బ్యాగ్: 'bag', బ్యాగులు: 'bag', బస్తాలు: 'bag', డజను: 'dozen',
  // Hindi
  पैक: 'pack', पैक्स: 'pack', पैकेट: 'pack', पैकेट्स: 'pack', किलो: 'kg', केजी: 'kg', लीटर: 'litre', बोतल: 'bottle',
  बोतलें: 'bottle', डिब्बे: 'box', डिब्बा: 'box', बॉक्स: 'box', बैग: 'bag', बोरी: 'bag', दर्जन: 'dozen',
};

/** Product words said in Telugu or Hindi script (native words and English names). */
const WORDS: Record<string, string> = {
  // Telugu: English product names as spoken
  టేక్అవే: 'takeaway', టేక్: 'take', అవే: 'away', టేకవే: 'takeaway', టేకావే: 'takeaway', బాక్సులు: 'boxes', బాక్స్: 'box', బాక్సు: 'box', బాక్సుల: 'boxes',
  బాక్సెస్: 'boxes', పేపర్: 'paper', కప్పులు: 'cups', కప్స్: 'cups', కప్: 'cup', ప్లేట్లు: 'plates', ప్లేట్స్: 'plates',
  స్ట్రాలు: 'straws', స్ట్రాస్: 'straws', క్యారీ: 'carry', బ్యాగులు: 'bags', బ్యాగ్స్: 'bags', ఫాయిల్: 'foil', ఫోయిల్: 'foil',
  అల్యూమినియం: 'aluminium', సోప్: 'soap', సోపులు: 'soap', పౌడర్: 'powder', కాఫీ: 'coffee', షుగర్: 'sugar', రైస్: 'rice',
  ఆయిల్: 'oil', సన్ఫ్లవర్: 'sunflower', మిల్క్: 'milk', బ్రెడ్: 'bread', ఎగ్స్: 'eggs', నాప్కిన్లు: 'napkins',
  నాప్కిన్స్: 'napkins', టిష్యూ: 'tissue', స్పూన్లు: 'spoons', స్పూన్స్: 'spoons', స్వీట్: 'sweet', కేక్: 'cake',
  కంటైనర్లు: 'containers', కంటైనర్స్: 'containers', ఫుడ్: 'food', డిస్పోజబుల్: 'disposable', ప్లాస్టిక్: 'plastic', గ్లాసులు: 'glasses',
  // Telugu: native words
  టీ: 'tea', పొడి: 'powder', సబ్బు: 'soap', సబ్బులు: 'soap', చక్కెర: 'sugar', పంచదార: 'sugar', బియ్యం: 'rice', నూనె: 'oil',
  పాలు: 'milk', గుడ్లు: 'eggs', అటుకులు: 'poha', రవ్వ: 'rava', పప్పు: 'dal', కందిపప్పు: 'toor dal', కంది: 'toor',
  గోధుమ: 'wheat', పిండి: 'flour', ఉప్పు: 'salt', కారం: 'chilli powder', పసుపు: 'turmeric',
  // Hindi: English product names as spoken
  टेकअवे: 'takeaway', टेक: 'take', अवे: 'away', बॉक्स: 'box', टेकवे: 'takeaway', बॉक्सेस: 'boxes', बक्से: 'boxes', पेपर: 'paper', कप: 'cups', प्लेट: 'plates',
  प्लेटें: 'plates', स्ट्रॉ: 'straws', कैरी: 'carry', फॉयल: 'foil', फ़ॉइल: 'foil', फॉइल: 'foil', एल्युमिनियम: 'aluminium',
  एल्यूमीनियम: 'aluminium', सोप: 'soap', पाउडर: 'powder', कॉफी: 'coffee', कॉफ़ी: 'coffee', शुगर: 'sugar', राइस: 'rice',
  ऑयल: 'oil', सनफ्लावर: 'sunflower', ब्रेड: 'bread', नैपकिन: 'napkins', टिशू: 'tissue', केक: 'cake', कंटेनर: 'containers',
  फूड: 'food', डिस्पोजेबल: 'disposable', प्लास्टिक: 'plastic',
  // Hindi: native words
  चाय: 'tea', पत्ती: 'powder', चायपत्ती: 'tea powder', साबुन: 'soap', चीनी: 'sugar', चावल: 'rice', तेल: 'oil', दूध: 'milk',
  अंडे: 'eggs', पोहा: 'poha', सूजी: 'rava', दाल: 'dal', अरहर: 'toor', तुअर: 'toor', आटा: 'atta', नमक: 'salt',
  मिर्च: 'chilli powder', हल्दी: 'turmeric', मिठाई: 'sweet', चम्मच: 'spoons', गिलास: 'glasses', कागज़: 'paper', कागज: 'paper',
  // Telugu and Hindi said in English letters
  biyyam: 'rice', nune: 'oil', chakkera: 'sugar', uppu: 'salt', pappu: 'dal', palu: 'milk', sabbu: 'soap', atukulu: 'poha',
  chawal: 'rice', chaval: 'rice', cheeni: 'sugar', chini: 'sugar', namak: 'salt', sabun: 'soap', doodh: 'milk', sooji: 'rava',
};

/** Words that carry no item meaning: "I need", "please", "నాకు ... కావాలి", "मुझे ... चाहिए". */
const FILLER = new Set(
  (
    'i we me my need needs want wants wanted please pls give get buy send some of the a an for urgent urgently today now rolls roll sheets nos units ' +
    'required require looking have has any is there available stock shop shops near nearby in at to and with can you do ' +
    'kavali kaavali naaku naku maaku kaali chahiye chaiye mujhe hume humein hamein ko ka ki ke aur hai ' +
    'నాకు మాకు కావాలి కావాలండి ఇవ్వండి ఇవ్వు ఉందా ఉన్నాయా కొన్ని దయచేసి అండి ఒక లో ' +
    'मुझे हमें चाहिए के का की को दे दीजिए दीजिये है क्या कुछ प्लीज और भैया में से'
  ).split(' '),
);

/** Area names said in Telugu or Hindi script. */
const AREA_WORDS: Record<string, string> = {
  గుంటూరు: 'guntur', गुंटूर: 'guntur', నరసరావుపేట: 'narasaraopet', नरसरावपेट: 'narasaraopet', మోతడక: 'mothadaka', मोथडका: 'mothadaka',
};

export interface AreaLike {
  id: string;
  name: string;
  name_en?: string;
}

export interface LocalRead extends SearchIntent {
  /** The quantity and unit were said (not defaults). */
  saidQuantity: boolean;
  saidUnit: boolean;
  /** A supported area named in the request, if any. */
  area: AreaLike | null;
  /** Words we could not read (for example an unknown Telugu or Hindi word). */
  unknown: string[];
}

const DIGITS: Record<string, string> = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9', '౦': '0', '౧': '1', '౨': '2', '౩': '3', '౪': '4', '౫': '5', '౬': '6', '౭': '7', '౮': '8', '౯': '9' };

const latin = (w: string) => /^[a-z0-9-]+$/.test(w);

/** Split into words: lowercase, no punctuation, no zero-width joiners, script digits as 0-9. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '')
    .replace(/[०-९౦-౯]/g, (d) => DIGITS[d])
    .replace(/(\d)([^\d\s.])/gu, '$1 $2') // "8packs" → "8 packs"
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
}

/** Read a request. `areas` are the supported areas, for "in Guntur" / "గుంటూరులో". */
export function readLocal(text: string, areas: AreaLike[] = []): LocalRead {
  let words = tokens(text);

  // An area name ("Guntur", "గుంటూరులో", "गुंटूर में").
  let area: AreaLike | null = null;
  words = words.filter((w) => {
    const base = w.replace(/లో$/, '');
    const key = AREA_WORDS[base] ?? base;
    const hit = areas.find((a) => [a.name, a.name_en ?? ''].some((n) => n && n.toLowerCase() === key));
    if (hit && !area) {
      area = hit;
      return false;
    }
    return !hit;
  });

  // Quantity: digits first, else a number word; the unit is the word right after it.
  let quantity = 1;
  let unit = '';
  let saidQuantity = false;
  let saidUnit = false;
  let at = words.findIndex((w) => /^\d{1,6}$/.test(w));
  if (at < 0) at = words.findIndex((w, i) => w in NUMBERS && (UNITS[words[i + 1]] !== undefined || i === 0 || w !== 'दो'));
  if (at >= 0) {
    const n = /^\d+$/.test(words[at]) ? Number(words[at]) : NUMBERS[words[at]];
    quantity = Math.max(1, Math.min(100000, n));
    saidQuantity = true;
    const next = words[at + 1];
    if (next && UNITS[next] && !(words[at] === 'dozen' || words[at] === 'డజను' || words[at] === 'दर्जन')) {
      unit = UNITS[next];
      saidUnit = true;
      words.splice(at, 2);
    } else {
      if (['dozen', 'డజను', 'दर्जन'].includes(words[at])) {
        unit = 'dozen';
        saidUnit = true;
        quantity = 1;
      }
      words.splice(at, 1);
    }
  }

  // Item words: translate script words, drop filler, keep what is left in order.
  const item: string[] = [];
  const unknown: string[] = [];
  for (const w of words) {
    if (FILLER.has(w)) continue;
    const en = WORDS[w];
    if (en) item.push(en);
    else if (latin(w) && !/^\d+$/.test(w)) item.push(w);
    else if (!/^\d+$/.test(w)) unknown.push(w);
  }
  const query = [...new Set(item.join(' ').split(' '))].join(' ').trim().slice(0, 80);
  return { query, quantity, unit, ...(query ? mergeTerms(query, {}) : { aliases: [], related: [] }), saidQuantity, saidUnit, area, unknown };
}

/**
 * Clear enough to search without AI: an item was read, no words were left
 * unread, and it is a product we know or one that is listed in this area.
 */
export function isClear(read: LocalRead, listingNames: string[]): boolean {
  if (!read.query || read.unknown.length) return false;
  if (builtInTerms(read.query).aliases.length || builtInTerms(read.query).related.length) return true;
  return listingNames.some((n) => nameHas(n, read.query));
}
