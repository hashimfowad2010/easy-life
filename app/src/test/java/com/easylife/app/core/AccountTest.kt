package com.easylife.app.core

import com.easylife.app.core.account.AccountCrypto
import com.easylife.app.core.account.SyncStep
import com.easylife.app.core.account.syncStep
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFails

/** The account must open the same way in the app and on the website (see web/src/app/account.test.ts). */
class AccountTest {
    @Test
    fun sameSecretsAsTheWebsite() {
        val s = AccountCrypto.derive(" Ali@Example.com ", "Meri-Bijli-اردو1")
        val hex = (Base64.getDecoder().decode(s.login) + s.key).joinToString("") { "%02x".format(it) }
        assertEquals("c53b45c9cfb750199302e1568d8a6f2fb5c0077fbddaa74e7c931a70afe140eac502767eb647f9c7f4c0335fa19af44c258f661458366bc89274ed93e571c812", hex)
    }

    @Test
    fun locksAndOpens() {
        val key = AccountCrypto.secretKey(ByteArray(32) { 7 })
        val text = "بل Rs 3,872"
        val locked = AccountCrypto.seal(key, text)
        assertEquals(text, AccountCrypto.open(key, locked))
        assertEquals(text, AccountCrypto.open(key, "AwMDAwMDAwMDAwMDOnWrA1ooXkJ6SvjtCTF0Tr2NYl46EC1hLyCTM8voQLixH2SFyIRpjFm1Ed080rXUEw=="))
        assertFails { AccountCrypto.open(AccountCrypto.secretKey(ByteArray(32) { 8 }), locked) }
        assertFails { AccountCrypto.open(key, locked.replaceRange(20, 21, if (locked[20] == 'A') "B" else "A")) }
    }

    @Test
    fun asksBeforeReplacingAnythingUnseen() {
        assertEquals(
            listOf(SyncStep.UPLOAD, SyncStep.NOTHING, SyncStep.UPLOAD, SyncStep.DOWNLOAD, SyncStep.DOWNLOAD, SyncStep.ASK),
            listOf(syncStep(0, 0, true, false), syncStep(3, 3, false, false), syncStep(3, 3, true, false), syncStep(4, 3, false, false), syncStep(4, 0, true, true), syncStep(4, 3, true, false)),
        )
    }
}
