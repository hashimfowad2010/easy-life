package com.easylife.app.core.i18n

object SAccount {
    val title = Txt("My account", "میرا اکاؤنٹ")
    val rowOff = Txt("Log in to see your data on other devices", "دوسرے فون یا کمپیوٹر پر اپنا ڈیٹا دیکھنے کے لیے لاگ ان کریں")
    val intro = Txt(
        "One account for the app and the website. Your data is locked on this device with your password before it is sent, so nobody else can read it, not even us or Google.",
        "ایپ اور ویب سائٹ کے لیے ایک ہی اکاؤنٹ۔ آپ کا ڈیٹا بھیجنے سے پہلے اسی ڈیوائس پر آپ کے پاس ورڈ سے بند کیا جاتا ہے، اس لیے کوئی اور اسے نہیں پڑھ سکتا، نہ ہم نہ گوگل۔",
    )
    val noReset = Txt(
        "Write your password down somewhere safe. It can't be reset: without it, the data in your account can't be opened.",
        "اپنا پاس ورڈ کسی محفوظ جگہ لکھ لیں۔ اسے دوبارہ نہیں بنایا جا سکتا: اس کے بغیر اکاؤنٹ کا ڈیٹا نہیں کھل سکتا۔",
    )
    val sent = Txt(
        "Kept in the account: bills, readings, budget, lists and papers. Never sent: the text of bank messages, and one-time codes.",
        "اکاؤنٹ میں: بل، ریڈنگ، بجٹ، فہرستیں اور کاغذات۔ کبھی نہیں بھیجے جاتے: بینک پیغامات کا متن اور OTP۔",
    )
    val email = Txt("Email", "ای میل")
    val password = Txt("Password (at least 8 characters)", "پاس ورڈ (کم از کم 8 حروف)")
    val logIn = Txt("Log in", "لاگ ان")
    val signUp = Txt("Create account", "اکاؤنٹ بنائیں")
    val logOut = Txt("Log out", "لاگ آؤٹ")
    val logOutNote = Txt("Your data stays on this device after you log out.", "لاگ آؤٹ کے بعد بھی ڈیٹا اس ڈیوائس پر رہتا ہے۔")
    val syncNow = Txt("Sync now", "ابھی سنک کریں")
    val working = Txt("One moment…", "ایک لمحہ…")
    val synced = Txt("Everything is up to date", "سب کچھ تازہ ہے")
    val conflictTitle = Txt("This device and your account are different", "اس ڈیوائس اور اکاؤنٹ کا ڈیٹا مختلف ہے")
    val conflictBody = Txt("Which one do you want to keep? The other one will be replaced.", "آپ کون سا رکھنا چاہتے ہیں؟ دوسرا بدل دیا جائے گا۔")
    val keepAccount = Txt("Keep my account's data", "اکاؤنٹ والا رکھیں")
    val keepDevice = Txt("Keep this device's data", "اس ڈیوائس والا رکھیں")
    val delete = Txt("Delete my account", "میرا اکاؤنٹ حذف کریں")
    val deleteBody = Txt("Deletes the account and the data stored in it. Data on this device stays.", "اکاؤنٹ اور اس میں محفوظ ڈیٹا مٹ جائے گا۔ اس ڈیوائس کا ڈیٹا رہے گا۔")
    val errLogin = Txt("The email or password is not right.", "ای میل یا پاس ورڈ درست نہیں۔")
    val errExists = Txt("There is already an account with this email. Log in instead.", "اس ای میل کا اکاؤنٹ پہلے سے ہے۔ لاگ ان کریں۔")
    val errInput = Txt("Enter a valid email and a password of at least 8 characters.", "درست ای میل اور کم از کم 8 حروف کا پاس ورڈ لکھیں۔")
    val errOffline = Txt("No connection. Try again when you are online.", "انٹرنیٹ نہیں ہے۔ کنکشن آنے پر دوبارہ کوشش کریں۔")
    val errOff = Txt("Accounts are not switched on yet.", "اکاؤنٹ ابھی آن نہیں ہیں۔")
    val errOther = Txt("That did not work. Nothing was changed. Please try again.", "یہ نہیں ہو سکا۔ کچھ نہیں بدلا۔ دوبارہ کوشش کریں۔")
}
