package dev.m4s4t0.voidportal.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.m4s4t0.voidportal.Portal
import dev.m4s4t0.voidportal.PortalError
import dev.m4s4t0.voidportal.arr
import dev.m4s4t0.voidportal.bool
import dev.m4s4t0.voidportal.json
import dev.m4s4t0.voidportal.obj
import dev.m4s4t0.voidportal.str
import dev.m4s4t0.voidportal.strs
import dev.m4s4t0.voidportal.tr
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** The built-in profiles' names in the app's language (their instructions stay English: they go to the model). */
fun builtinProfileName(id: String): String? = when (id) {
    "careful" -> tr("Careful engineer")
    "prototyper" -> tr("Fast prototyper")
    "reviewer" -> tr("Code reviewer")
    "debugger" -> tr("Debugger")
    "architect" -> tr("Architect")
    "refactorer" -> tr("Refactorer")
    "tester" -> tr("Test writer")
    "security" -> tr("Security auditor")
    "performance" -> tr("Performance tuner")
    "docs" -> tr("Documentation writer")
    "mentor" -> tr("Teacher")
    "terse" -> tr("Terse")
    "migrator" -> tr("Upgrade and migration")
    "release" -> tr("Release manager")
    "accessibility" -> tr("Accessibility")
    "i18n" -> tr("Translator")
    "android" -> tr("Android developer")
    "ios" -> tr("iOS developer")
    "web-frontend" -> tr("Web frontend")
    "backend" -> tr("Backend developer")
    "node" -> tr("Node.js and TypeScript")
    "python" -> tr("Python developer")
    "rust" -> tr("Rust developer")
    "go" -> tr("Go developer")
    "devops" -> tr("DevOps and CI")
    "database" -> tr("Database expert")
    "data" -> tr("Data analyst")
    "ml" -> tr("Machine learning")
    "gamedev" -> tr("Game developer")
    "cloudflare" -> tr("Cloudflare Workers")
    "shell" -> tr("Shell and Linux")
    "creative" -> tr("Creative coder")
    else -> null
}

private fun groupLabel(group: String?): String = when (group) {
    "work" -> tr("Ways of working")
    "quality" -> tr("Quality")
    "platform" -> tr("Platforms and languages")
    "style" -> tr("Style")
    else -> group ?: ""
}

/** What the PC's prompt.info says: the profiles (built-in and the user's own, minus hidden ones) and the global instructions. */
class PromptInfo(val raw: JsonObject) {
    val profiles: List<JsonObject> = raw.arr("profiles")
    private val builtins: List<JsonObject> = raw.arr("builtins")
    val groups: List<String> = raw.strs("groups")

    /** A profile's name to show: built-ins the user has not renamed are translated. */
    fun name(id: String?): String? {
        val p = profiles.firstOrNull { it.str("id") == id } ?: builtins.firstOrNull { it.str("id") == id } ?: return null
        val original = builtins.firstOrNull { it.str("id") == id }?.str("name")
        return if (original != null && original == p.str("name")) builtinProfileName(id!!) ?: p.str("name") else p.str("name")
    }
}

/** Loads prompt.info from the PC; null until it answers (or when an older VOID Workshop does not know it). */
@Composable
fun rememberPromptInfo(key: Any? = Unit): PromptInfo? {
    var info by remember { mutableStateOf<PromptInfo?>(null) }
    LaunchedEffect(key) { info = runCatching { PromptInfo(Portal.call("prompt.info") as JsonObject) }.getOrNull() }
    return info
}

/**
 * A profile drop-down: the special choices first (value to label, e.g. null to "Project default"), then the
 * profiles by group.
 */
