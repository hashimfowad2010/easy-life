package com.easylife.app.core.i18n

object SFamily {
    val title = Txt("Family", "گھر والے")
    val intro = Txt(
        "One person reads the meter, everyone gets the warning. Updates travel in an ordinary WhatsApp or SMS message: nothing is uploaded, and your reference number and bill amounts are never included.",
        "ایک شخص میٹر پڑھے، وارننگ سب کو ملے۔ اپ ڈیٹ عام واٹس ایپ یا SMS پیغام میں جاتی ہے: کچھ اپ لوڈ نہیں ہوتا، اور ریفرنس نمبر اور بل کی رقم کبھی شامل نہیں ہوتی۔",
    )
    val sendTitle = Txt("Send my meter to family", "اپنا میٹر گھر والوں کو بھیجیں")
    val sendBody = Txt("Sends the readings and units of \"%1\$s\". Send again after each new reading.", "\"%1\$s\" کی ریڈنگ اور یونٹ بھیجے جائیں گے۔ ہر نئی ریڈنگ کے بعد دوبارہ بھیجیں۔")
    val send = Txt("Send update", "اپ ڈیٹ بھیجیں")
    val noMeter = Txt("Add your meter first, then you can send it to family.", "پہلے اپنا میٹر شامل کریں، پھر گھر والوں کو بھیج سکتے ہیں۔")
    val addTitle = Txt("Add an update from family", "گھر والوں کی اپ ڈیٹ شامل کریں")
    val addBody = Txt(
        "In WhatsApp, hold the message, tap Share and choose Easy Life. Or copy it and paste it here.",
        "واٹس ایپ میں پیغام دبا کر رکھیں، شیئر دبائیں اور آسان زندگی چنیں۔ یا کاپی کر کے یہاں پیسٹ کریں۔",
    )
    val pasteLabel = Txt("Paste the message", "پیغام پیسٹ کریں")
    val read = Txt("Read message", "پیغام پڑھیں")
    val damaged = Txt("This message is not complete. Ask them to send it again, and copy all of it.", "یہ پیغام مکمل نہیں ہے۔ ان سے کہیں دوبارہ بھیجیں، اور پورا پیغام کاپی کریں۔")
    val notFound = Txt("There is no Easy Life update in this text.", "اس متن میں آسان زندگی کی کوئی اپ ڈیٹ نہیں ہے۔")
    val previewTitle = Txt("Update for \"%1\$s\"", "\"%1\$s\" کی اپ ڈیٹ")
    val previewReadings = Txt("%1\$s readings, latest %2\$s", "%1\$s ریڈنگ، تازہ ترین %2\$s")
    val previewNew = Txt("This adds a meter to Bijli Guard on your phone.", "اس سے آپ کے فون پر بجلی گارڈ میں ایک میٹر شامل ہوگا۔")
    val previewKnown = Txt("This updates a meter you already have.", "اس سے آپ کا پہلے سے موجود میٹر اپ ڈیٹ ہوگا۔")
    val add = Txt("Add to my phone", "میرے فون میں شامل کریں")
    val added = Txt("Meter updated", "میٹر اپ ڈیٹ ہو گیا")
    val fromFamily = Txt("Shared by family. Ask for a new update after each reading.", "گھر والوں نے بھیجا ہے۔ ہر ریڈنگ کے بعد نئی اپ ڈیٹ مانگیں۔")
    val messageHow = Txt(
        "To see this meter on your phone, share this message to the Easy Life app:",
        "یہ میٹر اپنے فون پر دیکھنے کے لیے یہ پیغام آسان زندگی ایپ میں شیئر کریں:",
    )
}

