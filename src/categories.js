// Merchant patterns, first match wins, tested against the lower-case merchant name and UPI id.
// Short words need a boundary: a bare /ola/ also matches "Motorola" and "Bholanath".
const K=[
 ['Card bill payment',/cred\.?club|cred club|credit card (bill|payment)|cc payment|billdesk.*card|autopay.*card/],
 ['Investments',/paytm ?money|groww|zerodha|upstox|kuvera|mutual fund|indian clearing|\bnach(?![a-z])|\bsip(?![a-z])|camsonline|kfintech|coin by/],
 ['Travel',/justwravel|make ?my ?trip|wanderers|hostel|zostel/],
 ['Shopping',/hennes|\bh ?(and|&) ?m\b|aditya birla|souvenir/],
 ['Subscriptions',/leetcode/],
 ['Health & fitness',/\bdsi\b/],
 ['Groceries',/dragon supe|7 ?eleven|supermarket/],
 ['Eating out',/\bpvr\b|devyani|cucin|lehvenda/],
 ['Bills & utilities',/challan|traffic police/],
 ['Cash withdrawal',/\batm(?![a-z])|wdl/],
 ['Food delivery',/swiggy(?! ?instamart)|zomato|eternal|eatsure|dominos|domino|pizza hut|kfc|mcdonald|burger king|subway|faasos|box8|behrouz|tenten|protein chef/],
 ['Groceries',/blinkit|instamart|zepto|bigbasket|bb ?now|dmart|amazon ?pay in grocery|grocery|jiomart|reliance fresh|more retail|nature.?s basket|milk|dairy|fresh/],
 ['Eating out',/restaurant|cafe|café|coffee|starbucks|\bchai(?!t)|\bbar |brew|kitchen|dhaba|bakery|sweets|hotel/],
 ['Travel',/uber|\bola(?![a-z])|olacabs|olamoney|rapido|indigo|air ?india|vistara|akasa|irctc|makemytrip|goibibo|cleartrip|ixigo|redbus|metro|fastag|parking|airport|railway/],
 ['Fuel',/petrol|fuel|hpcl|bpcl|indian oil|iocl|shell|nayara/],
 ['Subscriptions',/netflix|\bapple|spotify|youtube|google|prime video|hotstar|jiocinema|sony ?liv|zee5|icloud|microsoft|openai|anthropic|claude|linkedin|naukri|notion|github/],
 ['Bills & utilities',/airtel|jio|vodafone|\bvi\b|bsnl|electric|msedcl|bescom|tata power|adani|broadband|act fibernet|recharge|gas(?![a-z])|water bill|insurance|\blic(?![a-z])|licindia|policy/],
 ['Health & fitness',/chemist|pharma|medical|apollo|medplus|netmeds|1mg|hospital|clinic|diagnostic|\blabs?(?![a-z])|pathlab|labs(?![a-z])|\bcult(?![a-z])|cultfit|gym|fitness|decathlon|marathon|running|health/],
 ['Rent & home',/\brent|nobroker|housing|maintenance|society|urban ?company|furniture|ikea|pepperfry/],
 ['Shopping',/amazon|flipkart|myntra|ajio|nykaa|tata ?cliq|meesho|croma|reliance digital|whole truth|shop|store|mart|retail|lifestyle|zara|h&m|uniqlo|westside|pantaloons|decathlon/],
];
export const merchantCat=s=>K.find(([,re])=>re.test(s))?.[0];
