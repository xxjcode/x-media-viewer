package com.xmediaviewer.gateway

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HttpRangeTest {
    @Test
    fun missingOrForeignHeaderServesFull() {
        assertTrue(HttpRange.parse(null, 100) is RangeResult.None)
        assertTrue(HttpRange.parse("", 100) is RangeResult.None)
        assertTrue(HttpRange.parse("items=0-10", 100) is RangeResult.None)
        assertTrue(HttpRange.parse("bytes=0-9, 20-29", 100) is RangeResult.None)
    }

    @Test
    fun parsesStandardRanges() {
        assertEquals(RangeResult.Partial(0, 9), HttpRange.parse("bytes=0-9", 100))
        assertEquals(RangeResult.Partial(5, 99), HttpRange.parse("bytes=5-", 100))
        assertEquals(RangeResult.Partial(90, 99), HttpRange.parse("bytes=-10", 100))
        assertEquals(RangeResult.Partial(0, 99), HttpRange.parse("bytes=-500", 100))
        assertEquals(RangeResult.Partial(90, 99), HttpRange.parse("bytes=90-500", 100))
    }

    @Test
    fun rejectsUnsatisfiableOrMalformedRanges() {
        assertTrue(HttpRange.parse("bytes=100-", 100) is RangeResult.Invalid)
        assertTrue(HttpRange.parse("bytes=50-40", 100) is RangeResult.Invalid)
        assertTrue(HttpRange.parse("bytes=-0", 100) is RangeResult.Invalid)
        assertTrue(HttpRange.parse("bytes=abc-def", 100) is RangeResult.Invalid)
        assertTrue(HttpRange.parse("bytes=0-10", 0) is RangeResult.Invalid)
        assertTrue(HttpRange.parse("bytes=", 100) is RangeResult.Invalid)
    }
}