@Composable
fun ProfilePicker(info: PromptInfo, value: String?, specials: List<Pair<String?, String>>, modifier: Modifier = Modifier, onPick: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val label = specials.firstOrNull { it.first == value }?.second ?: info.name(value) ?: value ?: ""
    Box(modifier) {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
            Text(label, Modifier.weight(1f), maxLines = 1)
            Icon(Icons.Default.ArrowDropDown, null)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for ((v, l) in specials) DropdownMenuItem(text = { Text(l) }, onClick = { open = false; onPick(v) })
            for (g in info.groups + "") {
                val inGroup = info.profiles.filter { (it.str("group") ?: "") == g || (g == "" && it.str("group") !in info.groups) }
                if (inGroup.isEmpty()) continue
                Text(if (g == "") tr("Yours") else groupLabel(g), color = Void.dim, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                for (p in inGroup) {
                    val id = p.str("id") ?: continue
                    DropdownMenuItem(text = { Text(info.name(id) ?: id) }, onClick = { open = false; onPick(id) })
                }
            }
        }
    }
}

/**
 * Instructions & profiles on the PC: your own instructions for every task, the default profile, one project's
 * instructions and profile, which profiles show up, and a preview of what a new task's agent is told.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PromptScreen(onBack: () -> Unit) {
    val state by Portal.state.collectAsState()
    val snack = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var reload by remember { mutableStateOf(0) }
    val info = rememberPromptInfo(reload)
    val projects = state?.arr("projects") ?: emptyList()
    var root by remember { mutableStateOf(projects.firstOrNull()?.str("path")) }

    fun run(done: String, block: suspend () -> Unit) {
        scope.launch {
            try {
                block()
                reload++
                snack.showSnackbar(done)
            } catch (e: PortalError) {
                snack.showSnackbar(e.message ?: tr("The PC refused the change"))
            }
        }
    }

    Scaffold(
        containerColor = Color.Transparent,
        snackbarHost = { SnackbarHost(snack) },
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Back")) } },
                title = { Text(tr("Instructions & profiles")) },
            )
        },
    ) { pad ->
        if (info == null) {
            Box(Modifier.fillMaxSize().padding(pad).padding(24.dp)) { Text(UPDATE_PC, color = Void.dim) }
            return@Scaffold
        }
        Column(Modifier.fillMaxSize().padding(pad).padding(horizontal = 16.dp).imePadding().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            SectionTitle(tr("Your instructions"))
            Card {
                val saved = info.raw.str("customInstructions") ?: ""
                var text by remember(saved) { mutableStateOf(saved) }
                Text(tr("Added to the system prompt of every task, in every project. Applies to new sessions."), color = Void.dim, fontSize = 12.sp)
                OutlinedTextField(value = text, onValueChange = { text = it.take(20_000) }, modifier = Modifier.fillMaxWidth(), minLines = 4, placeholder = { Text(tr("e.g. \"Use British English in comments. Prefer pnpm. Never touch the deploy folder.\"")) })
                Button(onClick = { run(tr("Saved")) { Portal.call("settings.update", json("customInstructions" to text)) } }, enabled = text != saved) { Text(tr("Save")) }
                Text(tr("Default profile"), fontWeight = FontWeight.Medium, fontSize = 14.sp)
                ProfilePicker(info, info.raw.str("defaultProfile").orEmpty(), listOf("" to tr("None"))) { id ->
                    run(tr("Saved")) { Portal.call("settings.update", json("defaultProfile" to (id ?: ""))) }
                }
            }

            if (projects.isNotEmpty()) {
                SectionTitle(tr("Project"))
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (p in projects) {
                        val path = p.str("path") ?: continue
                        FilterChip(selected = root == path, onClick = { root = path }, label = { Text(p.str("name") ?: projectName(path)) })
                    }
                }
                root?.let { r -> ProjectPrompt(r, info, projects.firstOrNull { it.str("path") == r }?.str("name") ?: projectName(r), ::run) }
            }

            SectionTitle(tr("Agent profiles"))
            Card {
                Text(
                    tr("A profile adds instructions for how the agent works: a reviewer, a careful engineer, an Android developer… Pick one per task under the prompt box, per project above, or a default here. Profiles only add instructions; approvals, the sandbox and blocks stay the same."),
                    color = Void.dim,
                    fontSize = 12.sp,
                )
                ProfileList(info, state?.obj("settings")?.strs("hiddenProfiles") ?: emptyList(), ::run)
            }
            Box(Modifier.padding(bottom = 32.dp))
        }
    }
}

@Composable
private fun ProjectPrompt(root: String, info: PromptInfo, name: String, run: (String, suspend () -> Unit) -> Unit) {
    var loaded by remember(root) { mutableStateOf<JsonObject?>(null) }
    var text by remember(root) { mutableStateOf("") }
    var profile by remember(root) { mutableStateOf("") }
    var preview by remember(root) { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(root) {
        loaded = runCatching { Portal.call("project.prompt", json("root" to root)) as JsonObject }.getOrNull()
        text = loaded?.str("instructions") ?: ""
        profile = loaded?.str("profile") ?: ""
    }
    Card {
        Text(tr("Instructions for {name}", "name" to name), fontWeight = FontWeight.Medium)
        Text(tr("Added after your own instructions, only in this project."), color = Void.dim, fontSize = 12.sp)
        OutlinedTextField(value = text, onValueChange = { text = it.take(20_000) }, modifier = Modifier.fillMaxWidth(), minLines = 3, placeholder = { Text(tr("e.g. \"This is a Kotlin app; build with ./gradlew assembleDebug.\"")) })
        Text(tr("Profile for new tasks in this project"), fontSize = 14.sp)
        ProfilePicker(info, profile, listOf("" to tr("The default profile"))) { profile = it ?: "" }
        val changed = loaded != null && (text != (loaded?.str("instructions") ?: "") || profile != (loaded?.str("profile") ?: ""))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    run(tr("Project instructions saved. Applies to new tasks.")) {
                        loaded = Portal.call("project.setPrompt", json("root" to root, "instructions" to text, "profile" to profile)) as JsonObject
                    }
                },
                enabled = changed,
            ) { Text(tr("Save")) }
            OutlinedButton(onClick = {
                scope.launch { preview = runCatching { (Portal.call("prompt.preview", json("root" to root)) as JsonObject).str("text") }.getOrElse { it.message } }
            }) { Text(tr("Preview")) }
        }
        preview?.let {
            Text(tr("What Workshop adds to the agent's system prompt for a new task in this project (after Claude Code's own prompt)."), color = Void.dim, fontSize = 12.sp)
            SelectionContainer {
                Text(
                    it,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Void.bg).padding(10.dp),
                )
            }
        }
    }
}

/** Every profile with a switch to show or hide it in the pickers; tap one to read its instructions. */
@Composable
private fun ProfileList(info: PromptInfo, hidden: List<String>, run: (String, suspend () -> Unit) -> Unit) {
    var open by remember { mutableStateOf<String?>(null) }
    // Hidden built-ins are left out of info.profiles: list them from the built-ins.
    val all = info.profiles + info.raw.arr("builtins").filter { b -> info.profiles.none { it.str("id") == b.str("id") } }
    for (g in info.groups + "") {
        val inGroup = all.filter { (it.str("group") ?: "") == g || (g == "" && it.str("group") !in info.groups) }
        if (inGroup.isEmpty()) continue
        Text(if (g == "") tr("Yours") else groupLabel(g), color = Void.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
        for (p in inGroup) {
            val id = p.str("id") ?: continue
            val shown = id !in hidden
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { open = if (open == id) null else id }.padding(vertical = 4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(info.name(id) ?: id, color = if (shown) Void.text else Void.dim, fontSize = 14.sp)
                        if (p.bool("edited") == true) Text(tr("Edited"), color = Void.violet, fontSize = 11.sp)
                    }
                    Switch(checked = shown, onCheckedChange = { on ->
                        val next = if (on) hidden - id else hidden + id
                        run(if (on) tr("Show") else tr("Hidden")) {
                            Portal.call("settings.update", json("hiddenProfiles" to JsonArray(next.map { JsonPrimitive(it) })))
                            Portal.refresh()
                        }
                    })
                }
                if (open == id) Text(p.str("instructions") ?: "", color = Void.dim, fontSize = 12.sp)
            }
        }
    }
    Text(tr("Edit profiles in VOID Workshop on the PC."), color = Void.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
}
