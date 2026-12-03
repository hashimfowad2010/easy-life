// Text that exists only on the website (browser-specific wording). Everything else comes from the app's own
// string tables (appStrings.ts, generated from core/i18n/*Strings.kt) so both say the same thing.
import { T } from './txt'

export const SWeb = {
  onDevice: T('Read on this device', 'اس ڈیوائس پر پڑھا گیا'),
  loading: T('Opening Easy Life…', 'آسان زندگی کھل رہی ہے…'),
  storageFailed: T(
    'This browser would not let Easy Life save data (private window or storage turned off). You can look around, but nothing will be kept.',
    'یہ براؤزر آسان زندگی کو ڈیٹا محفوظ کرنے نہیں دے رہا (پرائیویٹ ونڈو یا اسٹوریج بند)۔ آپ دیکھ سکتے ہیں، مگر کچھ محفوظ نہیں ہوگا۔',
  ),
  websiteNote: T(
    'This is the Easy Life website. It works like the app: your data stays in this browser, encrypted, and it works offline after the first visit.',
    'یہ آسان زندگی کی ویب سائٹ ہے۔ یہ ایپ کی طرح کام کرتی ہے: آپ کا ڈیٹا اسی براؤزر میں، خفیہ (encrypted) رہتا ہے، اور پہلی بار کے بعد انٹرنیٹ کے بغیر بھی چلتی ہے۔',
  ),
  installTitle: T('Install Easy Life', 'آسان زندگی انسٹال کریں'),
  installBody: T(
    'Add it to your home screen: it opens like an app, works offline, and appears in the Share menu so you can share bank messages and photos to it.',
    'اسے ہوم اسکرین پر لگائیں: یہ ایپ کی طرح کھلے گی، انٹرنیٹ کے بغیر چلے گی، اور شیئر مینو میں آئے گی تاکہ آپ بینک کے پیغامات اور تصویریں اسے بھیج سکیں۔',
  ),
  install: T('Install', 'انسٹال کریں'),
  iosInstall: T('On iPhone: tap Share, then "Add to Home Screen".', 'آئی فون پر: شیئر دبائیں، پھر "Add to Home Screen"۔'),
  updateReady: T('A new version is ready.', 'نیا ورژن تیار ہے۔'),
  reload: T('Reload', 'دوبارہ کھولیں'),
  offlineReady: T('Ready to work offline.', 'اب انٹرنیٹ کے بغیر بھی چلے گی۔'),
  androidApp: T('Get the Android app', 'اینڈرائیڈ ایپ حاصل کریں'),
  androidAppNote: T('The Android app can also read bank SMS automatically (optional).', 'اینڈرائیڈ ایپ بینک SMS خود بھی پڑھ سکتی ہے (اختیاری)۔'),
  // OCR in the browser
  ocrFirstTime: T(
    'The first scan downloads the reading engine (about 7 MB) from this website. After that it works offline. Your photo never leaves this device.',
    'پہلے اسکین پر پڑھنے والا انجن (تقریباً 7 MB) اسی ویب سائٹ سے ڈاؤن لوڈ ہوگا۔ اس کے بعد انٹرنیٹ کے بغیر چلے گا۔ آپ کی تصویر اس ڈیوائس سے باہر نہیں جاتی۔',
  ),
  ocrLoading: T('Preparing the reader…', 'پڑھنے والا انجن تیار ہو رہا ہے…'),
  ocrReading: T('Reading the photo on this device…', 'تصویر اسی ڈیوائس پر پڑھی جا رہی ہے…'),
  ocrFailed: T('Could not read the photo. Try a clearer photo, or type it in.', 'تصویر پڑھی نہیں جا سکی۔ صاف تصویر لیں یا خود لکھیں۔'),
  takePhoto: T('Take a photo', 'تصویر لیں'),
  choosePhoto: T('Choose a photo', 'تصویر منتخب کریں'),
  addPage: T('Add another page', 'اگلا صفحہ شامل کریں'),
  pages: T('%1$s page(s)', '%1$s صفحہ'),
  readNow: T('Read it', 'پڑھیں'),
  // translation in the browser
  translatorBrowser: T(
    "Translation uses your browser's built-in translator, on this device (Chrome on a computer has it).",
    'ترجمہ آپ کے براؤزر کے اپنے مترجم سے، اسی ڈیوائس پر ہوتا ہے (کمپیوٹر پر Chrome میں موجود ہے)۔',
  ),
  translatorMissing: T(
    "This browser has no built-in Urdu translator. Turn on Smart AI in Settings for a full translation, or use the key details and things to do below (worked out on this device).",
    'اس براؤزر میں اردو مترجم موجود نہیں۔ مکمل ترجمے کے لیے سیٹنگز میں سمارٹ AI آن کریں، یا نیچے اہم باتیں اور کرنے کے کام دیکھیں (اسی ڈیوائس پر نکالے گئے)۔',
  ),
  translatorDownloading: T('Downloading the translator to this device…', 'مترجم اس ڈیوائس پر ڈاؤن لوڈ ہو رہا ہے…'),
  speechCloudNote: T(
    "Speaking uses your browser's speech service. In Chrome, your voice may be sent to Google to turn it into text.",
    'بولنے کے لیے براؤزر کی آواز سروس استعمال ہوتی ہے۔ Chrome میں آپ کی آواز متن بنانے کے لیے Google کو جا سکتی ہے۔',
  ),
  // alerts on the web
  alertsWeb: T(
    'Websites cannot check in the background, so warnings and reminders appear when you open Easy Life (and as a notification if you allow it).',
    'ویب سائٹ پیچھے سے جانچ نہیں کر سکتی، اس لیے خبرداری اور یاد دہانیاں آسان زندگی کھولنے پر دکھائی دیتی ہیں (اور اجازت دیں تو نوٹیفکیشن بھی)۔',
  ),
  allowNotifications: T('Allow notifications', 'نوٹیفکیشن کی اجازت دیں'),
  notificationsOn: T('Notifications are on for this browser.', 'اس براؤزر میں نوٹیفکیشن آن ہیں۔'),
  notificationsBlocked: T('Notifications are blocked in this browser. Warnings still show on Today.', 'اس براؤزر میں نوٹیفکیشن بند ہیں۔ خبرداری پھر بھی "آج" پر دکھائی دے گی۔'),
  // budget lock on the web
  budgetLockWeb: T('Ask for screen lock before showing Budget', 'بجٹ دکھانے سے پہلے اسکرین لاک مانگیں'),
  budgetLockWebNote: T(
    "Uses this device's fingerprint, face or PIN through the browser, where supported.",
    'جہاں ممکن ہو، براؤزر کے ذریعے اس ڈیوائس کا فنگر پرنٹ، چہرہ یا PIN استعمال ہوتا ہے۔',
  ),
  lockUnsupported: T('This browser cannot use the screen lock.', 'یہ براؤزر اسکرین لاک استعمال نہیں کر سکتا۔'),
  // sharing in
  sharedTitle: T('Shared with Easy Life', 'آسان زندگی کو شیئر کیا گیا'),
  sharedBankAlert: T('This looks like a bank message.', 'یہ بینک کا پیغام لگتا ہے۔'),
  sharedOther: T('What should Easy Life do with this?', 'آسان زندگی اس کا کیا کرے؟'),
  sendToBudget: T('Add to Budget', 'بجٹ میں شامل کریں'),
  sendToUrdu: T('Read in Urdu Helper', 'اردو مددگار میں پڑھیں'),
  sendToShopping: T('Make a shopping list', 'خریداری کی فہرست بنائیں'),
  sendToScan: T('Scan this photo', 'یہ تصویر اسکین کریں'),
  // data
  exportFile: T('Download my data (JSON)', 'میرا ڈیٹا ڈاؤن لوڈ کریں (JSON)'),
  importBackup: T('Restore from a backup file', 'بیک اپ فائل سے واپس لائیں'),
  importBackupNote: T('Replaces the data in this browser with the file you choose.', 'اس براؤزر کا ڈیٹا آپ کی منتخب فائل سے بدل دیتا ہے۔'),
  importDone: T('Backup restored.', 'بیک اپ واپس آ گیا۔'),
  importBad: T('That file is not an Easy Life backup.', 'یہ آسان زندگی کی بیک اپ فائل نہیں ہے۔'),
  encryptedNote: T(
    'Stored only in this browser, encrypted with a key that cannot leave it. Clearing site data in the browser also deletes it.',
    'صرف اسی براؤزر میں محفوظ، ایسی چابی سے خفیہ جو باہر نہیں جا سکتی۔ براؤزر میں سائٹ کا ڈیٹا صاف کرنے سے یہ بھی مٹ جائے گا۔',
  ),
  smartAiNoFirebase: T(
    'Smart AI is not connected on this website yet. Everything else works on this device.',
    'اس ویب سائٹ پر سمارٹ AI ابھی منسلک نہیں۔ باقی سب کچھ اسی ڈیوائس پر چلتا ہے۔',
  ),
  communityOff: T(
    'Community prices are not connected on this website yet. Prices you type or read from receipts are kept on this device.',
    'اس ویب سائٹ پر کمیونٹی قیمتیں ابھی منسلک نہیں۔ آپ کی لکھی یا رسید سے پڑھی قیمتیں اسی ڈیوائس پر رہتی ہیں۔',
  ),
  pasteBodyWeb: T(
    'In your Messages app, long-press a bank or wallet SMS → Copy, then paste it here. You can paste several at once with an empty line between them. If you installed this website on an Android phone, you can also long-press the message → Share → Easy Life.',
    'اپنی میسجز ایپ میں بینک یا والٹ کا SMS دبا کر رکھیں ← کاپی، پھر یہاں چسپاں کریں۔ کئی پیغامات ایک ساتھ بھی، ہر ایک کے درمیان خالی لائن چھوڑ کر۔ اگر آپ نے یہ ویب سائٹ اینڈرائیڈ فون پر انسٹال کی ہے تو پیغام دبا کر رکھیں ← شیئر ← آسان زندگی بھی کر سکتے ہیں۔',
  ),
  selectMany: T('Select', 'منتخب کریں'),
  showMore: T('Show more', 'مزید دکھائیں'),
  readingPaper: T('Reading the paper on this device…', 'اس ڈیوائس پر کاغذ پڑھا جا رہا ہے…'),
  smartSummaryLockedWeb: T(
    'A short summary in simple Urdu comes with Smart AI. For now, this device found the dates, amounts and tasks below.',
    'آسان اردو میں مختصر خلاصہ سمارٹ AI کے ساتھ ملتا ہے۔ ابھی کے لیے اس ڈیوائس نے نیچے دی گئی تاریخیں، رقمیں اور کام نکالے ہیں۔',
  ),
  speechUnavailableWeb: T("Voice typing isn't available in this browser. You can type instead.", 'اس براؤزر میں آواز سے لکھنا دستیاب نہیں۔ آپ لکھ سکتے ہیں۔'),
  micBlocked: T(
    "The microphone is blocked for this website. Allow it in the browser's site settings, or type instead.",
    'اس ویب سائٹ کے لیے مائیکروفون بند ہے۔ براؤزر کی سائٹ سیٹنگز میں اجازت دیں، یا لکھ دیں۔',
  ),
  tapToSpeak: T('Tap to speak', 'بولنے کے لیے دبائیں'),
  tapToStop: T('Tap to stop', 'روکنے کے لیے دبائیں'),
  readAnother: T('Read another paper', 'دوسرا کاغذ پڑھیں'),
  offlinePricesWeb: T('Showing prices saved on this device.', 'اس ڈیوائس پر محفوظ قیمتیں دکھائی جا رہی ہیں۔'),
  reviewUnknownSmsWeb: T("A bank message this device couldn't read", 'بینک پیغام جو یہ ڈیوائس نہیں پڑھ سکی'),
  keepRawWeb: T('Keep bank message text (encrypted, on this device)', 'بینک پیغام کا متن رکھیں (خفیہ، اسی ڈیوائس پر)'),
  smartAiOffNow: T('Smart AI is switched off for this website right now. Everything runs on this device.', 'سمارٹ AI اس وقت ویب سائٹ کے لیے بند ہے۔ سب کچھ اسی ڈیوائس پر چلتا ہے۔'),
  consentNoWeb: T('No, keep on this device', 'نہیں، صرف اسی ڈیوائس پر'),
  pasteFromClipboard: T('Paste from clipboard', 'کلپ بورڈ سے چسپاں کریں'),
  openFile: T('Choose a CSV file', 'CSV فائل منتخب کریں'),
  printPdf: T('Print / Save as PDF', 'پرنٹ / PDF میں محفوظ کریں'),
  copiedLink: T('Copied to clipboard', 'کلپ بورڈ پر کاپی ہو گیا'),
  notFound: T('This page does not exist.', 'یہ صفحہ موجود نہیں۔'),
  goToday: T('Go to Today', '"آج" پر جائیں'),
  // The app's wording says "this phone"; on the website the data lives in this browser on any device.
  privacyPromise: T(
    'Your bills, readings and money data stay in this browser on this device, locked with encryption.',
    'آپ کے بل، ریڈنگ اور پیسوں کا ڈیٹا اسی ڈیوائس کے اسی براؤزر میں، خفیہ (encrypted) رہتا ہے۔',
  ),
  privacyStays: [
    T('Your data stays in this browser', 'آپ کا ڈیٹا اسی براؤزر میں رہتا ہے'),
    T(
      'Bills, meter readings, bank messages, transactions and lists are saved only in this browser on this device, encrypted. They are never synced or backed up to any server.',
      'بل، میٹر ریڈنگ، بینک پیغامات، لین دین اور فہرستیں صرف اسی ڈیوائس کے اسی براؤزر میں، خفیہ (encrypted) محفوظ ہوتی ہیں۔ یہ کبھی کسی سرور پر نہیں جاتیں۔',
    ),
  ] as const,
  privacyPhotos: [
    T('Photos are read on this device', 'تصاویر اسی ڈیوائس پر پڑھی جاتی ہیں'),
    T(
      'Bill, meter and receipt photos are read on this device (or, only if you turned Smart AI on, sent to Gemini with numbers, names and addresses blacked out). The photo itself is never saved.',
      'بل، میٹر اور رسید کی تصاویر اسی ڈیوائس پر پڑھی جاتی ہیں (یا، صرف اگر آپ نے سمارٹ AI آن کیا ہو، نمبر، نام اور پتے کالے کر کے جیمنائی کو بھیجی جاتی ہیں)۔ تصویر خود کبھی محفوظ نہیں ہوتی۔',
    ),
  ] as const,
  privacySmartAi: [
    T('Smart AI only if you agree', 'سمارٹ AI صرف آپ کی اجازت سے'),
    T(
      'Online Smart AI (Google Gemini, free) is off until you turn it on. Before it is used, Easy Life explains what is sent and asks you. Account, card, CNIC and phone numbers, names and addresses are hidden on this device first. Google may use and review what is sent on its free tier. Bank SMS and budget data are never sent.',
      'آن لائن سمارٹ AI (گوگل جیمنائی، مفت) تب تک بند رہتا ہے جب تک آپ آن نہ کریں۔ استعمال سے پہلے آسان زندگی بتاتی ہے کہ کیا بھیجا جائے گا اور اجازت مانگتی ہے۔ اکاؤنٹ، کارڈ، شناختی کارڈ اور فون نمبر، نام اور پتے پہلے ہی اسی ڈیوائس پر چھپا دیے جاتے ہیں۔ مفت سروس میں گوگل بھیجی گئی چیزیں استعمال اور دیکھ سکتا ہے۔ بینک SMS اور بجٹ کا ڈیٹا کبھی نہیں بھیجا جاتا۔',
    ),
  ] as const,
  checkHighlighted: T('Please check the highlighted fields. Easy Life was not sure about them.', 'براہ کرم نمایاں خانے دیکھ لیں۔ آسان زندگی کو ان کا یقین نہیں تھا۔'),
  reviewBody: T('Easy Life was not sure about these. Please take a look.', 'آسان زندگی کو ان کا یقین نہیں تھا۔ براہ کرم ایک نظر دیکھ لیں۔'),
  digitsSeen: T('Digits Easy Life saw: %1$s', 'آسان زندگی نے یہ ہندسے دیکھے: %1$s'),
  notSure: T('Easy Life was not sure. Please check each digit before saving.', 'آسان زندگی کو یقین نہیں تھا۔ محفوظ کرنے سے پہلے ہر ہندسہ دیکھ لیں۔'),
  readingBill: T('Reading the bill on this device…', 'بل اسی ڈیوائس پر پڑھا جا رہا ہے…'),
  referenceNo: T('Reference / consumer no. (kept on this device only)', 'ریفرنس / کنزیومر نمبر (صرف اسی ڈیوائس پر)'),
  impactIntro: T('What Easy Life did in this browser. Counts only: no bills, messages or names.', 'آسان زندگی نے اس براؤزر میں کیا کیا۔ صرف گنتی: کوئی بل، پیغام یا نام نہیں۔'),
  pdfFooter: T('Generated in the browser by Easy Life. Anonymous counts; money rounded to Rs 10.', 'آسان زندگی نے براؤزر میں بنایا۔ گمنام گنتی؛ رقم 10 روپے تک گول۔'),
  sourceOnDevice: T('Read on this device', 'اسی ڈیوائس پر پڑھا گیا'),
  thanksSavedLocally: T('Thank you! Saved in this browser; it will be sent when online.', 'شکریہ! اسی براؤزر میں محفوظ؛ انٹرنیٹ ملنے پر بھیج دیا جائے گا۔'),
  feedbackNotConnected: T('Thank you! Your answers are saved in this browser.', 'شکریہ! آپ کے جواب اسی براؤزر میں محفوظ ہیں۔'),
  dataTitle: T('Your data', 'آپ کا ڈیٹا'),
  pageMissingModule: T('This part is turned off in Settings.', 'یہ حصہ سیٹنگز میں بند ہے۔'),
  turnOn: T('Turn on', 'آن کریں'),
  version: T('Version %1$s', 'ورژن %1$s'),
  open: T('Open', 'کھولیں'),
  // Settings wording for the browser
  themeSystem: T('Same as this device', 'اس ڈیوائس جیسا'),
  textSizeNote: T("Adds to your browser's own text size.", 'آپ کے براؤزر کے اپنے حروف کے سائز میں اضافہ کرتا ہے۔'),
  exportDataNote: T('Downloads a JSON file to this device. Nothing is uploaded.', 'اس ڈیوائس پر JSON فائل ڈاؤن لوڈ ہوتی ہے۔ کچھ اپ لوڈ نہیں ہوتا۔'),
  deleteConfirmBody: T(
    'All bills, readings, transactions, lists and settings in this browser will be erased. This cannot be undone.',
    'اس براؤزر میں موجود تمام بل، ریڈنگ، لین دین، فہرستیں اور سیٹنگز مٹ جائیں گی۔ یہ واپس نہیں ہو سکتا۔',
  ),
  aiIntro: T(
    'Easy Life works fully on this device for free. Smart AI is an optional online helper that reads hard photos better and explains papers in simple Urdu.',
    'آسان زندگی اسی ڈیوائس پر مفت مکمل کام کرتی ہے۔ سمارٹ AI ایک اختیاری آن لائن مددگار ہے جو مشکل تصاویر بہتر پڑھتا ہے اور کاغذات آسان اردو میں سمجھاتا ہے۔',
  ),
  aiWhatIsSent: T(
    'Only the photo or text you choose to process. First, this device hides account, card, CNIC, phone and reference numbers, names and addresses. Bank SMS and budget data are never sent.',
    'صرف وہ تصویر یا متن جو آپ خود چنیں۔ اس سے پہلے یہ ڈیوائس اکاؤنٹ، کارڈ، شناختی کارڈ، فون اور ریفرنس نمبر، نام اور پتے چھپا دیتی ہے۔ بینک SMS اور بجٹ کا ڈیٹا کبھی نہیں بھیجا جاتا۔',
  ),
  aiGeminiBody: T(
    "Free, through Google Firebase. Google may use what you send to improve its products, and people at Google may read it, so don't use it for private papers. Google's terms say it is for adults (18 or older). Up to %1$d Smart AI reads a day in this browser.",
    'مفت، گوگل Firebase کے ذریعے۔ گوگل بھیجی گئی چیزوں کو اپنی مصنوعات بہتر بنانے کے لیے استعمال کر سکتا ہے اور گوگل کے لوگ انہیں پڑھ سکتے ہیں، اس لیے نجی کاغذات کے لیے استعمال نہ کریں۔ گوگل کی شرائط کے مطابق یہ بالغوں (18 سال یا زیادہ) کے لیے ہے۔ اس براؤزر میں روزانہ %1$d بار تک سمارٹ AI۔',
  ),
  aiAlwaysLabelled: T('Every result shows where it came from: "Read on this device" or "Smart AI".', 'ہر نتیجے پر لکھا ہوتا ہے کہ وہ کہاں سے آیا: "اس ڈیوائس پر پڑھا گیا" یا "سمارٹ AI"۔'),
  aiOfflineAlways: T('Without internet, Easy Life always uses this device.', 'انٹرنیٹ کے بغیر آسان زندگی ہمیشہ یہی ڈیوائس استعمال کرتی ہے۔'),
  aiStatusOff: T('Off — everything runs on this device', 'بند — سب کچھ اسی ڈیوائس پر'),
  aiUsedToday: T('Today in this browser: %1$d of %2$d Smart AI reads', 'آج اس براؤزر میں: %2$d میں سے %1$d سمارٹ AI'),
  translatorTitle: T('Urdu translation (on this device)', 'اردو ترجمہ (اسی ڈیوائس پر)'),
  translatorReady: T('Ready — works offline', 'تیار — انٹرنیٹ کے بغیر چلتا ہے'),
  translatorNeedsDownload: T('The browser will download it the first time you translate.', 'پہلی بار ترجمہ کرنے پر براؤزر اسے ڈاؤن لوڈ کرے گا۔'),
  translatorNone: T('Not available in this browser (Chrome on a computer has it). Key details still work.', 'اس براؤزر میں موجود نہیں (کمپیوٹر کے Chrome میں ہے)۔ اہم باتیں پھر بھی ملتی ہیں۔'),
  quietOff: T('No quiet hours', 'کوئی خاموش وقت نہیں'),
  notificationsUnsupported: T('This browser cannot show notifications. Warnings still show on Today.', 'یہ براؤزر نوٹیفکیشن نہیں دکھا سکتا۔ خبرداری پھر بھی "آج" پر دکھائی دے گی۔'),
  installed: T('Installed on this device', 'اس ڈیوائس پر انسٹال ہے'),
  aboutWebsite: T('Easy Life website', 'آسان زندگی ویب سائٹ'),
  sourceCode: T('Source code and Android app', 'سورس کوڈ اور اینڈرائیڈ ایپ'),
  storage: T('Storage used: %1$s', 'استعمال شدہ جگہ: %1$s'),
  enterBillByHand: T('Enter a bill by hand', 'بل خود لکھیں'),
  cityTitle: T('City and pilot code', 'شہر اور پائلٹ کوڈ'),
} as const
