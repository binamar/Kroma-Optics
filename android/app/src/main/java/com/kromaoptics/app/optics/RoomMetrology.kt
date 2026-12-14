package com.kromaoptics.app.optics

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt
import kotlin.math.tan

data class Point2D(val x: Float, val y: Float)

data class QuadGridLine(val x1: Float, val y1: Float, val x2: Float, val y2: Float)

data class RoomMetrologyResult(
    val widthMeters: Double,
    val lengthMeters: Double,
    val areaSqMeters: Double,
    val areaSqFeet: Double,
    val perimeterMeters: Double,
    val estimatedFovDeg: Int
)

object RoomMetrology {
    val defaultFloorQuad = listOf(
        Point2D(0.22f, 0.54f),
        Point2D(0.78f, 0.54f),
        Point2D(0.90f, 0.88f),
        Point2D(0.10f, 0.88f)
    )

    val defaultWallQuad = listOf(
        Point2D(0.20f, 0.18f),
        Point2D(0.80f, 0.18f),
        Point2D(0.80f, 0.62f),
        Point2D(0.20f, 0.62f)
    )

    /**
     * Pure non-AI trigonometry + IMU sensor calibration:
     * Given phone camera height above floor (m), phone downward tilt angle from vertical (deg),
     * and horizontal span of edge A-B across normalized viewport width, estimates physical width (m).
     */
    fun estimateFloorWidthFromImu(
        corners: List<Point2D>,
        cameraHeightMeters: Float,
        tiltFromVerticalDeg: Float,
        verticalFovDeg: Float = 58f,
        viewAspect: Float = 0.75f
    ): Double {
        if (corners.size != 4) return 3.2
        val midY = ((corners[0].y + corners[1].y) * 0.5f).coerceIn(0.05f, 0.95f)
        val spanX = abs(corners[1].x - corners[0].x).coerceIn(0.05f, 0.95f)

        // Ray angle offset relative to optical center
        val vFovRad = verticalFovDeg * PI / 180.0
        val focalY = 0.5 / tan(vFovRad * 0.5)
        val rayOffsetRad = atan((0.5 - midY) / focalY)
        val totalAngleFromDownRad = (tiltFromVerticalDeg * PI / 180.0) + rayOffsetRad

        // Clamp valid downward grazing angle (12 deg to 82 deg)
        val clampedAngle = totalAngleFromDownRad.coerceIn(0.21, 1.43)
        val slantRange = cameraHeightMeters / kotlin.math.cos(clampedAngle)
        val hFovRad = 2.0 * atan(tan(vFovRad * 0.5) * viewAspect)
        val fullWidthAtMid = 2.0 * slantRange * tan(hFovRad * 0.5)
        return (fullWidthAtMid * spanX).coerceIn(0.4, 20.0)
    }

    private fun solveLinear8(a: Array<DoubleArray>, b: DoubleArray): DoubleArray? {
        val n = 8
        val m = Array(n) { r -> DoubleArray(n + 1) { c -> if (c < n) a[r][c] else b[r] } }

        for (col in 0 until n) {
            var pivotRow = col
            var maxVal = abs(m[col][col])
            for (row in col + 1 until n) {
                val v = abs(m[row][col])
                if (v > maxVal) {
                    maxVal = v
                    pivotRow = row
                }
            }
            if (maxVal < 1e-9) return null
            if (pivotRow != col) {
                val tmp = m[col]
                m[col] = m[pivotRow]
                m[pivotRow] = tmp
            }

            val pivot = m[col][col]
            for (j in col..n) m[col][j] /= pivot

            for (row in 0 until n) {
                if (row == col) continue
                val factor = m[row][col]
                for (j in col..n) {
                    m[row][j] -= factor * m[col][j]
                }
            }
        }
        return DoubleArray(n) { r -> m[r][n] }
    }

