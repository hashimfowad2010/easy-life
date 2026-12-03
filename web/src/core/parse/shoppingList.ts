// On-device `list_normalize` and the bilingual grocery dictionary. Ports of ShoppingListParser.kt and GroceryDictionary.kt.
import type { ListItemResult, ListNormalizeResult } from '../ai/schemas'
import { editDistance, escapeRe } from './textTools'

export interface GroceryItem {
  key: string
  nameEn: string
  nameUr: string
  category: string
  aliases: string[]
  countUnit: string | null
}

function item(key: string, en: string, ur: string, cat: string, aliases: string[], countUnit: string | null = null): GroceryItem {
  return { key, nameEn: en, nameUr: ur, category: cat, aliases: [...aliases, en.toLowerCase(), ur], countUnit }
}

export const GROCERY_ITEMS: GroceryItem[] = [
  item('sugar', 'Sugar', 'چینی', 'staples', ['cheeni', 'chini', 'cheenee', 'shakar', 'شکر']),
  item('flour', 'Flour (atta)', 'آٹا', 'staples', ['aata', 'atta', 'ata', 'wheat flour', 'chakki atta']),
  item('rice', 'Rice', 'چاول', 'staples', ['chawal', 'chaawal', 'chawel', 'basmati', 'sela', 'rice']),
  item('lentils_masoor', 'Red lentils (masoor)', 'مسور کی دال', 'staples', ['masoor', 'masoor daal', 'masoor dal', 'masur', 'red lentils']),
  item('lentils_moong', 'Moong lentils', 'مونگ کی دال', 'staples', ['moong', 'moong daal', 'mung', 'moong dal']),
  item('lentils_mash', 'Mash lentils', 'ماش کی دال', 'staples', ['mash', 'mash daal', 'maash', 'urad']),
  item('lentils_chana', 'Chana daal', 'چنے کی دال', 'staples', ['chana daal', 'chana dal', 'chanay ki daal']),
  item('lentils', 'Lentils (daal)', 'دال', 'staples', ['daal', 'dal', 'dall']),
  item('chickpeas', 'Chickpeas', 'چنے', 'staples', ['chanay', 'chanay', 'kabuli chana', 'safaid chanay', 'chickpea']),
  item('cooking_oil', 'Cooking oil', 'کوکنگ آئل', 'staples', ['oil', 'tel', 'cooking oil', 'تیل', 'canola', 'sunflower oil']),
  item('ghee', 'Ghee', 'گھی', 'staples', ['ghee', 'banaspati', 'desi ghee', 'ghi']),
  item('salt', 'Salt', 'نمک', 'staples', ['namak', 'salt']),
  item('tea', 'Tea leaves', 'چائے کی پتی', 'staples', ['chai', 'chai patti', 'chaye', 'chaye ki patti', 'patti', 'پتی', 'tea']),
  item('red_chilli', 'Red chilli powder', 'لال مرچ', 'staples', ['lal mirch', 'laal mirch', 'red chilli', 'chilli powder']),
  item('turmeric', 'Turmeric', 'ہلدی', 'staples', ['haldi', 'haldee']),
  item('cumin', 'Cumin', 'زیرہ', 'staples', ['zeera', 'jeera', 'zeerah']),
  item('garam_masala', 'Garam masala', 'گرم مصالحہ', 'staples', ['garam masala', 'masala', 'مصالحہ']),
  item('gram_flour', 'Gram flour (besan)', 'بیسن', 'staples', ['besan', 'baisan']),
  item('maida', 'Maida', 'میدہ', 'staples', ['maida', 'maidah', 'white flour']),
  item('semolina', 'Semolina (suji)', 'سوجی', 'staples', ['suji', 'sooji']),
  item('vermicelli', 'Vermicelli', 'سویاں', 'staples', ['sewaiyan', 'sawaiyan', 'seviyan']),
  item('bread', 'Bread', 'ڈبل روٹی', 'staples', ['double roti', 'dabal roti', 'bread', 'roti']),
  item('rusk', 'Rusk', 'پاپے', 'snacks', ['rusk', 'papay', 'paape']),
  item('biscuits', 'Biscuits', 'بسکٹ', 'snacks', ['biscuit', 'biscuits', 'biskut']),
  item('noodles', 'Noodles', 'نوڈلز', 'staples', ['noodles', 'maggi', 'noodle']),
  item('honey', 'Honey', 'شہد', 'staples', ['shehad', 'shahad', 'honey']),
  item('vinegar', 'Vinegar', 'سرکہ', 'staples', ['sirka', 'vinegar']),
  item('ketchup', 'Ketchup', 'کیچپ', 'staples', ['ketchup', 'sauce', 'chutney']),
  item('milk', 'Milk', 'دودھ', 'dairy', ['doodh', 'dudh', 'milk', 'olpers', 'milkpak', 'nesvita'], 'packet'),
  item('yogurt', 'Yogurt (dahi)', 'دہی', 'dairy', ['dahi', 'dahee', 'yoghurt', 'yogurt', 'curd']),
  item('butter', 'Butter', 'مکھن', 'dairy', ['makhan', 'makkhan', 'butter']),
  item('cheese', 'Cheese', 'پنیر', 'dairy', ['cheese', 'paneer']),
  item('cream', 'Cream', 'کریم', 'dairy', ['cream', 'malai', 'ملائی']),
  item('eggs', 'Eggs', 'انڈے', 'dairy', ['anday', 'anda', 'andey', 'ande', 'egg', 'eggs', 'انڈا'], 'piece'),
  item('potato', 'Potatoes', 'آلو', 'produce', ['aloo', 'alu', 'aaloo', 'potato', 'potatoes']),
  item('onion', 'Onions', 'پیاز', 'produce', ['piyaz', 'pyaz', 'piaz', 'onion', 'onions']),
  item('tomato', 'Tomatoes', 'ٹماٹر', 'produce', ['tamatar', 'timatar', 'tomato', 'tomatoes']),
  item('garlic', 'Garlic', 'لہسن', 'produce', ['lehsan', 'lahsan', 'lehson', 'garlic']),
  item('ginger', 'Ginger', 'ادرک', 'produce', ['adrak', 'adrakh', 'ginger']),
  item('green_chilli', 'Green chillies', 'ہری مرچ', 'produce', ['hari mirch', 'harri mirch', 'green chilli', 'green chillies']),
  item('lemon', 'Lemons', 'لیموں', 'produce', ['lemon', 'lemons', 'nimbu', 'leemu'], 'piece'),
  item('coriander', 'Fresh coriander', 'ہرا دھنیا', 'produce', ['dhania', 'dhaniya', 'hara dhania', 'coriander']),
  item('mint', 'Mint', 'پودینہ', 'produce', ['podina', 'pudina', 'mint']),
  item('spinach', 'Spinach', 'پالک', 'produce', ['palak', 'spinach']),
  item('cauliflower', 'Cauliflower', 'پھول گوبھی', 'produce', ['gobi', 'phool gobi', 'gobhi', 'cauliflower']),
  item('cabbage', 'Cabbage', 'بند گوبھی', 'produce', ['band gobi', 'cabbage']),
  item('peas', 'Peas', 'مٹر', 'produce', ['matar', 'mattar', 'peas']),
  item('carrot', 'Carrots', 'گاجر', 'produce', ['gajar', 'gajjar', 'carrot', 'carrots']),
  item('cucumber', 'Cucumber', 'کھیرا', 'produce', ['kheera', 'khira', 'cucumber']),
  item('okra', 'Okra (bhindi)', 'بھنڈی', 'produce', ['bhindi', 'bhindee', 'okra', 'lady finger']),
  item('banana', 'Bananas', 'کیلے', 'produce', ['kela', 'kelay', 'kele', 'banana', 'bananas'], 'dozen'),
  item('apple', 'Apples', 'سیب', 'produce', ['saib', 'seb', 'apple', 'apples']),
  item('mango', 'Mangoes', 'آم', 'produce', ['aam', 'mango', 'mangoes']),
  item('orange', 'Oranges (kinnow)', 'کینو', 'produce', ['kinno', 'kinnow', 'malta', 'orange', 'oranges'], 'dozen'),
  item('guava', 'Guava', 'امرود', 'produce', ['amrood', 'amrud', 'guava']),
  item('chicken', 'Chicken', 'مرغی', 'meat', ['murghi', 'murgi', 'chicken', 'chikan']),
  item('beef', 'Beef', 'گائے کا گوشت', 'meat', ['beef', 'bara gosht', 'gosht', 'گوشت']),
  item('mutton', 'Mutton', 'بکرے کا گوشت', 'meat', ['mutton', 'bakra', 'chota gosht']),
  item('fish', 'Fish', 'مچھلی', 'meat', ['machli', 'machhli', 'fish']),
  item('detergent', 'Washing powder', 'سرف', 'household', ['surf', 'sarf', 'washing powder', 'detergent', 'ariel', 'surf excel', 'bonus']),
  item('soap', 'Soap', 'صابن', 'personal_care', ['sabun', 'saban', 'soap', 'lux', 'safeguard', 'lifebuoy']),
  item('dishwash', 'Dishwash', 'برتن دھونے کا صابن', 'household', ['dishwash', 'bartan soap', 'max', 'lemon max']),
  item('tissue', 'Tissues', 'ٹشو', 'household', ['tissue', 'tissues', 'tissue paper']),
  item('toilet_cleaner', 'Toilet cleaner', 'ٹوائلٹ کلینر', 'household', ['harpic', 'toilet cleaner']),
  item('bleach', 'Bleach', 'بلیچ', 'household', ['bleach', 'clorox']),
  item('matches', 'Matches', 'ماچس', 'household', ['machis', 'maachis', 'matches']),
  item('garbage_bags', 'Garbage bags', 'کچرے کے تھیلے', 'household', ['garbage bags', 'shopper', 'shoppers']),
  item('shampoo', 'Shampoo', 'شیمپو', 'personal_care', ['shampoo', 'sunsilk', 'head and shoulders']),
  item('toothpaste', 'Toothpaste', 'ٹوتھ پیسٹ', 'personal_care', ['toothpaste', 'colgate', 'manjan', 'sensodyne']),
  item('toothbrush', 'Toothbrush', 'ٹوتھ برش', 'personal_care', ['toothbrush', 'brush']),
  item('diapers', 'Diapers', 'پیمپر', 'personal_care', ['pampers', 'diaper', 'diapers']),
  item('water', 'Drinking water', 'پینے کا پانی', 'beverages', ['pani', 'paani', 'mineral water', 'water', 'nestle water', 'aquafina']),
  item('cold_drink', 'Cold drink', 'کولڈ ڈرنک', 'beverages', ['cold drink', 'coke', 'pepsi', 'sprite', '7up', 'dew', 'fanta']),
  item('juice', 'Juice', 'جوس', 'beverages', ['juice', 'jus', 'nestle juice']),
  item('chips', 'Chips', 'چپس', 'snacks', ['chips', 'lays', 'kurkure']),
  item('chocolate', 'Chocolate', 'چاکلیٹ', 'snacks', ['chocolate', 'dairy milk', 'kitkat']),
]

