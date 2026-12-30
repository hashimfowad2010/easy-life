package com.easylife.app.core.data

import android.content.Context
import android.net.Uri
import androidx.core.app.NotificationManagerCompat
import com.easylife.app.BuildConfig
import com.easylife.app.core.data.db.AppDatabase
import com.easylife.app.core.data.prefs.PrefsRepository
import com.easylife.app.core.devtools.ErrorLog
import com.easylife.app.core.scan.ScanDraftStore
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

/** "Export all my data" and "Delete all my data" (spec rule 12). Nothing is uploaded. */
@Singleton
class DataManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val db: AppDatabase,
    private val prefs: PrefsRepository,
    private val drafts: ScanDraftStore,
    private val errorLog: ErrorLog,
) {
    private val store = BackupStore(db)

    /** Writes every table as JSON to a file the user picked. Returns the number of rows exported. */
    suspend fun exportTo(uri: Uri): Int = withContext(Dispatchers.IO) {
        val (tables, rows) = store.export()
        val root = JSONObject()
        root.put("app", "Easy Life")
        root.put("version", BuildConfig.VERSION_NAME)
        root.put("schema", AppDatabase.VERSION)
        root.put("exportedAt", Instant.now().toString())
        root.put("note", "Your own data from this phone. Keep it private: it can contain bills and bank messages.")
        root.put("tables", tables)
        context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(root.toString(2).toByteArray()) } ?: error("Cannot write the file")
        rows
    }

    /** Replaces this phone's data with a file made by [exportTo]. If the file is wrong, nothing changes. */
    suspend fun restoreFrom(uri: Uri): RestoreResult = withContext(Dispatchers.IO) {
        try {
            val text = context.contentResolver.openInputStream(uri)?.use { input ->
                val bytes = input.readNBytesCompat(MAX_BACKUP_BYTES + 1)
                if (bytes.size > MAX_BACKUP_BYTES) null else bytes.toString(Charsets.UTF_8)
            } ?: return@withContext RestoreResult.NotABackup
            val result = store.restore(text)
            if (result is RestoreResult.Restored) {
                prefs.afterRestore()
                drafts.deleteAll()
                runCatching { NotificationManagerCompat.from(context).cancelAll() }
            }
            result
        } catch (e: Exception) {
            errorLog.record("restore", e)
            RestoreResult.NotABackup
        }
    }

    private fun InputStream.readNBytesCompat(max: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (out.size() < max) {
            val n = read(buf, 0, minOf(buf.size, max - out.size()))
            if (n < 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    /** Erases all app data on this phone. The caller restarts the UI afterwards. */
    suspend fun deleteEverything() = withContext(Dispatchers.IO) {
        db.clearAllTables()
        drafts.deleteAll()
        errorLog.clear()
        prefs.clearAll()
        runCatching { NotificationManagerCompat.from(context).cancelAll() }
    }

    private companion object {
        const val MAX_BACKUP_BYTES = 50 * 1024 * 1024
    }
}