    private fun computeHomography(pts: List<Pair<Double, Double>>): DoubleArray? {
        val src = listOf(0.0 to 0.0, 1.0 to 0.0, 1.0 to 1.0, 0.0 to 1.0)
        val a = Array(8) { DoubleArray(8) }
        val b = DoubleArray(8)

        for (i in 0 until 4) {
            val (u, v) = src[i]
            val (x, y) = pts[i]
            a[i * 2] = doubleArrayOf(u, v, 1.0, 0.0, 0.0, 0.0, -x * u, -x * v)
            b[i * 2] = x
            a[i * 2 + 1] = doubleArrayOf(0.0, 0.0, 0.0, u, v, 1.0, -y * u, -y * v)
            b[i * 2 + 1] = y
        }

        val h = solveLinear8(a, b) ?: return null
        return doubleArrayOf(h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1.0)
    }

    fun computeRoomMetrology(
        corners: List<Point2D>,
        referenceWidthMeters: Double,
        canvasAspect: Float
    ): RoomMetrologyResult {
        if (corners.size != 4) {
            return RoomMetrologyResult(3.2, 4.0, 12.8, 137.8, 14.4, 58)
        }
        val safeRef = referenceWidthMeters.coerceIn(0.2, 50.0)
        val aspect = canvasAspect.toDouble().coerceIn(0.4, 2.5)

        val iso = corners.map { p ->
            ((p.x - 0.5) * aspect) to (0.5 - p.y)
        }

        val h = computeHomography(iso)
        var ratio = 1.25
        var f = 0.95

        if (h != null) {
            val h1x = h[0]; val h1y = h[3]; val h1z = h[6]
            val h2x = h[1]; val h2y = h[4]; val h2z = h[7]
            val zProd = h1z * h2z
            if (abs(zProd) > 1e-4) {
                val fSq = -(h1x * h2x + h1y * h2y) / zProd
                if (fSq in 0.35..3.5) {
                    f = sqrt(fSq)
                }
            }
            val n1 = hypot(hypot(h1x / f, h1y / f), h1z)
            val n2 = hypot(hypot(h2x / f, h2y / f), h2z)
            if (n1 > 1e-6 && n2 > 1e-6) {
                ratio = (n2 / n1).coerceIn(0.2, 6.0)
            }
        }

        val w = (kotlin.math.round(safeRef * 100.0) / 100.0)
        val l = (kotlin.math.round(w * ratio * 100.0) / 100.0)
        val areaM2 = (kotlin.math.round(w * l * 100.0) / 100.0)
        val areaFt2 = (kotlin.math.round(areaM2 * 10.7639 * 10.0) / 10.0)
        val perim = (kotlin.math.round(2.0 * (w + l) * 100.0) / 100.0)
        val fovDeg = (2.0 * atan(0.5 / f) * 180.0 / PI).toInt()

        return RoomMetrologyResult(w, l, areaM2, areaFt2, perim, fovDeg)
    }

    fun buildQuadGridLines(corners: List<Point2D>, divisions: Int = 4): List<QuadGridLine> {
        if (corners.size != 4) return emptyList()
        val pts = corners.map { it.x.toDouble() to it.y.toDouble() }
        val h = computeHomography(pts)
        val lines = mutableListOf<QuadGridLine>()

        fun project(u: Double, v: Double): Point2D {
            if (h == null) {
                val topX = corners[0].x * (1 - u) + corners[1].x * u
                val topY = corners[0].y * (1 - u) + corners[1].y * u
                val botX = corners[3].x * (1 - u) + corners[2].x * u
                val botY = corners[3].y * (1 - u) + corners[2].y * u
                return Point2D((topX * (1 - v) + botX * v).toFloat(), (topY * (1 - v) + botY * v).toFloat())
            }
            val w = h[6] * u + h[7] * v + h[8]
            return Point2D(
                ((h[0] * u + h[1] * v + h[2]) / w).toFloat(),
                ((h[3] * u + h[4] * v + h[5]) / w).toFloat()
            )
        }

        for (i in 1 until divisions) {
            val t = i.toDouble() / divisions
            val h0 = project(0.0, t)
            val h1 = project(1.0, t)
            lines.add(QuadGridLine(h0.x, h0.y, h1.x, h1.y))

            val v0 = project(t, 0.0)
            val v1 = project(t, 1.0)
            lines.add(QuadGridLine(v0.x, v0.y, v1.x, v1.y))
        }
        return lines
    }
}