export const BRANDS: Record<string, string> = {
  dalda: 'cooking_oil', habib: 'cooking_oil', sufi: 'cooking_oil', eva: 'cooking_oil', mezan: 'cooking_oil',
  seasons: 'cooking_oil', kisan: 'ghee', tapal: 'tea', lipton: 'tea', supreme: 'tea', vital: 'tea',
  olpers: 'milk', milkpak: 'milk', nurpur: 'butter', shan: 'garam_masala', national: 'garam_masala',
  ariel: 'detergent', bonus: 'detergent', lux: 'soap', safeguard: 'soap', lifebuoy: 'soap',
  colgate: 'toothpaste', harpic: 'toilet_cleaner', pampers: 'diapers', lays: 'chips', nestle: 'milk',
  guard: 'rice', falak: 'rice', kolson: 'noodles', maggi: 'noodles', 'peek freans': 'biscuits', lu: 'biscuits',
}

const byKeyMap = new Map(GROCERY_ITEMS.map((i) => [i.key, i]))
export const groceryByKey = (key: string) => byKeyMap.get(key) ?? null

/** All (alias, item) pairs, longest alias first so "masoor daal" beats "daal" (stable for equal lengths). */
const aliasIndex: [string, GroceryItem][] = GROCERY_ITEMS.flatMap((it) => it.aliases.map((a) => [a.toLowerCase(), it] as [string, GroceryItem]))
  .map((x, i) => [x, i] as const)
  .sort((a, b) => b[0][0].length - a[0][0].length || a[1] - b[1])
  .map((x) => x[0])

