package com.kromaoptics.app.ui

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kromaoptics.app.optics.CameraGlRenderer
import com.kromaoptics.app.optics.KromaPluginManifest
import com.kromaoptics.app.optics.PluginRepository

private val AmberSignal = Color(0xFFF2B705)
private val PanelBg = Color(0xFF0B0B0E)
private val CardBorder = Color(0x22FFFFFF)

@Composable
fun PluginStudioScreen(
    customPlugins: List<KromaPluginManifest>,
    onInstallPlugin: (KromaPluginManifest) -> Unit,
    onDeletePlugin: (String) -> Unit,
    onOpenInViewfinder: (String) -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    var userIdea by remember { mutableStateOf("") }
    var copied by remember { mutableStateOf(false) }
    var codeInput by remember { mutableStateOf("") }
    var statusText by remember { mutableStateOf<String?>(null) }
    var statusIsError by remember { mutableStateOf(false) }

    val specDocument = remember(userIdea) {
        PluginRepository.generateAiSdkSpecDocument(userIdea)
    }

    val openFileLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            try {
                val content = context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
                if (!content.isNullOrBlank()) {
                    codeInput = content
                    statusText = null
                }
            } catch (e: Exception) {
                statusIsError = true
                statusText = "Could not read selected file: ${e.message}"
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF050505))
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "Filter Plugin Studio",
            color = Color.White,
            fontSize = 22.sp,
            fontWeight = FontWeight.Bold
        )
        Text(
            text = "Export the Kroma SDK prompt to any external AI, paste or import the returned JSON/GLSL shader, and run it live on OpenGL ES.",
            color = Color(0xFFA1A1AA),
            fontSize = 13.sp,
            lineHeight = 19.sp
        )

        // Section 1: Export Prompt & Spec
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(PanelBg, RoundedCornerShape(12.dp))
                .border(1.dp, CardBorder, RoundedCornerShape(12.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(
                text = "01. Export Prompt & Spec File",
                color = Color.White,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold
            )

            OutlinedTextField(
                value = userIdea,
                onValueChange = { userIdea = it },
                label = { Text("Filter Idea (optional)", fontSize = 12.sp) },
                placeholder = { Text("Leave blank so the AI invents an original filter", fontSize = 12.sp) },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = AmberSignal,
                    unfocusedBorderColor = CardBorder,
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White
                ),
                modifier = Modifier.fillMaxWidth()
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = {
                        clipboard.setText(AnnotatedString(specDocument))
                        copied = true
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = AmberSignal, contentColor = Color.Black),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        if (copied) Icons.Default.Check else Icons.Default.ContentCopy,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(if (copied) "Copied" else "Copy Prompt", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }

                OutlinedButton(
                    onClick = {
                        val sendIntent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, "Kroma Optics GLSL Filter SDK")
                            putExtra(Intent.EXTRA_TEXT, specDocument)
                        }
                        context.startActivity(Intent.createChooser(sendIntent, "Send Prompt to AI App"))
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Share, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Share Spec", color = Color.White, fontSize = 12.sp)
                }
            }
        }

        // Section 2: Import Code or File & Compile on EGL
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(PanelBg, RoundedCornerShape(12.dp))
                .border(1.dp, CardBorder, RoundedCornerShape(12.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(
                text = "02. Import AI Code or File",
                color = Color.White,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = { openFileLauncher.launch(arrayOf("application/json", "text/*")) },
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Pick File", color = Color.White, fontSize = 12.sp)
                }
                OutlinedButton(
                    onClick = {
                        codeInput = PluginRepository.exampleManifest.toJsonString()
                        statusText = null
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Text("Load Example", color = AmberSignal, fontSize = 12.sp)
                }
            }

            OutlinedTextField(
                value = codeInput,
                onValueChange = {
                    codeInput = it
                    statusText = null
                },
                placeholder = {
                    Text(
                        "Paste JSON manifest or GLSL void main() { ... }",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace
                    )
                },
                textStyle = TextStyle(
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp,
                    color = Color.White
                ),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = AmberSignal,
                    unfocusedBorderColor = CardBorder,
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(170.dp)
            )

            statusText?.let { msg ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            if (statusIsError) Color(0x26EF4444) else Color(0x2610B981),
                            RoundedCornerShape(8.dp)
                        )
                        .border(
                            1.dp,
                            if (statusIsError) Color(0x66EF4444) else Color(0x6610B981),
                            RoundedCornerShape(8.dp)
                        )
                        .padding(10.dp)
                ) {
                    Text(
                        text = msg,
                        color = if (statusIsError) Color(0xFFFCA5A5) else Color(0xFF6EE7B7),
                        fontSize = 12.sp
                    )
                }
            }

            Button(
                onClick = {
                    val parsed = PluginRepository.parseInput(codeInput)
                    parsed.onFailure { err ->
                        statusIsError = true
                        statusText = err.message ?: "Invalid input"
                    }.onSuccess { manifest ->
                        val check = CameraGlRenderer.validateGlslOnEgl(manifest.fragmentShader)
                        check.onFailure { err ->
                            statusIsError = true
                            statusText = "OpenGL ES Compile Error: ${err.message}"
                        }.onSuccess {
                            onInstallPlugin(manifest)
                            statusIsError = false
                            statusText = "Installed \"${manifest.name}\" and compiled cleanly on GPU."
                        }
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = AmberSignal, contentColor = Color.Black),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text("Compile & Install Filter", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
            }
        }

        // Section 3: Installed Custom Filters
        Text(
            text = "Installed Custom Filters (${customPlugins.size})",
            color = Color.White,
            fontSize = 16.sp,
            fontWeight = FontWeight.SemiBold
        )

        if (customPlugins.isEmpty()) {
            Text(
                text = "No custom filters installed yet. Tap Load Example above to test compiling one.",
                color = Color(0xFF71717A),
                fontSize = 12.sp
            )
        } else {
            customPlugins.forEach { plugin ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(PanelBg, RoundedCornerShape(10.dp))
                        .border(1.dp, CardBorder, RoundedCornerShape(10.dp))
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clickable { onOpenInViewfinder(plugin.id) }
                    ) {
                        Text(plugin.name, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                        Text(plugin.shortNote, color = Color(0xFFA1A1AA), fontSize = 11.sp)
                    }

                    Row {
                        IconButton(onClick = {
                            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                                type = "application/json"
                                putExtra(Intent.EXTRA_TEXT, plugin.toJsonString())
                            }
                            context.startActivity(Intent.createChooser(sendIntent, "Export Plugin JSON"))
                        }) {
                            Icon(Icons.Default.Share, contentDescription = "Share", tint = Color.White)
                        }
                        IconButton(onClick = { onDeletePlugin(plugin.id) }) {
                            Icon(Icons.Default.Delete, contentDescription = "Delete", tint = Color(0xFFF87171))
                        }
                    }
                }
            }
        }
    }
}
