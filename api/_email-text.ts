/**
 * Order email wording in English, Telugu and Hindi (simple everyday words).
 * Shop and item names are kept as the shops typed them; numbers stay as digits.
 * Files starting with "_" in /api are not web addresses on Vercel.
 */
export type EmailLang = 'en' | 'te' | 'hi';

export const emailLang = (x: string | null | undefined): EmailLang => (x === 'te' || x === 'hi' ? x : 'en');

const UNITS: Record<'te' | 'hi', Record<string, [string, string]>> = {
  te: {
    piece: ['ముక్క', 'ముక్కలు'], pack: ['ప్యాక్', 'ప్యాక్‌లు'], packet: ['ప్యాకెట్', 'ప్యాకెట్లు'], pouch: ['పౌచ్', 'పౌచ్‌లు'],
    box: ['బాక్స్', 'బాక్సులు'], bottle: ['సీసా', 'సీసాలు'], bag: ['బస్తా', 'బస్తాలు'], carton: ['కార్టన్', 'కార్టన్లు'],
    crate: ['క్రేట్', 'క్రేట్లు'], can: ['డబ్బా', 'డబ్బాలు'], tin: ['టిన్', 'టిన్లు'], jar: ['జార్', 'జార్లు'],
    loaf: ['బ్రెడ్', 'బ్రెడ్లు'], strip: ['స్ట్రిప్', 'స్ట్రిప్‌లు'], dozen: ['డజను', 'డజన్లు'], kg: ['కిలో', 'కిలోలు'],
    g: ['గ్రాము', 'గ్రాములు'], litre: ['లీటరు', 'లీటర్లు'], ml: ['మి.లీ.', 'మి.లీ.'],
  },
  hi: {
    piece: ['पीस', 'पीस'], pack: ['पैक', 'पैक'], packet: ['पैकेट', 'पैकेट'], pouch: ['पाउच', 'पाउच'],
    box: ['बॉक्स', 'बॉक्स'], bottle: ['बोतल', 'बोतलें'], bag: ['बोरी', 'बोरियां'], carton: ['कार्टन', 'कार्टन'],
    crate: ['क्रेट', 'क्रेट'], can: ['डिब्बा', 'डिब्बे'], tin: ['टिन', 'टिन'], jar: ['जार', 'जार'],
    loaf: ['ब्रेड', 'ब्रेड'], strip: ['पत्ता', 'पत्ते'], dozen: ['दर्जन', 'दर्जन'], kg: ['किलो', 'किलो'],
    g: ['ग्राम', 'ग्राम'], litre: ['लीटर', 'लीटर'], ml: ['मि.ली.', 'मि.ली.'],
  },
};

/** "3 packs" / "3 ప్యాక్‌లు" / "3 पैक". */
export function qtyIn(lang: EmailLang, n: number | null, unit: string | null): string {
  const count = Number(n);
  const u = (unit ?? '').trim();
  if (!u) return String(count);
  if (lang !== 'en') {
    const word = UNITS[lang][u.toLowerCase()];
    if (word) return `${count} ${word[count === 1 ? 0 : 1]}`;
    return `${count} ${u}`;
  }
  if (count === 1 || /^(kg|g|l|ml|m|cm)$/i.test(u) || /s$/i.test(u) || /\d/.test(u)) return `${count} ${u}`;
  if (/(x|ch|sh)$/i.test(u)) return `${count} ${u}es`;
  return `${count} ${u}s`;
}

export function unitIn(lang: EmailLang, unit: string): string {
  return lang === 'en' ? unit : (UNITS[lang][unit.trim().toLowerCase()]?.[0] ?? unit);
}

type V = Record<string, string>;
const fill = (s: string, v: V) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m));