const aliasRes = new Map(aliasIndex.map(([a]) => [a, new RegExp(`(?<![\\p{L}])${escapeRe(a)}(?![\\p{L}])`, 'u')]))
const brandRes = Object.keys(BRANDS).map((b) => [b, new RegExp(`(?<![a-z])${escapeRe(b)}(?![a-z])`)] as const)

const splitter = /[,\n;،۔+]|\s+(?:aur|and|اور|or)\s+/i

const numberWords: Record<string, number> = {
  aik: 1, ek: 1, one: 1, a: 1, an: 1, 'ایک': 1,
  do: 2, two: 2, 'دو': 2,
  teen: 3, three: 3, 'تین': 3,
  char: 4, chaar: 4, four: 4, 'چار': 4,
  panch: 5, paanch: 5, five: 5, 'پانچ': 5,
  chay: 6, chhe: 6, che: 6, six: 6, 'چھ': 6,
  saat: 7, seven: 7, 'سات': 7,
  aath: 8, eight: 8, 'آٹھ': 8,
  nau: 9, nine: 9, 'نو': 9,
  das: 10, ten: 10, 'دس': 10,
  barah: 12, twelve: 12, 'بارہ': 12,
  aadha: 0.5, adha: 0.5, half: 0.5, 'آدھا': 0.5, 'آدھی': 0.5,
  derh: 1.5, dairh: 1.5, 'ڈیڑھ': 1.5,
  dhai: 2.5, dhaai: 2.5, 'ڈھائی': 2.5,
  sawa: 1.25, 'سوا': 1.25,
}