object SSolar {
    val section = Txt("Solar panels", "سولر پینل")
    val none = Txt("No solar", "سولر نہیں")
    val netMetering = Txt("Net metering", "نیٹ میٹرنگ")
    val netBilling = Txt("Net billing", "نیٹ بلنگ")
    val help = Txt(
        "Net metering (older agreements): units you give cancel units you take. Net billing (agreements since February 2026): units you give are bought at a lower rate. Your agreement or bill says which one you have.",
        "نیٹ میٹرنگ (پرانے معاہدے): جو یونٹ آپ دیتے ہیں وہ لیے گئے یونٹ کم کر دیتے ہیں۔ نیٹ بلنگ (فروری 2026 کے بعد کے معاہدے): آپ کے دیے ہوئے یونٹ کم ریٹ پر خریدے جاتے ہیں۔ آپ کے معاہدے یا بل پر لکھا ہوتا ہے۔",
    )
    val exportStart = Txt("Export reading on the last bill", "پچھلے بل پر ایکسپورٹ ریڈنگ")
    val rate = Txt("Buyback rate (Rs per unit)", "یونٹ خریدنے کا ریٹ (Rs فی یونٹ)")
    val rateHelp = Txt("From your bill or agreement. Rates differ and change, so Easy Life doesn't guess it.", "اپنے بل یا معاہدے سے دیکھیں۔ ریٹ مختلف ہوتے ہیں اور بدلتے ہیں، اس لیے آسان زندگی اندازہ نہیں لگاتی۔")
    val exportReading = Txt("Export reading (units you gave)", "ایکسپورٹ ریڈنگ (جو یونٹ آپ نے دیے)")
    val exportHelp = Txt("Optional. The number marked \"export\" on your green meter.", "اختیاری۔ گرین میٹر پر \"export\" والا نمبر۔")
    val cardTitle = Txt("Solar this month", "اس مہینے سولر")
    val given = Txt("Given to the grid so far", "اب تک گرڈ کو دیے")
    val givenProjected = Txt("By the end of the month", "مہینے کے آخر تک")
    val taken = Txt("Taken from the grid (projected)", "گرڈ سے لیے (اندازاً)")
    val net = Txt("Units to pay for", "جن یونٹ کا بل آئے گا")
    val credit = Txt("Units carried forward", "اگلے مہینے کے لیے بچے یونٹ")
    val estimate = Txt("Estimated bill", "اندازاً بل")
    val estimateCredit = Txt("Estimated credit", "اندازاً کریڈٹ")
    val needExport = Txt("Add the export reading with your next meter reading to see your solar estimate.", "سولر کا اندازہ دیکھنے کے لیے اگلی میٹر ریڈنگ کے ساتھ ایکسپورٹ ریڈنگ بھی ڈالیں۔")
    val needRate = Txt("Add your buyback rate in meter settings to see the estimate.", "اندازہ دیکھنے کے لیے میٹر کی سیٹنگز میں اپنا ریٹ ڈالیں۔")
    val note = Txt(
        "Bijli Guard counts the units you take from the grid. Solar rules are changing: ask your electricity company whether protected rates apply to you.",
        "بجلی گارڈ وہ یونٹ گنتا ہے جو آپ گرڈ سے لیتے ہیں۔ سولر کے قواعد بدل رہے ہیں: اپنی بجلی کمپنی سے پوچھیں کہ رعایتی ریٹ آپ پر لاگو ہے یا نہیں۔",
    )
}

object SExtra {
    val listen = Txt("Listen", "سنیں")
    val stopListening = Txt("Stop", "روکیں")
    val widgetGroup = Txt("Home screen", "ہوم اسکرین")
    val addWidget = Txt("Add a home screen widget", "ہوم اسکرین پر وجٹ لگائیں")
    val addWidgetNote = Txt("Units used and units left per day, without opening the app", "ایپ کھولے بغیر استعمال شدہ یونٹ اور روزانہ کی حد")
    val widgetEmpty = Txt("Tap to add your meter", "میٹر شامل کرنے کے لیے دبائیں")
    val restore = Txt("Restore from a backup", "بیک اپ سے واپس لائیں")
    val restoreNote = Txt("Opens a file made with \"Export all my data\"", "\"اپنا سارا ڈیٹا نکالیں\" سے بنی فائل کھولتا ہے")
    val restoreTitle = Txt("Replace everything on this phone?", "اس فون کا سب کچھ بدل دیں؟")
    val restoreBody = Txt(
        "Your bills, readings, budget and lists on this phone will be replaced by the ones in the backup. This can't be undone.",
        "اس فون پر موجود بل، ریڈنگ، بجٹ اور فہرستیں بیک اپ والی چیزوں سے بدل جائیں گی۔ یہ واپس نہیں ہو سکتا۔",
    )
    val restoreGo = Txt("Replace", "بدل دیں")
    val restored = Txt("Backup restored", "بیک اپ واپس آ گیا")
    val restoreBad = Txt("This is not an Easy Life backup, or it is damaged. Nothing was changed.", "یہ آسان زندگی کا بیک اپ نہیں، یا خراب ہے۔ کچھ نہیں بدلا گیا۔")
    val restoreWebsite = Txt("This file is from the Easy Life website and can only be opened there.", "یہ فائل آسان زندگی کی ویب سائٹ کی ہے اور صرف وہیں کھل سکتی ہے۔")
    val restoreNewer = Txt("This backup is from a newer Easy Life. Update the app first.", "یہ بیک اپ نئے ورژن کا ہے۔ پہلے ایپ اپ ڈیٹ کریں۔")
    val billWrong = Txt("Read wrongly? Send a private report", "غلط پڑھا؟ نجی رپورٹ بھیجیں")
    val billWrongNote = Txt("Shares the bill's text with names, addresses and numbers hidden. No photo.", "بل کا متن بھیجتا ہے جس میں نام، پتے اور نمبر چھپے ہوتے ہیں۔ تصویر نہیں جاتی۔")
    val limitFollows = Txt("%1\$s is the official limit. If the government changes it, yours changes too.", "سرکاری حد %1\$s ہے۔ حکومت بدلے گی تو آپ کی حد بھی بدل جائے گی۔")
    val limitOwn = Txt("Your own limit. The official one is %1\$s.", "یہ آپ کی اپنی حد ہے۔ سرکاری حد %1\$s ہے۔")
}
