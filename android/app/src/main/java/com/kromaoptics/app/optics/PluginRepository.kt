package com.kromaoptics.app.optics

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class KromaPluginManifest(
    val id: String,
    val name: String,
    val category: String,
    val shortNote: String,
    val principle: String,
    val formulaLabel: String,
    val params: List<FilterParamSpec>,
    val fragmentShader: String,
    val createdAt: Long = System.currentTimeMillis()
) {
    fun toFilterSpec(): OpticalFilterSpec = OpticalFilterSpec(
        id = id,
        name = name,
        category = category,
        shortNote = shortNote,
        principle = principle,
        formulaLabel = formulaLabel,
        params = params,
        isCustom = true
    )

    fun toJsonString(): String {
        val paramsArr = JSONArray()
        params.forEach { p ->
            paramsArr.put(JSONObject().apply {
                put("key", p.key)
                put("label", p.label)
                put("unit", p.unit)
                put("min", p.min.toDouble())
                put("max", p.max.toDouble())
                put("step", 0.01)
                put("defaultValue", p.defaultValue.toDouble())
            })
        }
        return JSONObject().apply {
            put("schemaVersion", 1)
            put("id", id)
            put("name", name)
            put("category", category)
            put("shortNote", shortNote)
            put("principle", principle)
            put("formulaLabel", formulaLabel)
            put("params", paramsArr)
            put("fragmentShader", fragmentShader)
            put("createdAt", createdAt)
        }.toString(2)
    }
}

object PluginRepository {
    private const val PREFS_NAME = "kroma_optics_plugins"
    private const val KEY_LIST = "custom_plugins_json"

    val exampleManifest = KromaPluginManifest(
        id = "custom-schlieren-airglow",
        name = "Schlieren Airglow",
        category = "Physical",
        shortNote = "Visualizes simulated heat-plume refraction & acoustic density waves",
        principle = "Inspired by Schlieren optical photography used in aerodynamics, computing directional spatial gradients and temporal air-density ripples.",
        formulaLabel = "I = I₀ + k·(∂²n/∂x²)",
        params = listOf(
            FilterParamSpec("p1", "Knife-Edge Gain", "x", 0.1f, 1f, 0.68f),
            FilterParamSpec("p2", "Wave Angle", "rad", 0f, 1f, 0.35f),
            FilterParamSpec("p3", "Thermal Drift", "Hz", 0f, 1f, 0.45f)
        ),
        fragmentShader = """void main() {
  vec3 live = texture2D(u_current, v_uv).rgb;
  vec3 past = sampleTemporal(v_uv, 2.5).rgb;
  float angle = u_p2 * 6.28318;
  vec2 knife = vec2(cos(angle), sin(angle));

  vec2 grad = sobelGrad(v_uv);
  float schlieren = dot(grad, knife) * (2.5 + u_p1 * 6.5);

  float plume = sin(v_uv.x * 26.0 + u_time * (1.0 + u_p3 * 3.0) + luma(live) * 5.0);
  float motion = length(live - past);
  float density = schlieren + plume * (0.08 + motion * 1.4) * u_p1;

  vec3 warmAir = vec3(1.0, 0.78, 0.25) * max(density, 0.0);
  vec3 coolAir = vec3(0.22, 0.65, 1.0) * max(-density, 0.0);
  vec3 outCol = live * 0.35 + warmAir + coolAir;

  gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
}"""
    )

    fun loadPlugins(context: Context): List<KromaPluginManifest> {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_LIST, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    parseJsonObject(arr.getJSONObject(i))?.let { add(it) }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun savePlugins(context: Context, plugins: List<KromaPluginManifest>) {
        val arr = JSONArray()
        plugins.forEach { p -> arr.put(JSONObject(p.toJsonString())) }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_LIST, arr.toString())
            .apply()
    }

    fun parseInput(rawInput: String): Result<KromaPluginManifest> {
        var cleaned = rawInput.trim()
        if (cleaned.isEmpty()) {
            return Result.failure(IllegalArgumentException("Paste a plugin JSON manifest or GLSL code first."))
        }

        val fenceRegex = Regex("""```(?:json|glsl|c|cpp)?\s*([\s\S]*?)```""", RegexOption.IGNORE_CASE)
        fenceRegex.find(cleaned)?.groupValues?.getOrNull(1)?.let {
            cleaned = it.trim()
        }

        if (cleaned.startsWith("{")) {
            return try {
                val obj = JSONObject(cleaned)
                val manifest = parseJsonObject(obj)
                    ?: return Result.failure(IllegalArgumentException("JSON is missing fragmentShader."))
                Result.success(manifest)
            } catch (e: Exception) {
                Result.failure(IllegalArgumentException("Invalid JSON syntax: ${e.message}"))
            }
        }

        if (cleaned.contains("void main")) {
            val id = slugifyId("custom-glsl")
            return Result.success(
                KromaPluginManifest(
                    id = id,
                    name = "Custom GLSL Shader",
                    category = "Custom",
                    shortNote = "Direct GLSL fragment shader import",
                    principle = "Custom GLSL ES 1.00 shader running in real time on OpenGL ES.",
                    formulaLabel = "GLSL ES 1.00",
                    params = listOf(
                        FilterParamSpec("p1", "Param 1 (u_p1)", "", 0f, 1f, 0.5f),
                        FilterParamSpec("p2", "Param 2 (u_p2)", "", 0f, 1f, 0.5f),
                        FilterParamSpec("p3", "Param 3 (u_p3)", "", 0f, 1f, 0.5f)
                    ),
                    fragmentShader = cleaned
                )
            )
        }

        return Result.failure(IllegalArgumentException("Paste valid Kroma JSON or GLSL containing void main()."))
    }

