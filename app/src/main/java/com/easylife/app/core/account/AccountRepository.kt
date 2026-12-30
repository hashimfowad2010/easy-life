package com.easylife.app.core.account

import android.content.Context
import android.security.keystore.KeyProperties
import android.security.keystore.KeyProtection
import com.easylife.app.core.cloud.FirebaseGateway
import com.easylife.app.core.data.BackupStore
import com.easylife.app.core.data.RestoreResult
import com.easylife.app.core.data.db.AppDatabase
import com.easylife.app.core.data.prefs.PrefsRepository
import com.easylife.app.core.devtools.ErrorLog
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Source
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.SecretKey
import javax.inject.Inject
import javax.inject.Singleton

enum class AccountError { LOGIN, EXISTS, INPUT, OFFLINE, OFF, OTHER }

data class AccountState(val email: String? = null, val busy: Boolean = false, val conflict: Boolean = false, val synced: Boolean = false, val error: AccountError? = null)

/**
 * Optional account: the same data on every device, locked with the user's password before it is uploaded.
 * Uses its own Firebase session, so anonymous price reports and impact counts are never tied to the email.
 */
@Singleton
class AccountRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val gateway: FirebaseGateway,
    private val db: AppDatabase,
    private val prefs: PrefsRepository,
    private val errorLog: ErrorLog,
) {
    private val app: FirebaseApp? by lazy {
        if (!gateway.isConfigured) null
        else FirebaseApp.getApps(context).firstOrNull { it.name == NAME } ?: FirebaseApp.initializeApp(context, FirebaseApp.getInstance().options, NAME)
    }
    private val auth get() = app?.let { FirebaseAuth.getInstance(it) }
    private val mutex = Mutex()
    private val _state = MutableStateFlow(AccountState())
    val state: StateFlow<AccountState> = _state.asStateFlow()

    fun refresh() {
        _state.value = _state.value.copy(email = auth?.currentUser?.email)
    }

    suspend fun logIn(email: String, password: String, create: Boolean) = run {
        val a = auth ?: return@run fail(AccountError.OFF)
        if (!android.util.Patterns.EMAIL_ADDRESS.matcher(AccountCrypto.email(email)).matches() || password.length < 8) return@run fail(AccountError.INPUT)
        val secrets = withContext(Dispatchers.Default) { AccountCrypto.derive(email, password) }
        val address = AccountCrypto.email(email)
        if (create) a.createUserWithEmailAndPassword(address, secrets.login).await() else a.signInWithEmailAndPassword(address, secrets.login).await()
        // Android's keystore keeps the key: the app can use it, but nothing can read it out.
        keyStore().setEntry(
            NAME, KeyStore.SecretKeyEntry(AccountCrypto.secretKey(secrets.key)),
            KeyProtection.Builder(KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build(),
        )
        prefs.setSyncMark(0, "")
        _state.value = AccountState(email = address, busy = true)
        step(null)
    }

    /** [keepDevice]: the user's answer when both sides changed; null = decide, or ask. */
    suspend fun sync(keepDevice: Boolean? = null) {
        if (auth?.currentUser == null) return
        run { step(keepDevice) }
    }

    suspend fun logOut() {
        auth?.signOut()
        runCatching { keyStore().deleteEntry(NAME) }
        prefs.setSyncMark(0, "")
        _state.value = AccountState()
    }

    suspend fun deleteAccount() = run {
        val user = auth?.currentUser ?: return@run
        doc(user.uid).delete().await()
        user.delete().await()
        logOut()
    }

    private suspend fun step(keepDevice: Boolean?) {
        val uid = auth?.currentUser?.uid ?: return
        val key = keyStore().getKey(NAME, null) as? SecretKey ?: return logOut()
        val remote = doc(uid).get(Source.SERVER).await()
        val rev = if (remote.exists()) remote.getLong("rev") ?: 0 else 0
        val (lastRev, lastHash) = prefs.syncMark()
        val tables = export()
        val hash = hash(tables)
        val empty = USER_TABLES.all { (tables.optJSONArray(it)?.length() ?: 0) == 0 }
        val step = when (keepDevice) {
            true -> SyncStep.UPLOAD
            false -> SyncStep.DOWNLOAD
            null -> syncStep(rev, lastRev, hash != lastHash, empty)
        }
        when (step) {
            SyncStep.NOTHING -> Unit
            SyncStep.UPLOAD -> {
                val text = JSONObject().put("app", "Easy Life").put("schema", AppDatabase.VERSION).put("tables", tables).toString()
                val data = AccountCrypto.seal(key, text)
                check(data.length < MAX_DATA) { "account data too large: ${data.length}" }
                // The rules accept exactly the next revision, so two devices can't overwrite each other unseen.
                doc(uid).set(mapOf("v" to 1, "rev" to rev + 1, "data" to data, "from" to "android", "updatedAt" to FieldValue.serverTimestamp())).await()
                prefs.setSyncMark(rev + 1, hash)
            }
            SyncStep.DOWNLOAD -> {
                val result = BackupStore(db).restore(AccountCrypto.open(key, remote.getString("data").orEmpty()), onlyTablesInFile = true)
                check(result is RestoreResult.Restored) { "account data: $result" }
                prefs.afterRestore()
                prefs.setSyncMark(rev, hash(export()))
            }
            SyncStep.ASK -> {
                _state.value = _state.value.copy(conflict = true)
                return
            }
        }
        _state.value = _state.value.copy(conflict = false, synced = true)
    }

    private suspend fun run(block: suspend () -> Unit) = mutex.withLock {
        _state.value = _state.value.copy(busy = true, error = null, synced = false)
        try {
            withContext(Dispatchers.IO) { block() }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorLog.record("account", e)
            fail(
                when {
                    e is FirebaseNetworkException || (e as? FirebaseFirestoreException)?.code == FirebaseFirestoreException.Code.UNAVAILABLE -> AccountError.OFFLINE
                    e is FirebaseAuthUserCollisionException -> AccountError.EXISTS
                    e is FirebaseAuthInvalidUserException || e is FirebaseAuthInvalidCredentialsException -> AccountError.LOGIN
                    (e as? FirebaseAuthException)?.errorCode == "ERROR_OPERATION_NOT_ALLOWED" ||
                        (e as? FirebaseFirestoreException)?.code == FirebaseFirestoreException.Code.PERMISSION_DENIED -> AccountError.OFF
                    else -> AccountError.OTHER
                },
            )
        } finally {
            _state.value = _state.value.copy(busy = false, email = auth?.currentUser?.email)
        }
    }

    private fun fail(e: AccountError) {
        _state.value = _state.value.copy(error = e)
    }

    private fun doc(uid: String) = FirebaseFirestore.getInstance(app!!).collection("accounts").document(uid)
    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    /** Bank message texts, other people's prices, impact counts and demo rows stay behind. */
    private fun export(): JSONObject {
        val all = BackupStore(db).export().first
        val out = JSONObject()
        for (name in all.keys().asSequence().toList().sorted()) {
            if (name in LOCAL_ONLY) continue
            val rows = all.getJSONArray(name)
            val keep = JSONArray()
            for (i in 0 until rows.length()) {
                val row = rows.getJSONObject(i)
                if (row.optInt("isDemo") == 1 || (name == "price_reports" && row.optInt("isMine") == 0)) continue
                if (name == "review_items") row.put("payload", JSONObject.NULL)
                keep.put(row)
            }
            out.put(name, keep)
        }
        return out
    }

    private fun hash(tables: JSONObject): String =
        MessageDigest.getInstance("SHA-256").digest(tables.toString().toByteArray()).joinToString("") { "%02x".format(it) }

    private companion object {
        const val NAME = "account"
        const val MAX_DATA = 1_000_000
        val LOCAL_ONLY = setOf("raw_messages", "impact_events")
        val USER_TABLES = listOf("meters", "bills", "transactions", "shopping_lists", "saved_documents", "accounts", "custom_limits", "appliances")
    }
}
