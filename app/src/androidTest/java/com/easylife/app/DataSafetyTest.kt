package com.easylife.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.widget.FrameLayout
import androidx.room.Room
import androidx.room.testing.MigrationTestHelper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.easylife.app.core.data.BackupStore
import com.easylife.app.core.data.RestoreResult
import com.easylife.app.core.data.db.AppDatabase
import com.easylife.app.core.data.db.BillEntity
import com.easylife.app.core.data.db.MeterEntity
import com.easylife.app.core.data.db.MeterReadingEntity
import com.easylife.app.core.data.db.Migrations
import com.easylife.app.core.data.db.ShoppingItemEntity
import com.easylife.app.core.data.db.ShoppingListEntity
import com.easylife.app.core.data.db.TransactionEntity
import com.easylife.app.core.data.prefs.PrefsRepository
import com.easylife.app.core.data.repo.FamilyRepository
import com.easylife.app.core.i18n.AppLanguage
import com.easylife.app.core.limits.FamilyCode
import com.easylife.app.core.limits.FamilyDecode
import com.easylife.app.core.limits.FamilyReading
import com.easylife.app.core.limits.Risk
import com.easylife.app.core.data.repo.MeterBundle
import com.easylife.app.core.limits.MeterDashboardCalculator
import com.easylife.app.core.limits.TariffCalculator
import com.easylife.app.core.limits.TariffConfig
import com.easylife.app.widget.widgetContent
import com.easylife.app.widget.widgetViews
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.json.JSONObject
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** People's data on a real Android database: upgrades, backups and family updates must never lose or damage it. */
@RunWith(AndroidJUnit4::class)
class DataSafetyTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context: Context = instrumentation.targetContext

    @get:Rule
    val migrations = MigrationTestHelper(instrumentation, AppDatabase::class.java)

    private val open = mutableListOf<AppDatabase>()
    private fun newDb() = Room.inMemoryDatabaseBuilder(context, AppDatabase::class.java).build().also { open += it }

    @After
    fun close() = open.forEach { it.close() }

    @Test
    fun upgradeKeepsMetersAndMarksOnlyChosenLimitsAsCustom() {
        val name = "migration-test"
        migrations.createDatabase(name, 1).use { db ->
            fun meter(id: Int, limit: Int) = db.execSQL(
                "INSERT INTO meters (id,name,provider,limitUnits,safetyBuffer,categoryOverride,meterDigits,photoReminderDays,isDemo,createdAt) " +
                    "VALUES ($id,'M$id','LESCO',$limit,5,'AUTO',5,3,0,0)",
            )
            meter(1, 200)
            meter(2, 300)
            db.execSQL("INSERT INTO meter_readings (meterId,takenAt,reading,source,isDemo) VALUES (1,1000,10611.0,'MANUAL',0)")
        }
        migrations.runMigrationsAndValidate(name, 2, true, *Migrations.ALL).use { db ->
            db.query("SELECT limitUnits, limitCustom, solarScheme, sharedByFamily FROM meters ORDER BY id").use { c ->
                assertEquals(2, c.count)
                c.moveToFirst()
                assertEquals(listOf(200, 0), listOf(c.getInt(0), c.getInt(1)))
                assertEquals("NONE", c.getString(2))
                c.moveToNext()
                assertEquals(listOf(300, 1), listOf(c.getInt(0), c.getInt(1)))
            }
            db.query("SELECT reading FROM meter_readings").use { c ->
                c.moveToFirst()
                assertEquals(10611.0, c.getDouble(0))
            }
        }
    }

    private suspend fun fill(db: AppDatabase) {
        val meter = db.meterDao().insertMeter(MeterEntity(name = "Home", referenceNo = "11 11234 0001234 U", solarScheme = "NET_BILLING", buybackRate = 10.5))
        db.meterDao().insertReading(MeterReadingEntity(meterId = meter, takenAt = Instant.ofEpochSecond(1_790_000_000), reading = 10_704.5, source = "MANUAL", exportReading = 90.0))
        db.billDao().insert(BillEntity(billType = "electricity", provider = "LESCO", dueDate = LocalDate.of(2027, 1, 25), amountWithinDue = 3872.0, source = "ON_DEVICE", uncertainFields = listOf("dueDate", "a,b"), meterId = meter))
        db.budgetDao().insertTransaction(TransactionEntity(timestamp = Instant.ofEpochSecond(1_790_000_000), amount = 500.25, direction = "DEBIT", merchant = "دکان \"A\"", origin = "MANUAL", source = "MANUAL"))
        val list = db.shoppingDao().insertList(ShoppingListEntity(name = "Demo list", isDemo = true))
        db.shoppingDao().insertItems(listOf(ShoppingItemEntity(listId = list, nameEn = "Sugar", nameUr = "چینی")))
    }

    private fun backup(db: AppDatabase, schema: Int? = AppDatabase.VERSION): JSONObject =
        JSONObject().put("app", "Easy Life").put("tables", db.let { BackupStore(it).export().first }).apply { if (schema != null) put("schema", schema) }

    @Test
    fun backupComesBackExactlyAndWithoutDemoData() = runBlocking {
        val old = newDb()
        fill(old)
        val text = backup(old).toString(2)

        val phone = newDb()
        phone.meterDao().insertMeter(MeterEntity(name = "Should be replaced"))
        assertIs<RestoreResult.Restored>(BackupStore(phone).restore(text))

        assertEquals(old.meterDao().getMeters(), phone.meterDao().getMeters())
        assertEquals(old.billDao().getAll(), phone.billDao().getAll())
        assertEquals(old.budgetDao().getAllTransactions(), phone.budgetDao().getAllTransactions())
        val id = phone.meterDao().getMeters().single().id
        assertEquals(old.meterDao().getReadings(id), phone.meterDao().getReadings(id))
        assertTrue(phone.shoppingDao().getLists().isEmpty())
        // The restored phone keeps working: new rows get new ids.
        assertTrue(phone.meterDao().insertMeter(MeterEntity(name = "New")) > id)
    }

    @Test
    fun aWrongFileChangesNothing() = runBlocking {
        val phone = newDb()
        fill(phone)
        val before = phone.meterDao().getMeters()
        val store = BackupStore(phone)
        assertEquals(RestoreResult.NotABackup, store.restore("not json"))
        assertEquals(RestoreResult.NotABackup, store.restore("""{"app":"Easy Life"}"""))
        assertEquals(RestoreResult.NotABackup, store.restore("""{"app":"Other","tables":{"meters":[],"bills":[]}}"""))
        assertEquals(RestoreResult.WebsiteFile, store.restore("""{"app":"Easy Life (website)","data":{}}"""))
        assertEquals(RestoreResult.NewerVersion, store.restore("""{"app":"Easy Life","schema":99,"tables":{"meters":[],"bills":[]}}"""))
        // Right shape, damaged row: the whole restore is rolled back.
        assertTrue(runCatching { store.restore("""{"app":"Easy Life","schema":2,"tables":{"bills":[],"meters":[{"id":7,"name":null}]}}""") }.isFailure)
        assertEquals(before, phone.meterDao().getMeters())
        assertEquals(1, phone.billDao().getAll().size)
    }

    @Test
    fun aBackupFromTheOldVersionStillOpens() = runBlocking {
        val old = newDb()
        old.meterDao().insertMeter(MeterEntity(name = "A", limitUnits = 200))
        old.meterDao().insertMeter(MeterEntity(name = "B", limitUnits = 300))
        val b = backup(old, schema = null)
        val rows = b.getJSONObject("tables").getJSONArray("meters")
        for (i in 0 until rows.length()) {
            listOf("limitCustom", "solarScheme", "exportStartReading", "buybackRate", "shareId", "sharedByFamily").forEach { rows.getJSONObject(i).remove(it) }
        }
        val phone = newDb()
        assertIs<RestoreResult.Restored>(BackupStore(phone).restore(b.toString()))
        assertEquals(listOf(false, true), phone.meterDao().getMeters().map { it.limitCustom })
        assertEquals(listOf("NONE", "NONE"), phone.meterDao().getMeters().map { it.solarScheme })
    }

    @Test
    fun familyUpdateGoesThereAndBackWithoutDuplicates() = runBlocking {
        val prefs = PrefsRepository(context)
        val mother = newDb()
        val son = newDb()
        val motherFamily = FamilyRepository(mother.meterDao(), prefs)
        val sonFamily = FamilyRepository(son.meterDao(), prefs)
        val id = mother.meterDao().insertMeter(
            MeterEntity(name = "Home", referenceNo = "11 11234 0001234 U", cycleStartDate = LocalDate.now().minusDays(10), cycleStartReading = 1000.0),
        )
        suspend fun read(db: AppDatabase, meter: Long, minutesAgo: Long, value: Double) =
            db.meterDao().insertReading(MeterReadingEntity(meterId = meter, takenAt = Instant.now().minusSeconds(minutesAgo * 60), reading = value, source = "MANUAL"))
        read(mother, id, 3000, 1030.0)

        val code = motherFamily.codeFor(id)!!
        assertEquals(code, motherFamily.codeFor(id))
        assertFalse("1234" in FamilyCode.decode(code).toString(), "the reference number must not travel")
        suspend fun accept(family: FamilyRepository, text: String): Long = family.apply(assertIs<FamilyDecode.Ok>(family.offer(text)).update)

        val sonMeter = accept(sonFamily, "Assalam o alaikum\n$code")
        accept(sonFamily, code)
        val got = son.meterDao().getMeters().single()
        assertTrue(got.sharedByFamily)
        assertNull(got.referenceNo)
        assertEquals(listOf(1030.0), son.meterDao().getReadings(sonMeter).map { it.reading })

        // The son adds a reading and sends it back: the mother gains it, and her own meter keeps its reference.
        read(son, sonMeter, 60, 1055.0)
        accept(motherFamily, sonFamily.codeFor(sonMeter)!!)
        val own = mother.meterDao().getMeters().single()
        assertEquals("11 11234 0001234 U", own.referenceNo)
        assertFalse(own.sharedByFamily)
        assertEquals(listOf(1030.0, 1055.0), mother.meterDao().getReadings(id).map { it.reading })
        prefs.setSelectedMeter(null)
        Unit
    }

    /** What the website saves in the account opens in the app, and the bank message texts here are left alone. */
    @Test
    fun accountDataFromTheWebsiteOpensInTheApp() = runBlocking {
        val phone = newDb()
        fill(phone)
        phone.budgetDao().insertRaw(com.easylife.app.core.data.db.RawMessageEntity(sender = "HBL", body = "stays here", receivedAt = Instant.now(), channel = "PASTE", status = "PARSED"))
        val text = instrumentation.context.assets.open("web-account.json").reader().readText()
        assertIs<RestoreResult.Restored>(BackupStore(phone).restore(text, onlyTablesInFile = true))
        val meter = phone.meterDao().getMeters().single()
        assertEquals(LocalDate.of(2026, 12, 17), meter.cycleStartDate)
        assertEquals(4, phone.meterDao().getReadings(meter.id).size)
        assertTrue(phone.billDao().getAll().any { it.provider == "LESCO" && it.amountWithinDue == 6407.0 })
        assertTrue(phone.budgetDao().getAllTransactions().size > 10)
        assertEquals("stays here", phone.budgetDao().getRaw(1)?.body)
        Unit
    }

    /** Draws the widget as a launcher would and keeps the pictures. */
    @Test
    fun widgetDrawsInBothLanguages() {
        val dir = (InstrumentationRegistry.getArguments().getString("additionalTestOutputDir")?.let(::File)
            ?: File(context.getExternalFilesDir(null), "screenshots")).apply { mkdirs() }
        // The real texts for a real meter, so the picture is what people will see.
        val today = LocalDate.now()
        val meter = MeterEntity(name = "Home", cycleStartDate = today.minusDays(12), cycleStartReading = 1000.0, expectedReadingDate = today.plusDays(18))
        val dashboard = MeterDashboardCalculator.compute(
            MeterDashboardCalculator.Input(
                meterId = 1, limitUnits = 200, safetyBuffer = 5, cycleStartDate = meter.cycleStartDate, cycleStartReading = 1000.0,
                expectedReadingDate = meter.expectedReadingDate, categoryOverride = null, billingModeOverride = null, calibrationMultiplier = null,
                meterDigits = 5, readings = listOf(MeterDashboardCalculator.Reading(LocalDateTime.now().minusHours(1), 1093.0, 1)), history = emptyList(),
                now = LocalDateTime.now(),
            ),
            TariffCalculator(Json { ignoreUnknownKeys = true }.decodeFromString(TariffConfig.serializer(), context.assets.open("config/tariffs.json").reader().readText())),
        )
        val bundle = MeterBundle(meter, emptyList(), emptyList(), dashboard)
        for ((name, lang) in listOf("widget-en" to AppLanguage.EN, "widget-ur" to AppLanguage.UR)) instrumentation.runOnMainSync {
            val content = widgetContent(bundle, lang)
            assertEquals(Risk.DANGER, content.risk)
            val d = context.resources.displayMetrics.density
            val v: View = assertNotNull(widgetViews(context, content, lang).apply(context, FrameLayout(context)))
            val w = (220 * d).toInt()
            val h = (130 * d).toInt()
            v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
            v.layout(0, 0, w, h)
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            v.draw(Canvas(bmp))
            File(dir, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }
}
