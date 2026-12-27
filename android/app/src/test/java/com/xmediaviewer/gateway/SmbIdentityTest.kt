package com.xmediaviewer.gateway

import org.junit.Assert.assertEquals
import org.junit.Test

class SmbIdentityTest {
    @Test
    fun parsesPlainLocalAccount() {
        assertEquals("xmv" to null, parseSmbIdentity("xmv"))
        assertEquals("xmv" to null, parseSmbIdentity("  xmv  "))
    }

    @Test
    fun parsesDomainAccount() {
        assertEquals("xmv" to "NAS", parseSmbIdentity("NAS\\xmv"))
    }

    @Test
    fun parsesMicrosoftAccount() {
        assertEquals(
            "user@outlook.com" to "MicrosoftAccount",
            parseSmbIdentity("MicrosoftAccount\\user@outlook.com"),
        )
    }

    @Test
    fun parsesDotDomainAsLocalAccount() {
        assertEquals("xmv" to null, parseSmbIdentity(".\\xmv"))
    }

    @Test
    fun keepsMalformedBackslashIdentityUnchanged() {
        assertEquals("\\xmv" to null, parseSmbIdentity("\\xmv"))
        assertEquals("NAS\\" to null, parseSmbIdentity("NAS\\"))
        assertEquals("A\\B\\C" to null, parseSmbIdentity("A\\B\\C"))
    }
}
