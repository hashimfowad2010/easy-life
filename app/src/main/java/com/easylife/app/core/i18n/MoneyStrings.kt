package com.easylife.app.core.i18n

object SMoney {
    val title = Txt("Where I stand", "میں کہاں کھڑا ہوں")
    val setup = Txt("Set my salary and budget", "اپنی تنخواہ اور بجٹ لکھیں")
    val edit = Txt("Change", "بدلیں")
    val salary = Txt("Salary or income this month (Rs)", "اس مہینے کی تنخواہ یا آمدنی (Rs)")
    val budget = Txt("How much you want to spend this month (Rs)", "اس مہینے کتنا خرچ کرنا چاہتے ہیں (Rs)")
    val intro = Txt("Type these once. Easy Life keeps count from your bank apps' notifications.", "یہ ایک بار لکھیں۔ آگے آسان زندگی آپ کی بینک ایپس کی اطلاعات سے خود حساب رکھے گی۔")
    val moneyIn = Txt("Money in", "آمدنی")
    val moneyOut = Txt("Money out", "خرچ")
    val left = Txt("%1\$s left of your %2\$s budget", "%2\$s بجٹ میں سے %1\$s باقی")
    val over = Txt("%1\$s over your %2\$s budget", "%2\$s بجٹ سے %1\$s زیادہ")
    val perDay = Txt("You can spend %1\$s a day for the next %2\$s days.", "اگلے %2\$s دن روزانہ %1\$s خرچ کر سکتے ہیں۔")
    val pace = Txt("At this pace you'll spend %1\$s this month.", "اسی رفتار سے اس مہینے %1\$s خرچ ہوں گے۔")
    val after = Txt("Income minus spending: %1\$s", "آمدنی میں سے خرچ نکال کر: %1\$s")
    val history = Txt("Day by day", "روز بہ روز")
    val autoTitle = Txt("Track my bank apps automatically", "میری بینک ایپس کا حساب خود رکھیں")
    val autoBody = Txt(
        "SadaPay, NayaPay, JazzCash, Easypaisa and bank apps show a notification for each payment. Easy Life reads only those, on this phone, and throws one-time codes away.",
        "سادہ پے، نیا پے، جاز کیش، ایزی پیسہ اور بینک ایپس ہر ادائیگی پر اطلاع دیتی ہیں۔ آسان زندگی صرف وہی، اسی فون پر، پڑھتی ہے اور OTP ضائع کر دیتی ہے۔",
    )
    val autoTurnOn = Txt("Turn on", "آن کریں")
    val autoHow = Txt("Find Easy Life in the list that opens and allow it.", "کھلنے والی فہرست میں آسان زندگی ڈھونڈ کر اجازت دیں۔")
    val autoOn = Txt("Tracking is on. New payments appear here by themselves.", "ٹریکنگ آن ہے۔ نئی ادائیگیاں خود یہاں آئیں گی۔")
    val autoNeedsApk = Txt(
        "Automatic tracking is in the other version of the app (EasyLife-with-SMS.apk). Google blocks it in this one.",
        "خودکار ٹریکنگ ایپ کے دوسرے ورژن (EasyLife-with-SMS.apk) میں ہے۔ گوگل اس ورژن میں اسے روکتا ہے۔",
    )
}

object SStore {
    val title = Txt("Prices in stores now", "دکانوں میں ابھی کی قیمتیں")
    val searching = Txt("Checking %1\$s…", "%1\$s میں دیکھا جا رہا ہے…")
    val offline = Txt("Couldn't reach the stores. Check your internet and try again.", "دکانوں سے رابطہ نہیں ہو سکا۔ انٹرنیٹ دیکھ کر دوبارہ کوشش کریں۔")
    val again = Txt("Check again", "دوبارہ دیکھیں")
    val bestOne = Txt("Best: buy it all from %1\$s", "بہتر: سب کچھ %1\$s سے لیں")
    val bestSplit = Txt("Cheapest: buy from %1\$s", "سب سے سستا: %1\$s سے لیں")
    val oneCovers = Txt("One store only: %1\$s has %2\$s of %3\$s items for %4\$s", "صرف ایک دکان: %1\$s میں %3\$s میں سے %2\$s چیزیں، کل %4\$s")
    val splitSaves = Txt("Going to more than one store saves %1\$s.", "ایک سے زیادہ دکانوں سے لینے پر %1\$s کی بچت۔")
    val notWorth = Txt("Splitting between stores would save only %1\$s.", "الگ الگ دکانوں سے لینے پر صرف %1\$s بچیں گے۔")
    val each = Txt("Cheapest for each item", "ہر چیز کہاں سستی ہے")
    val packs = Txt("%1\$s packs", "%1\$s پیک")
    val was = Txt("%1\$s off", "%1\$s رعایت")
    val also = Txt("Also: %1\$s", "اور: %1\$s")
    val notFound = Txt("Not found in these stores: %1\$s", "ان دکانوں میں نہیں ملا: %1\$s")
    val note = Txt(
        "Online prices, just checked. Delivery fees are extra, and a store may not deliver to your area: open the product to be sure.",
        "ابھی دیکھی گئی آن لائن قیمتیں۔ ڈیلیوری فیس الگ ہے، اور ہو سکتا ہے دکان آپ کے علاقے میں نہ پہنچائے: تصدیق کے لیے چیز کھولیں۔",
    )
}