    private fun parseJsonObject(obj: JSONObject): KromaPluginManifest? {
        val shader = obj.optString("fragmentShader", "").trim()
        if (shader.isEmpty()) return null

        val name = obj.optString("name", "Custom Filter").ifBlank { "Custom Filter" }
        val existingId = obj.optString("id", "")
        val id = if (existingId.startsWith("custom-")) existingId else slugifyId(name)
        val category = obj.optString("category", "Custom").ifBlank { "Custom" }
        val shortNote = obj.optString("shortNote", "Custom AI GLSL filter")
        val principle = obj.optString("principle", "Custom GPU shader compiled natively on device.")
        val formula = obj.optString("formulaLabel", "GLSL ES 1.00")

        val paramsArr = obj.optJSONArray("params")
        val keys = listOf("p1", "p2", "p3")
        val params = keys.mapIndexed { idx, key ->
            val pObj = paramsArr?.optJSONObject(idx)
            val min = pObj?.optDouble("min", 0.0)?.toFloat() ?: 0f
            val rawMax = pObj?.optDouble("max", 1.0)?.toFloat() ?: 1f
            val max = if (rawMax > min) rawMax else min + 1f
            val def = (pObj?.optDouble("defaultValue", ((min + max) * 0.5))?.toFloat() ?: 0.5f)
                .coerceIn(min, max)
            FilterParamSpec(
                key = key,
                label = pObj?.optString("label", "Param ${idx + 1}")?.ifBlank { "Param ${idx + 1}" }
                    ?: "Param ${idx + 1}",
                unit = pObj?.optString("unit", "") ?: "",
                min = min,
                max = max,
                defaultValue = def
            )
        }

        return KromaPluginManifest(
            id = id,
            name = name,
            category = category,
            shortNote = shortNote,
            principle = principle,
            formulaLabel = formula,
            params = params,
            fragmentShader = shader,
            createdAt = obj.optLong("createdAt", System.currentTimeMillis())
        )
    }

    private fun slugifyId(name: String): String {
        val base = name.lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-').take(28)
        val suffix = (System.currentTimeMillis() % 10000).toString(36)
        return "custom-${base.ifEmpty { "shader" }}-$suffix"
    }

    fun generateAiSdkSpecDocument(userIdea: String): String {
        val ideaSection = if (userIdea.trim().isNotEmpty()) {
            """USER REQUESTED FILTER IDEA:
"${userIdea.trim()}"
Build this exact visual and mathematical concept."""
        } else {
            """NO SPECIFIC IDEA PROVIDED:
Invent a completely original, realistic, experimental computational-photography or optical-physics camera filter that does NOT exist on mainstream social media apps."""
        }

        return """# Kroma Optics — Custom GLSL Filter Plugin SDK Specification (v1)

You are creating a real-time camera filter plugin for **Kroma Optics** (Android OpenGL ES & WebGL).
$ideaSection

## Output Requirements
Return **ONLY** a single valid JSON object (wrapped in ```json ... ```) matching this exact schema:

```json
{
  "schemaVersion": 1,
  "name": "Short Filter Name (2-4 words)",
  "category": "Physical",
  "shortNote": "One concise sentence describing the effect",
  "principle": "2 sentences explaining the optical or mathematical mechanism",
  "formulaLabel": "Short math equation",
  "params": [
    { "key": "p1", "label": "Control 1", "unit": "%", "min": 0.0, "max": 1.0, "step": 0.01, "defaultValue": 0.55 },
    { "key": "p2", "label": "Control 2", "unit": "px", "min": 0.0, "max": 1.0, "step": 0.01, "defaultValue": 0.50 },
    { "key": "p3", "label": "Control 3", "unit": "", "min": 0.0, "max": 1.0, "step": 0.01, "defaultValue": 0.45 }
  ],
  "fragmentShader": "void main() { ... }"
}
```

## Available GLSL ES 1.00 Environment (Already Injected)
Write ONLY optional helper functions + `void main() { ... }` inside `"fragmentShader"`. Available uniforms and helpers:
- `varying vec2 v_uv;` (0.0..1.0)
- `uniform sampler2D u_current;` (live camera frame)
- `uniform sampler2D u_atlas;` (16-frame rolling temporal memory)
- `uniform vec2 u_resolution;`, `uniform vec2 u_texelSize;`, `uniform float u_time;`
- `uniform float u_p1;`, `uniform float u_p2;`, `uniform float u_p3;`
- `float luma(vec3 c)`, `vec2 sobelGrad(vec2 uv)`, `vec4 sampleTemporal(vec2 uv, float ageFrames)` (0.0..15.0)
- `vec3 applySplit(vec3 filteredColor)` — wrap final output: `gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);`

## Strict GLSL ES 1.00 Compatibility Rules
1. Use `texture2D()`, NEVER `texture()`.
2. Use explicit float literals (`1.0`, `0.0`, never `1` or `0` in float math).
3. All `for` loops MUST use constant integer bounds.
4. Do NOT use `fwidth`, `dFdx`, `dFdy`, bitwise ops, or `switch`.
5. Escape newlines in `"fragmentShader"` so JSON parses cleanly."""
    }
}
