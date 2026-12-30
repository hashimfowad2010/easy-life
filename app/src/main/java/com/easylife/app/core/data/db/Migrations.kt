package com.easylife.app.core.data.db

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

/** Every schema change needs a migration here: phones must keep their data. There is no destructive fallback. */
object Migrations {
    /** Limits other than 200 were chosen by the user; the rest follow the official protected limit if it changes. */
    const val MARK_CUSTOM_LIMITS = "UPDATE meters SET limitCustom = 1 WHERE limitUnits <> 200"

    /** v0.11.0: limits that follow the rule, solar meters, meters shared by family. */
    val V1_TO_V2 = object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE meters ADD COLUMN limitCustom INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE meters ADD COLUMN solarScheme TEXT NOT NULL DEFAULT 'NONE'")
            db.execSQL("ALTER TABLE meters ADD COLUMN exportStartReading REAL")
            db.execSQL("ALTER TABLE meters ADD COLUMN buybackRate REAL")
            db.execSQL("ALTER TABLE meters ADD COLUMN shareId TEXT")
            db.execSQL("ALTER TABLE meters ADD COLUMN sharedByFamily INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE meter_readings ADD COLUMN exportReading REAL")
            db.execSQL(MARK_CUSTOM_LIMITS)
        }
    }

    val ALL = arrayOf(V1_TO_V2)
}
