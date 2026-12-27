package com.xmediaviewer.gateway

/** Parsed HTTP Range header for a single byte range. */
sealed class RangeResult {
    object None : RangeResult()
    data class Partial(val start: Long, val endInclusive: Long) : RangeResult()
    object Invalid : RangeResult()
}

object HttpRange {
    /**
     * Parses a Range header against a resource of [size] bytes.
     * - Missing / non-bytes unit / multi-range -> None (serve full 200).
     * - Malformed or unsatisfiable range -> Invalid (416).
     */
    fun parse(header: String?, size: Long): RangeResult {
        if (header.isNullOrBlank()) return RangeResult.None
        val trimmed = header.trim()
        if (!trimmed.startsWith("bytes=", ignoreCase = true)) return RangeResult.None
        val spec = trimmed.substring(6).trim()
        if (spec.isEmpty()) return RangeResult.Invalid
        if (spec.contains(",")) return RangeResult.None
        val dash = spec.indexOf('-')
        if (dash < 0) return RangeResult.Invalid
        val startStr = spec.substring(0, dash).trim()
        val endStr = spec.substring(dash + 1).trim()
        if (size <= 0) return RangeResult.Invalid

        if (startStr.isEmpty()) {
            // Suffix range: last N bytes.
            val suffix = endStr.toLongOrNull() ?: return RangeResult.Invalid
            if (suffix <= 0) return RangeResult.Invalid
            val start = if (suffix >= size) 0L else size - suffix
            return RangeResult.Partial(start, size - 1)
        }

        val start = startStr.toLongOrNull() ?: return RangeResult.Invalid
        if (start < 0 || start >= size) return RangeResult.Invalid
        var end = if (endStr.isEmpty()) size - 1 else (endStr.toLongOrNull() ?: return RangeResult.Invalid)
        if (end < start) return RangeResult.Invalid
        if (end >= size) end = size - 1
        return RangeResult.Partial(start, end)
    }
}
