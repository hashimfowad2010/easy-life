package com.easylife.app.core.data

import android.database.Cursor
import androidx.room.withTransaction
import androidx.sqlite.db.SupportSQLiteDatabase
import com.easylife.app.core.data.db.AppDatabase
import com.easylife.app.core.data.db.Migrations
import org.json.JSONArray
import org.json.JSONObject

sealed interface RestoreResult {
    data class Restored(val rows: Int) : RestoreResult
    data object NotABackup : RestoreResult
    /** Made by the Easy Life website, which stores things differently. */
    data object WebsiteFile : RestoreResult
    data object NewerVersion : RestoreResult
}

/** Every table as JSON, and back. Works on any [AppDatabase], so it is tested on a real one. */
class BackupStore(private val db: AppDatabase) {

    fun export(): Pair<JSONObject, Int> {
        val tables = JSONObject()
        var rows = 0
        val sqlite = db.openHelper.readableDatabase
        for (name in tableNames(sqlite)) {
            val arr = JSONArray()
            sqlite.query("SELECT * FROM `$name`").use { c ->
                while (c.moveToNext()) {
                    arr.put(rowToJson(c))
                    rows++
                }
            }
            tables.put(name, arr)
        }
        return tables to rows
    }

    /**
     * Replaces everything on this phone with the backup, in one transaction: if anything in the file is wrong, the
     * phone keeps what it had. Demo rows are left out, and columns this version doesn't know are ignored.
     */
    suspend fun restore(text: String, onlyTablesInFile: Boolean = false): RestoreResult {
        val root = runCatching { JSONObject(text) }.getOrNull() ?: return RestoreResult.NotABackup
        val app = root.optString("app")
        if (app.startsWith("Easy Life (website)")) return RestoreResult.WebsiteFile
        val tables = root.optJSONObject("tables")
        if (app != "Easy Life" || tables == null || !tables.has("meters") || !tables.has("bills")) return RestoreResult.NotABackup
        val schema = root.optInt("schema", 1)
        if (schema > AppDatabase.VERSION) return RestoreResult.NewerVersion

        val rows = db.withTransaction {
            val sqlite = db.openHelper.writableDatabase
            // Parents and children can then be written in any order; the links are checked at the end.
            sqlite.execSQL("PRAGMA defer_foreign_keys = ON")
            // Account sync leaves some tables (bank message texts) out: those stay as they are on this phone.
            val names = tableNames(sqlite).filter { !onlyTablesInFile || tables.has(it) }
            names.forEach { sqlite.execSQL("DELETE FROM `$it`") }
            var count = 0
            for (name in names) {
                val arr = tables.optJSONArray(name) ?: continue
                val known = columns(sqlite, name)
                for (i in 0 until arr.length()) {
                    val row = arr.getJSONObject(i)
                    if (row.optInt("isDemo") == 1) continue
                    val cols = row.keys().asSequence().filter { it in known }.toList()
                    if (cols.isEmpty()) continue
                    sqlite.execSQL(
                        "INSERT INTO `$name` (${cols.joinToString { "`$it`" }}) VALUES (${cols.joinToString { "?" }})",
                        cols.map { bindable(row.get(it)) }.toTypedArray(),
                    )
                    count++
                }
            }
            // Rows whose demo (or missing) parent was left out.
            sqlite.execSQL("DELETE FROM meter_readings WHERE meterId NOT IN (SELECT id FROM meters)")
            sqlite.execSQL("DELETE FROM usage_months WHERE meterId NOT IN (SELECT id FROM meters)")
            sqlite.execSQL("DELETE FROM custom_limit_entries WHERE limitId NOT IN (SELECT id FROM custom_limits)")
            sqlite.execSQL("DELETE FROM shopping_items WHERE listId NOT IN (SELECT id FROM shopping_lists)")
            if (schema < 2) sqlite.execSQL(Migrations.MARK_CUSTOM_LIMITS)
            count
        }
        return RestoreResult.Restored(rows)
    }

    private fun bindable(v: Any): Any? = when (v) {
        JSONObject.NULL -> null
        is Boolean -> if (v) 1L else 0L
        is Int -> v.toLong()
        is Long, is Double, is String -> v
        is Number -> v.toDouble()
        else -> error("Unexpected value in the backup")
    }

    private fun tableNames(sqlite: SupportSQLiteDatabase): List<String> = buildList {
        sqlite.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('room_master_table','android_metadata')").use { c ->
            while (c.moveToNext()) add(c.getString(0))
        }
    }.sorted()

    private fun columns(sqlite: SupportSQLiteDatabase, table: String): Set<String> = buildSet {
        sqlite.query("PRAGMA table_info(`$table`)").use { c ->
            val name = c.getColumnIndexOrThrow("name")
            while (c.moveToNext()) add(c.getString(name))
        }
    }

    private fun rowToJson(c: Cursor): JSONObject {
        val o = JSONObject()
        for (i in 0 until c.columnCount) {
            val key = c.getColumnName(i)
            when (c.getType(i)) {
                Cursor.FIELD_TYPE_NULL -> o.put(key, JSONObject.NULL)
                Cursor.FIELD_TYPE_INTEGER -> o.put(key, c.getLong(i))
                Cursor.FIELD_TYPE_FLOAT -> o.put(key, c.getDouble(i))
                Cursor.FIELD_TYPE_STRING -> o.put(key, c.getString(i))
                else -> o.put(key, "(binary)")
            }
        }
        return o
    }
}
