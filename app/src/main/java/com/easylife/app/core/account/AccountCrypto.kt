package com.easylife.app.core.account

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.text.Normalizer
import java.util.Base64
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * One password, two secrets that can't be worked out from each other: [login] is what Firebase checks, [key] locks
 * the data and never leaves the device. The website (web/src/app/account.ts) does exactly the same.
 */
class AccountSecrets(val login: String, val key: ByteArray)

object AccountCrypto {
    private const val ROUNDS = 310_000
    private const val MAX_PLAIN = 30_000_000

    fun email(raw: String): String = raw.trim().lowercase()

    fun derive(email: String, password: String): AccountSecrets {
        val spec = PBEKeySpec(Normalizer.normalize(password, Normalizer.Form.NFKC).toCharArray(), "easylife:${email(email)}".toByteArray(), ROUNDS, 512)
        val bits = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        return AccountSecrets(Base64.getEncoder().encodeToString(bits.copyOfRange(0, 32)), bits.copyOfRange(32, 64))
    }

    fun secretKey(raw: ByteArray): SecretKey = SecretKeySpec(raw, "AES")

    /** gzip, then AES-256-GCM: base64(12-byte iv + ciphertext). */
    fun seal(key: SecretKey, text: String): String {
        val zipped = ByteArrayOutputStream().also { o -> GZIPOutputStream(o).use { it.write(text.toByteArray()) } }.toByteArray()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key) }
        return Base64.getEncoder().encodeToString(cipher.iv + cipher.doFinal(zipped))
    }

    /** Throws if the key is wrong or the data was changed. */
    fun open(key: SecretKey, sealed: String): String {
        val bytes = Base64.getDecoder().decode(sealed)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes, 0, 12)) }
        val zipped = cipher.doFinal(bytes, 12, bytes.size - 12)
        val out = ByteArrayOutputStream()
        GZIPInputStream(ByteArrayInputStream(zipped)).use { input ->
            val buf = ByteArray(16 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
                check(out.size() <= MAX_PLAIN) { "too large" }
            }
        }
        return out.toString("UTF-8")
    }
}

enum class SyncStep { NOTHING, UPLOAD, DOWNLOAD, ASK }

/** Decides what a sync does. Never replaces data on either side that the other has not seen, without asking. */
fun syncStep(remoteRev: Long, lastRev: Long, localChanged: Boolean, localEmpty: Boolean): SyncStep = when {
    remoteRev == 0L -> SyncStep.UPLOAD
    remoteRev == lastRev -> if (localChanged) SyncStep.UPLOAD else SyncStep.NOTHING
    localEmpty || !localChanged -> SyncStep.DOWNLOAD
    else -> SyncStep.ASK
}