const TEXT = {
  en: {
    order: 'order', swap: 'swap request',
    Item: 'Item', Quantity: 'Quantity', Price: 'Price', Total: 'Total', 'In exchange': 'In exchange', Buyer: 'Buyer', Seller: 'Seller',
    priceLine: '{price} per {unit}', totalLine: '{total} (paid in person at pickup)', exchangeLine: '{item} — {qty} (no money)',
    'Pickup code': 'Pickup code', codeHint: 'Tell this code to the seller when you collect.', open: 'Open My Deals',
    footer: 'You get this email because your shop has a deal on StockLoop. Payment happens in person at pickup.',
    placedBuyerSubject: 'Your {noun} is placed – waiting for {seller}',
    placedBuyer1: 'We received your {noun}: {what}.', placedBuyer2: '{seller} will accept or decline it. We’ll email you as soon as they do.',
    placedSellerSubject: 'New {noun} from {buyer}',
    placedSeller1: '{buyer} sent you a {noun}: {what}.', placedSeller2: 'Open My Deals to accept or decline it.',
    acceptedBuyerSubject: '{seller} accepted your {noun} – ready for pickup',
    acceptedBuyer1: '{what} is now kept for you.', sellerLine: 'Seller: {seller}', addressLine: 'Pickup address: {address}',
    acceptedBuyer2: 'Call the seller to fix a pickup time, and tell them your pickup code when you collect.',
    acceptedSellerSubject: 'You accepted {buyer}’s {noun}',
    acceptedSeller1: '{what} is kept for {buyer}.', acceptedSeller2: 'At pickup, ask the buyer for their 4-digit pickup code and enter it in My Deals to finish.',
    declinedBuyerSubject: '{seller} declined your {noun}',
    declinedBuyer1: 'Your {noun} was declined: {what}. Nothing was charged.', tryAnother: 'Try another store in Find Stock.',
    declinedSellerSubject: 'You declined {buyer}’s {noun}', declinedSeller1: 'You declined: {what}. The stock stays in your listing.',
    cancelledSubject: '{Noun} cancelled: {item}',
    youCancelled: 'You cancelled your {noun}: {what}.', theyCancelledYours: '{who} cancelled your {noun}: {what}.',
    nothingCharged: 'Nothing was charged.',
    buyerCancelled: '{who} cancelled their {noun}: {what}.', youCancelledTheirs: 'You cancelled {buyer}’s {noun}: {what}.',
    stockBack: 'The stock is available again in your listing.',
    doneBuyerSubject: 'Completed: {item} from {seller}', doneBuyer1: 'You collected {what}. Thank you for using StockLoop.',
    doneSellerSubject: 'Completed: {item} to {buyer}', doneSeller1: '{buyer} collected {what}.', sale: 'Sale: {total}.',
  },
  te: {
    order: 'ఆర్డర్', swap: 'మార్పిడి అభ్యర్థన',
    Item: 'సరుకు', Quantity: 'ఎంత', Price: 'ధర', Total: 'మొత్తం', 'In exchange': 'బదులుగా', Buyer: 'కొనేవారు', Seller: 'అమ్మేవారు',
    priceLine: 'ఒక్కో {unit} {price}', totalLine: '{total} (పికప్ దగ్గర నేరుగా ఇవ్వాలి)', exchangeLine: '{item} — {qty} (డబ్బు లేదు)',
    'Pickup code': 'పికప్ కోడ్', codeHint: 'తీసుకునేటప్పుడు ఈ కోడ్ అమ్మేవారికి చెప్పండి.', open: 'నా డీల్స్ తెరవండి',
    footer: 'మీ షాప్‌కు StockLoop లో డీల్ ఉన్నందున ఈ ఈమెయిల్ వచ్చింది. డబ్బు పికప్ దగ్గర నేరుగా ఇవ్వాలి.',
    placedBuyerSubject: 'మీ {noun} పంపాం – {seller} కోసం ఆగుతోంది',
    placedBuyer1: 'మీ {noun} అందింది: {what}.', placedBuyer2: '{seller} ఒప్పుకుంటారు లేదా వద్దంటారు. వారు చెప్పగానే మీకు ఈమెయిల్ పంపుతాం.',
    placedSellerSubject: '{buyer} నుండి కొత్త {noun}',
    placedSeller1: '{buyer} మీకు {noun} పంపారు: {what}.', placedSeller2: 'ఒప్పుకోవడానికి లేదా వద్దనడానికి నా డీల్స్ తెరవండి.',
    acceptedBuyerSubject: '{seller} మీ {noun} ఒప్పుకున్నారు – పికప్‌కు సిద్ధం',
    acceptedBuyer1: '{what} ఇప్పుడు మీ కోసం ఉంచారు.', sellerLine: 'అమ్మేవారు: {seller}', addressLine: 'పికప్ చిరునామా: {address}',
    acceptedBuyer2: 'పికప్ సమయం కోసం అమ్మేవారికి ఫోన్ చేయండి, తీసుకునేటప్పుడు మీ పికప్ కోడ్ చెప్పండి.',
    acceptedSellerSubject: 'మీరు {buyer} {noun} ఒప్పుకున్నారు',
    acceptedSeller1: '{what} {buyer} కోసం ఉంచారు.', acceptedSeller2: 'పికప్ దగ్గర కొనేవారి 4 అంకెల పికప్ కోడ్ అడిగి, నా డీల్స్‌లో రాసి పూర్తి చేయండి.',
    declinedBuyerSubject: '{seller} మీ {noun} వద్దన్నారు',
    declinedBuyer1: 'మీ {noun} వద్దన్నారు: {what}. డబ్బు ఏమీ తీసుకోలేదు.', tryAnother: 'స్టాక్ వెతకండిలో ఇంకో షాప్ చూడండి.',
    declinedSellerSubject: 'మీరు {buyer} {noun} వద్దన్నారు', declinedSeller1: 'మీరు వద్దన్నారు: {what}. స్టాక్ మీ లిస్టింగ్‌లోనే ఉంటుంది.',
    cancelledSubject: '{Noun} రద్దు అయింది: {item}',
    youCancelled: 'మీరు మీ {noun} రద్దు చేశారు: {what}.', theyCancelledYours: '{who} మీ {noun} రద్దు చేశారు: {what}.',
    nothingCharged: 'డబ్బు ఏమీ తీసుకోలేదు.',
    buyerCancelled: '{who} తమ {noun} రద్దు చేశారు: {what}.', youCancelledTheirs: 'మీరు {buyer} {noun} రద్దు చేశారు: {what}.',
    stockBack: 'స్టాక్ మళ్ళీ మీ లిస్టింగ్‌లో అందుబాటులో ఉంది.',
    doneBuyerSubject: 'పూర్తయింది: {seller} నుండి {item}', doneBuyer1: 'మీరు {what} తీసుకున్నారు. StockLoop వాడినందుకు ధన్యవాదాలు.',
    doneSellerSubject: 'పూర్తయింది: {buyer} కు {item}', doneSeller1: '{buyer} {what} తీసుకున్నారు.', sale: 'అమ్మకం: {total}.',
  },
  hi: {
    order: 'ऑर्डर', swap: 'अदला-बदली की मांग',
    Item: 'सामान', Quantity: 'मात्रा', Price: 'दाम', Total: 'कुल', 'In exchange': 'बदले में', Buyer: 'खरीदार', Seller: 'बेचने वाला',
    priceLine: 'प्रति {unit} {price}', totalLine: '{total} (पिकअप पर सीधे देने हैं)', exchangeLine: '{item} — {qty} (पैसे नहीं)',
    'Pickup code': 'पिकअप कोड', codeHint: 'लेते समय यह कोड बेचने वाले को बताएं।', open: 'मेरी डील्स खोलें',
    footer: 'आपकी दुकान की StockLoop पर डील है, इसलिए यह ईमेल आया। पैसे पिकअप पर सीधे दिए जाते हैं।',
    placedBuyerSubject: 'आपका {noun} भेज दिया – {seller} का इंतज़ार',
    placedBuyer1: 'आपका {noun} मिल गया: {what}।', placedBuyer2: '{seller} इसे मानेंगे या मना करेंगे। जैसे ही वे बताएंगे, हम आपको ईमेल करेंगे।',
    placedSellerSubject: '{buyer} से नया {noun}',
    placedSeller1: '{buyer} ने आपको {noun} भेजा: {what}।', placedSeller2: 'मानने या मना करने के लिए मेरी डील्स खोलें।',
    acceptedBuyerSubject: '{seller} ने आपका {noun} मान लिया – पिकअप के लिए तैयार',
    acceptedBuyer1: '{what} अब आपके लिए रखा है।', sellerLine: 'बेचने वाला: {seller}', addressLine: 'पिकअप का पता: {address}',
    acceptedBuyer2: 'पिकअप का समय तय करने के लिए बेचने वाले को फ़ोन करें, और लेते समय अपना पिकअप कोड बताएं।',
    acceptedSellerSubject: 'आपने {buyer} का {noun} मान लिया',
    acceptedSeller1: '{what} {buyer} के लिए रखा है।', acceptedSeller2: 'पिकअप पर खरीदार से 4 अंकों का पिकअप कोड पूछें और मेरी डील्स में लिखकर पूरा करें।',
    declinedBuyerSubject: '{seller} ने आपका {noun} मना कर दिया',
    declinedBuyer1: 'आपका {noun} मना हो गया: {what}। कोई पैसा नहीं लिया गया।', tryAnother: 'स्टॉक ढूंढें में दूसरी दुकान देखें।',
    declinedSellerSubject: 'आपने {buyer} का {noun} मना किया', declinedSeller1: 'आपने मना किया: {what}। स्टॉक आपकी लिस्टिंग में ही रहेगा।',
    cancelledSubject: '{Noun} रद्द: {item}',
    youCancelled: 'आपने अपना {noun} रद्द किया: {what}।', theyCancelledYours: '{who} ने आपका {noun} रद्द किया: {what}।',
    nothingCharged: 'कोई पैसा नहीं लिया गया।',
    buyerCancelled: '{who} ने अपना {noun} रद्द किया: {what}।', youCancelledTheirs: 'आपने {buyer} का {noun} रद्द किया: {what}।',
    stockBack: 'स्टॉक फिर से आपकी लिस्टिंग में उपलब्ध है।',
    doneBuyerSubject: 'पूरा हुआ: {seller} से {item}', doneBuyer1: 'आपने {what} ले लिया। StockLoop इस्तेमाल करने के लिए धन्यवाद।',
    doneSellerSubject: 'पूरा हुआ: {buyer} को {item}', doneSeller1: '{buyer} ने {what} ले लिया।', sale: 'बिक्री: {total}।',
  },
} satisfies Record<EmailLang, V>;

export type EmailKey = keyof (typeof TEXT)['en'];

/** The wording for one reader: tx('placedBuyer1', { what }) */
export function texts(lang: EmailLang) {
  const table: V = TEXT[lang];
  return (key: EmailKey, vars: V = {}) => fill(table[key] ?? TEXT.en[key], vars);
}
