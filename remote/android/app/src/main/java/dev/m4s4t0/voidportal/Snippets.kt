package dev.m4s4t0.voidportal

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** A saved prompt on the PC: /name in Workshop's prompt box. */
data class PcPrompt(val name: String, val text: String)

/**
 * Prompts used again and again, one tap away in the composer. With a PC that has saved prompts
 * (Workshop 2026.11+), those are the list and saving goes to the PC; otherwise they stay on the phone.
 */
object Snippets {
    const val MAX = 30
    const val MAX_LENGTH = 2000

    val DEFAULTS = listOf(
        "Run the tests and fix what fails.",
        "Explain what you changed and why.",
        "Commit this with a clear message.",
        "Keep going.",
        "Review this for bugs and edge cases.",
    )

    val items = MutableStateFlow(DEFAULTS)
    /** The PC's saved prompts; null until loaded, or when the PC doesn't have them. */
    val pc = MutableStateFlow<List<PcPrompt>?>(null)
    private var app: Context? = null

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("ui", Context.MODE_PRIVATE)

    fun init(ctx: Context) {
        app = ctx.applicationContext
        items.value = decode(prefs(ctx).getString("snippets", null)) ?: DEFAULTS
    }

    /** Add [text] (trimmed, at most [MAX_LENGTH] chars) at the front; a duplicate moves to the front instead. */
    fun add(list: List<String>, text: String): List<String> {
        val t = text.trim().take(MAX_LENGTH)
        if (t.isEmpty()) return list
        return (listOf(t) + list.filter { it != t }).take(MAX)
    }

    fun encode(list: List<String>): String = JsonArray(list.map(::JsonPrimitive)).toString()

    /** null when nothing was saved yet (or it is unreadable), so the defaults show. */
    fun decode(json: String?): List<String>? = try {
        json?.let { (Json.parseToJsonElement(it) as? JsonArray)?.mapNotNull { e -> (e as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank) } }
    } catch (e: Exception) {
        null
    }

    /** A name for [text] like Workshop makes them: its first words, lowercase, joined by dashes, unique among [taken]. */
    fun slug(text: String, taken: Collection<String>): String {
        val words = text.lowercase().split(Regex("[^a-z0-9]+")).filter(String::isNotEmpty).take(3)
        val base = words.joinToString("-").take(36).trimEnd('-').ifEmpty { "prompt" }
        var name = base
        var i = 2
        while (name in taken) name = "$base-${i++}"
        return name
    }

    fun decodePc(json: kotlinx.serialization.json.JsonElement?): List<PcPrompt>? = (json as? JsonArray)?.mapNotNull { e ->
        val o = e as? JsonObject ?: return@mapNotNull null
        val name = o.str("name") ?: return@mapNotNull null
        val text = o.str("text")?.takeIf(String::isNotBlank) ?: return@mapNotNull null
        PcPrompt(name, text)
    }

    fun encodePc(list: List<PcPrompt>) = JsonArray(list.map { JsonObject(mapOf("name" to JsonPrimitive(it.name), "text" to JsonPrimitive(it.text))) })

    /** Load the PC's saved prompts (quietly: the phone's own list stays when this fails). */
    suspend fun loadPc() {
        try {
            pc.value = decodePc((Portal.call("prompt.info", timeoutMs = 20_000) as? JsonObject)?.get("savedPrompts"))
        } catch (e: Exception) {
            // Not connected or an older PC: keep what we had.
        }
    }

    private suspend fun storePc(list: List<PcPrompt>) {
        Portal.call("settings.update", json("savedPrompts" to encodePc(list)))
        pc.value = list
    }

    /** Save [text]: to the PC when it keeps saved prompts, else on the phone. */
    suspend fun save(text: String) {
        val list = pc.value
        val t = text.trim().take(MAX_LENGTH)
        if (list == null) return set(add(items.value, t))
        if (t.isEmpty() || list.any { it.text == t }) return
        storePc(list + PcPrompt(slug(t, list.map { it.name }), t))
    }

    suspend fun remove(text: String) {
        val list = pc.value
        if (list == null) set(items.value.filter { it != text }) else storePc(list.filter { it.text != text })
    }

    private fun set(list: List<String>) {
        items.value = list
        app?.let { prefs(it).edit().putString("snippets", encode(list)).apply() }
    }
}
