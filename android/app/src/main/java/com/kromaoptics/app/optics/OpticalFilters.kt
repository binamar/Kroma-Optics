package com.kromaoptics.app.optics

import java.util.Locale

data class FilterParamSpec(
    val key: String, // "p1" | "p2" | "p3"
    val label: String,
    val unit: String = "",
    val min: Float = 0f,
    val max: Float = 1f,
    val defaultValue: Float = 0.5f,
    val formatter: ((Float) -> String)? = null
) {
    fun format(value: Float): String {
        formatter?.let { return it(value) }
        val text = if (kotlin.math.abs(max - min) <= 2f) {
            String.format(Locale.US, "%.2f", value)
        } else {
            String.format(Locale.US, "%.1f", value)
        }
        return if (unit.isNotEmpty()) "$text $unit" else text
    }
}

data class OpticalFilterSpec(
    val id: String,
    val name: String,
    val category: String,
    val shortNote: String,
    val principle: String,
    val formulaLabel: String,
    val params: List<FilterParamSpec>,
    val isCustom: Boolean = false
)

data class FilterParamValues(
    val p1: Float,
    val p2: Float,
    val p3: Float
)

object OpticalFilters {
    val builtIn: List<OpticalFilterSpec> = listOf(
        OpticalFilterSpec(
            id = "spatial-room",
            name = "Smart Room Area",
            category = "Spatial",
            shortNote = "IMU tilt + perspective homography room metrology",
            principle = "Combines architectural seam-tensor detection with 4-corner planar homography and phone pitch-angle ray projection to calculate real floor or wall area without cloud AI.",
            formulaLabel = "A = W² · ‖K⁻¹h₂‖ / ‖K⁻¹h₁‖",
            params = listOf(
                FilterParamSpec("p1", "Plane Sensitivity", "%", 0.1f, 1f, 0.62f) { "${(it * 100).toInt()}%" },
                FilterParamSpec("p2", "Edge Laser Gain", "%", 0f, 1f, 0.72f) { "${(it * 100).toInt()}%" },
                FilterParamSpec("p3", "Scan Sweep", "Hz", 0f, 1f, 0.45f) {
                    String.format(Locale.US, "%.1f Hz", 0.2f + it * 1.8f)
                }
            )
        ),
        OpticalFilterSpec(
            id = "slit-scan",
            name = "Temporal Slit-Scan",
            category = "Temporal",
            shortNote = "Slices a 16-frame time buffer across space",
            principle = "Each spatial band samples a distinct time slice from a rolling 16-frame GPU memory atlas, sculpting motion into fluid wave ribbons.",
            formulaLabel = "I(x,y) = B(x, y, τ(x,y))",
            params = listOf(
                FilterParamSpec("p1", "Time Skew", "fr", 0.1f, 1f, 0.85f) { "${(it * 16).toInt()} fr" },
                FilterParamSpec("p2", "Scan Geometry", "", 0f, 1f, 0.35f) {
                    when {
                        it < 0.33f -> "Horizon"
                        it < 0.66f -> "Radial"
                        else -> "Vortex"
                    }
                },
                FilterParamSpec("p3", "Phase Drift", "rad", 0f, 1f, 0.25f) {
                    String.format(Locale.US, "%.2f rad", it * 6.28f)
                }
            )
        ),
        OpticalFilterSpec(
            id = "bio-turing",
            name = "Bio-Turing Morph",
            category = "Biological",
            shortNote = "Live Gray-Scott reaction-diffusion over edges",
            principle = "Couples a two-chemical Laplacian reaction-diffusion PDE directly to live camera edge gradients, growing living Turing patterns along silhouettes.",
            formulaLabel = "∂v/∂t = D∇²v + uv² − (F+k)v",
            params = listOf(
                FilterParamSpec("p1", "Feed Coupling", "", 0.1f, 1f, 0.65f) {
                    String.format(Locale.US, "%.3f", 0.02f + it * 0.05f)
                },
                FilterParamSpec("p2", "Morph Contrast", "%", 0.1f, 1f, 0.72f) { "${(it * 100).toInt()}%" },
                FilterParamSpec("p3", "Pigment Blend", "%", 0f, 1f, 0.55f) { "${(it * 100).toInt()}%" }
            )
        ),
        OpticalFilterSpec(
            id = "thin-film",
            name = "Thin-Film Interference",
            category = "Spectral",
            shortNote = "Nanometer soap-bubble & bismuth wave spectra",
            principle = "Translates spatial gradients and temporal motion velocity into nanometer optical film thickness across 460–650 nm interference bands.",
            formulaLabel = "Δ = 2·n·d·cos(θ) + λ/2",
            params = listOf(
                FilterParamSpec("p1", "Film Thickness", "nm", 0.1f, 1f, 0.52f) { "${(180 + it * 620).toInt()} nm" },
                FilterParamSpec("p2", "Motion Sensitivity", "%", 0f, 1f, 0.68f) { "${(it * 100).toInt()}%" },
                FilterParamSpec("p3", "Spectral Purity", "%", 0.1f, 1f, 0.78f) { "${(it * 100).toInt()}%" }
            )
        ),
        OpticalFilterSpec(
            id = "vector-flow",
            name = "Curl Vector Field",
            category = "Physical",
            shortNote = "Real-time contour streamlines via edge tangents",
            principle = "Extracts the orthogonal tangent vector of the Sobel luminance tensor and advects crisp anisotropic streamlines along contours.",
            formulaLabel = "T(x,y) = [−∂L/∂y, ∂L/∂x]",
            params = listOf(
                FilterParamSpec("p1", "Line Density", "lpi", 0.1f, 1f, 0.58f) { "${(24 + it * 96).toInt()} lpi" },
                FilterParamSpec("p2", "Advection Reach", "px", 0.1f, 1f, 0.70f) { "${(4 + it * 22).toInt()} px" },
                FilterParamSpec("p3", "Chroma Ink", "%", 0f, 1f, 0.45f) { "${(it * 100).toInt()}%" }
            )
        ),
        OpticalFilterSpec(
            id = "phase-hologram",
            name = "Phase Hologram",
            category = "Spectral",
            shortNote = "Coherent laser reference-beam interference fringes",
            principle = "Mixes high-frequency spatial phase with an oblique reference carrier wave to mimic silver-halide optical holography.",
            formulaLabel = "H = |R + O·e^(iφ)|²",
            params = listOf(
                FilterParamSpec("p1", "Carrier Pitch", "Hz", 0.1f, 1f, 0.48f) { "${(20 + it * 110).toInt()} Hz" },
                FilterParamSpec("p2", "Phase Depth", "π", 0.1f, 1f, 0.65f) {
                    String.format(Locale.US, "%.1fπ", 0.5f + it * 3.5f)
                },
                FilterParamSpec("p3", "Plate Tint", "", 0f, 1f, 0.50f) {
                    when {
                        it < 0.35f -> "Silver"
                        it < 0.70f -> "Cobalt"
                        else -> "Dichroic"
                    }
                }
            )
        ),
        OpticalFilterSpec(
            id = "caustic-lens",
            name = "Chromatic Caustics",
            category = "Physical",
            shortNote = "Snell's law dispersion through molten glass",
            principle = "Simulates uneven molten glass surface normals bending R, G, and B rays at distinct refractive indices to focus caustic arcs.",
            formulaLabel = "n₁·sin(θ₁) = n₂(λ)·sin(θ₂)",
            params = listOf(
                FilterParamSpec("p1", "Glass Curvature", "D", 0.05f, 1f, 0.55f) {
                    String.format(Locale.US, "%.1f D", it * 12f)
                },
                FilterParamSpec("p2", "Abbe Dispersion", "Vd", 0f, 1f, 0.72f) { "${(80 - it * 62).toInt()} Vd" },
                FilterParamSpec("p3", "Caustic Focus", "%", 0f, 1f, 0.62f) { "${(it * 100).toInt()}%" }
            )
        ),
        OpticalFilterSpec(
            id = "planck-contour",
            name = "Planck Iso-Contours",
            category = "Spectral",
            shortNote = "Blackbody radiation bands with topographic lines",
            principle = "Maps radiometric luminance onto a Planck blackbody curve overlaid with crisp iso-luminance elevation contours.",
            formulaLabel = "B(λ,T) = 2hc²/λ⁵ · (e^(hc/λkT) − 1)⁻¹",
            params = listOf(
                FilterParamSpec("p1", "Contour Steps", "lvl", 0.1f, 1f, 0.45f) { "${(5 + it * 20).toInt()} lvl" },
                FilterParamSpec("p2", "Kelvin Bias", "K", 0f, 1f, 0.52f) { "${(1800 + it * 6200).toInt()} K" },
                FilterParamSpec("p3", "Line Precision", "px", 0.1f, 1f, 0.65f) {
                    String.format(Locale.US, "%.1f px", 0.5f + it * 1.5f)
                }
            )
        ),
        OpticalFilterSpec(
            id = "entropy-sort",
            name = "Entropy Pixel-Sort",
            category = "Temporal",
            shortNote = "Directional thresholded luminance-streak sorting",
            principle = "Gates luminance along a directional vector to pull bright highlights into architectural ribbons while anchoring shadows.",
            formulaLabel = "S(p) = sort_k { L(p + k·d̂) > θ }",
            params = listOf(
                FilterParamSpec("p1", "Luminance Gate", "EV", 0.05f, 0.95f, 0.48f) {
                    String.format(Locale.US, "%.1f EV", (it - 0.5f) * 4f)
                },
                FilterParamSpec("p2", "Streak Span", "px", 0.1f, 1f, 0.68f) { "${(16 + it * 160).toInt()} px" },
                FilterParamSpec("p3", "Drift Angle", "deg", 0f, 1f, 0.125f) { "${(it * 360).toInt()}°" }
            )
        )
    )

    fun defaultParamsFor(spec: OpticalFilterSpec): FilterParamValues {
        val p1 = spec.params.getOrNull(0)?.defaultValue ?: 0.5f
        val p2 = spec.params.getOrNull(1)?.defaultValue ?: 0.5f
        val p3 = spec.params.getOrNull(2)?.defaultValue ?: 0.5f
        return FilterParamValues(p1, p2, p3)
    }
}