const unitWords: [RegExp, string][] = [
  [/^(?:kg|kgs|kilo|kilos|kilogram|kilograms|کلو)$/, 'kg'],
  [/^(?:g|gm|gms|gram|grams|grm|گرام)$/, 'g'],
  [/^(?:l|ltr|ltrs|litre|litres|liter|liters|لیٹر)$/, 'l'],
  [/^(?:ml|mls)$/, 'ml'],
  [/^(?:dozen|darjan|darjen|dz|dzn|درجن)$/, 'dozen'],
  [/^(?:pc|pcs|piece|pieces|adad|عدد|nag)$/, 'piece'],
  [/^(?:packet|packets|pack|packs|pkt|paket|پیکٹ|dabba|dabbe|box|bottle|bottles|botal|bag|bags|tin|carton)$/, 'packet'],
  [/^(?:pao|paao|paav|پاؤ)$/, 'pao'],
]

export function unitOf(word: string): string | null {
  const w = word.toLowerCase().replace(/^[.,]+|[.,]+$/g, '')
  return unitWords.find(([re]) => re.test(w))?.[1] ?? null
}

export function parseShoppingList(text: string): ListNormalizeResult {
  const segments = text.split(splitter).map((s) => (s ?? '').trim()).filter((s) => s !== '')
  const items = segments.map(parseSegment).filter((x): x is ListItemResult => x != null)
  const recognized = items.filter((i) => i.recognized).length
  return { items, confidence: items.length === 0 ? 0 : 0.5 + (0.45 * recognized) / items.length }
}

const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w)

export function parseSegment(segment: string): ListItemResult | null {
  let rest = ' ' + segment.toLowerCase().replace(/(\d)([a-z؀-ۿ])/g, '$1 $2') + ' '
  let qty: number | null = null
  let unit: string | null = null
  const m = /(?<![\w.])(\d+(?:\.\d+)?|½|¼)(?![\w.])/.exec(rest)
  if (m) {
    qty = m[0] === '½' ? 0.5 : m[0] === '¼' ? 0.25 : Number(m[0])
    rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length)
  }
  const tokens = rest.split(/\s+/).filter((t) => t.trim() !== '')
  const remaining: string[] = []
  for (const t of tokens) {
    const u = unitOf(t)
    if (u != null && unit == null) unit = u
    else if (qty == null && t in numberWords && !(t === 'a' || t === 'an')) qty = numberWords[t]
    else if (qty == null && (t === 'a' || t === 'an')) qty = 1
    else remaining.push(t)
  }
  if (unit === 'pao') {
    qty = (qty ?? 1) * 0.25
    unit = 'kg'
  }
  const name = remaining.join(' ').trim().replace(/^[-:.]+|[-:.]+$/g, '')
  if (name.trim() === '') return null
  const brandEntry = brandRes.find(([, re]) => re.test(name))
  const match = findItem(name) ?? (brandEntry ? groceryByKey(BRANDS[brandEntry[0]]) : null)
  const brand = brandEntry ? cap(brandEntry[0]) : null
  if (!match) {
    return {
      nameEn: name.split(' ').map(cap).join(' '),
      nameUr: name,
      itemKey: name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, ''),
      qty: qty ?? 1,
      unit,
      brandPref: brand,
      category: 'other',
      rawText: segment,
      recognized: false,
    }
  }
  return {
    nameEn: match.nameEn,
    nameUr: match.nameUr,
    itemKey: match.key,
    qty: qty ?? 1,
    unit: unit ?? (qty != null ? match.countUnit : null),
    brandPref: brand,
    category: match.category,
    rawText: segment,
    recognized: true,
  }
}

function findItem(name: string): GroceryItem | null {
  const padded = ` ${name} `
  for (const [alias, it] of aliasIndex) if (aliasRes.get(alias)!.test(padded)) return it
  const words = name.split(' ').filter((w) => w.length >= 4)
  for (const [alias, it] of aliasIndex) {
    if (alias.length < 4 || alias.includes(' ')) continue
    if (words.some((w) => editDistance(w, alias) <= 1)) return it
  }
  return null
}
