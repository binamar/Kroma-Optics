package com.kromaoptics.app.ui

import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.opengl.GLSurfaceView
import android.view.Surface
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Compare
import androidx.compose.material.icons.filled.FlipCameraAndroid
import androidx.compose.material.icons.filled.GridOn
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.kromaoptics.app.optics.CameraGlRenderer
import com.kromaoptics.app.optics.FilterParamValues
import com.kromaoptics.app.optics.KromaPluginManifest
import com.kromaoptics.app.optics.OpticalFilterSpec
import com.kromaoptics.app.optics.OpticalFilters
import com.kromaoptics.app.optics.Point2D
import com.kromaoptics.app.optics.RoomMetrology
import java.util.Locale
import kotlin.math.roundToInt

private val AmberSignal = Color(0xFFF2B705)
private val PanelBg = Color(0xFF0B0B0E)
private val CardBorder = Color(0x22FFFFFF)

@Composable
fun ViewfinderScreen(
    hasCameraPermission: Boolean,
    onRequestCameraPermission: () -> Unit,
    allFilters: List<OpticalFilterSpec>,
    customPlugins: List<KromaPluginManifest>,
    activeFilterId: String,
    onSelectFilter: (String) -> Unit,
    paramsMap: Map<String, FilterParamValues>,
    onUpdateParams: (String, FilterParamValues) -> Unit,
    livePitchDeg: Float,
    onCapturedBitmap: (Bitmap, String) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    var useFrontCamera by remember { mutableStateOf(false) }
    var showGrid by remember { mutableStateOf(false) }
    var compareMode by remember { mutableStateOf(false) }
    var splitRatio by remember { mutableFloatStateOf(0.5f) }
    var showTunePanel by remember { mutableStateOf(true) }

    // Smart Room Area state (pure non-AI homography + IMU tilt)
    var roomPlaneMode by remember { mutableStateOf("floor") }
    var roomCorners by remember { mutableStateOf(RoomMetrology.defaultFloorQuad) }
    var roomRefMeters by remember { mutableFloatStateOf(3.2f) }
    var cameraHeightMeters by remember { mutableFloatStateOf(1.45f) }

    var surfaceTexture by remember { mutableStateOf<SurfaceTexture?>(null) }
    var glSurfaceView by remember { mutableStateOf<GLSurfaceView?>(null) }

    val renderer = remember {
        CameraGlRenderer { st ->
            surfaceTexture = st
        }
    }

    val activeFilter = allFilters.find { it.id == activeFilterId } ?: OpticalFilters.builtIn.first()
    val activeParams = paramsMap[activeFilter.id] ?: OpticalFilters.defaultParamsFor(activeFilter)

    // Sync active filter + params to OpenGL renderer
    LaunchedEffect(activeFilter.id, activeParams, compareMode, splitRatio) {
        renderer.renderState = CameraGlRenderer.RenderState(
            filterId = activeFilter.id,
            p1 = activeParams.p1,
            p2 = activeParams.p2,
            p3 = activeParams.p3,
            splitRatio = if (compareMode) splitRatio else 0f
        )
    }

    // Queue custom GLSL shaders into OpenGL renderer
    LaunchedEffect(customPlugins) {
        customPlugins.forEach { plugin ->
            renderer.queueCustomShader(plugin.id, plugin.fragmentShader)
        }
    }

    // Bind CameraX Preview -> OpenGL SurfaceTexture
    DisposableEffect(hasCameraPermission, useFrontCamera, surfaceTexture, lifecycleOwner) {
        val st = surfaceTexture
        if (!hasCameraPermission || st == null) {
            onDispose { }
        } else {
            val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
            val executor = ContextCompat.getMainExecutor(context)
            var providerRef: ProcessCameraProvider? = null
            var activeSurface: Surface? = null

            cameraProviderFuture.addListener({
                try {
                    val provider = cameraProviderFuture.get()
                    providerRef = provider
                    val preview = Preview.Builder().build()
                    preview.setSurfaceProvider { request ->
                        val res = request.resolution
                        st.setDefaultBufferSize(res.width, res.height)
                        // Portrait orientation swap check
                        request.setTransformationInfoListener(executor) { info ->
                            val rot = info.rotationDegrees
                            if (rot == 90 || rot == 270) {
                                renderer.setSourceDimensions(res.height, res.width)
                            } else {
                                renderer.setSourceDimensions(res.width, res.height)
                            }
                        }
                        val surface = Surface(st)
                        activeSurface = surface
                        request.provideSurface(surface, executor) {
                            surface.release()
                        }
                    }

                    val selector = if (useFrontCamera) {
                        CameraSelector.DEFAULT_FRONT_CAMERA
                    } else {
                        CameraSelector.DEFAULT_BACK_CAMERA
                    }

                    provider.unbindAll()
                    provider.bindToLifecycle(lifecycleOwner, selector, preview)
                } catch (_: Exception) {
                    // Camera unavailable on emulator/device without camera
                }
            }, executor)

            onDispose {
                providerRef?.unbindAll()
                activeSurface?.release()
            }
        }
    }

    val roomMetrology = remember(roomCorners, roomRefMeters) {
        RoomMetrology.computeRoomMetrology(roomCorners, roomRefMeters.toDouble(), 0.75f)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF050505))
    ) {
        // Top Utility Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = activeFilter.name,
                    color = Color.White,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "${activeFilter.category} · ${activeFilter.formulaLabel}",
                    color = Color(0xFFA1A1AA),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                IconButton(onClick = { showGrid = !showGrid }) {
                    Icon(
                        imageVector = Icons.Default.GridOn,
                        contentDescription = "Grid",
                        tint = if (showGrid) AmberSignal else Color(0xFFA1A1AA)
                    )
                }
                IconButton(onClick = { compareMode = !compareMode }) {
                    Icon(
                        imageVector = Icons.Default.Compare,
                        contentDescription = "Compare A/B",
                        tint = if (compareMode) AmberSignal else Color(0xFFA1A1AA)
                    )
                }
                IconButton(onClick = { useFrontCamera = !useFrontCamera }) {
                    Icon(
                        imageVector = Icons.Default.FlipCameraAndroid,
                        contentDescription = "Flip Camera",
                        tint = Color.White
                    )
                }
                IconButton(onClick = { showTunePanel = !showTunePanel }) {
                    Icon(
                        imageVector = Icons.Default.Tune,
                        contentDescription = "Controls",
                        tint = if (showTunePanel) AmberSignal else Color(0xFFA1A1AA)
                    )
                }
            }
        }

        // Camera Permission Banner (if not yet granted)
        if (!hasCameraPermission) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp)
                    .background(Color(0xFF1A160B), RoundedCornerShape(8.dp))
                    .border(1.dp, AmberSignal.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Camera permission needed for live lens",
                    color = Color(0xFFFEF3C7),
                    fontSize = 12.sp,
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Button(
                    onClick = onRequestCameraPermission,
                    colors = ButtonDefaults.buttonColors(containerColor = AmberSignal, contentColor = Color.Black)
                ) {
                    Text("Allow", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }

        // Live OpenGL Viewfinder Stage
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(horizontal = 12.dp)
                .clip(RoundedCornerShape(14.dp))
                .border(1.dp, CardBorder, RoundedCornerShape(14.dp))
                .background(Color.Black)
        ) {
            val boxW = constraints.maxWidth.toFloat().coerceAtLeast(1f)
            val boxH = constraints.maxHeight.toFloat().coerceAtLeast(1f)

            AndroidView(
                factory = { ctx ->
                    GLSurfaceView(ctx).apply {
                        setEGLContextClientVersion(2)
                        setRenderer(renderer)
                        renderMode = GLSurfaceView.RENDERMODE_CONTINUOUSLY
                        glSurfaceView = this
                    }
                },
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(compareMode) {
                        if (compareMode) {
                            detectDragGestures { change, _ ->
                                change.consume()
                                splitRatio = (change.position.x / boxW).coerceIn(0.05f, 0.95f)
                            }
                        }
                    }
            )

            // Composition Rule-of-Thirds Grid
            if (showGrid) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val c = Color.White.copy(alpha = 0.22f)
                    drawLine(c, Offset(size.width / 3f, 0f), Offset(size.width / 3f, size.height), 1.5f)
                    drawLine(c, Offset(size.width * 2f / 3f, 0f), Offset(size.width * 2f / 3f, size.height), 1.5f)
                    drawLine(c, Offset(0f, size.height / 3f), Offset(size.width, size.height / 3f), 1.5f)
                    drawLine(c, Offset(0f, size.height * 2f / 3f), Offset(size.width, size.height * 2f / 3f), 1.5f)
                }
            }

            // A/B Wipe Line
            if (compareMode) {
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val x = splitRatio * size.width
                    drawLine(AmberSignal, Offset(x, 0f), Offset(x, size.height), 3f)
                }
            }

            // Smart Room Area 4-Corner Perspective Overlay
            if (activeFilter.id == "spatial-room" && !compareMode) {
                val gridLines = remember(roomCorners) { RoomMetrology.buildQuadGridLines(roomCorners, 4) }
                Canvas(modifier = Modifier.fillMaxSize()) {
                    val pts = roomCorners.map { Offset(it.x * size.width, it.y * size.height) }
                    val path = Path().apply {
                        moveTo(pts[0].x, pts[0].y)
                        lineTo(pts[1].x, pts[1].y)
                        lineTo(pts[2].x, pts[2].y)
                        lineTo(pts[3].x, pts[3].y)
                        close()
                    }
                    drawPath(path, color = AmberSignal.copy(alpha = 0.14f))
                    gridLines.forEach { gl ->
                        drawLine(
                            color = AmberSignal.copy(alpha = 0.45f),
                            start = Offset(gl.x1 * size.width, gl.y1 * size.height),
                            end = Offset(gl.x2 * size.width, gl.y2 * size.height),
                            strokeWidth = 2f
                        )
                    }
                    drawPath(path, color = AmberSignal, style = Stroke(width = 4f))
                    drawLine(Color(0xFF38BDF8), pts[0], pts[1], strokeWidth = 5f)
                }

                val centerX = roomCorners.map { it.x }.average().toFloat()
                val centerY = roomCorners.map { it.y }.average().toFloat()
                Box(
                    modifier = Modifier
                        .offset {
                            IntOffset(
                                (centerX * boxW - 110).roundToInt(),
                                (centerY * boxH - 36).roundToInt()
                            )
                        }
                        .background(Color(0xDD050505), RoundedCornerShape(8.dp))
                        .border(1.dp, AmberSignal.copy(alpha = 0.7f), RoundedCornerShape(8.dp))
                        .padding(horizontal = 10.dp, vertical = 6.dp)
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = "${roomMetrology.areaSqMeters} m²",
                            color = AmberSignal,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            fontSize = 15.sp
                        )
                        Text(
                            text = "${roomMetrology.widthMeters}m × ${roomMetrology.lengthMeters}m",
                            color = Color.White,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 10.sp
                        )
                    }
                }

                // 4 Draggable Corner Pins A, B, C, D
                val labels = listOf("A", "B", "C", "D")
                val density = LocalDensity.current
                val handleRadiusPx = with(density) { 18.dp.toPx() }
                val latestCorners by rememberUpdatedState(roomCorners)
                roomCorners.forEachIndexed { idx, pt ->
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .offset {
                                IntOffset(
                                    (pt.x * boxW - handleRadiusPx).roundToInt(),
                                    (pt.y * boxH - handleRadiusPx).roundToInt()
                                )
                            }
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(Color(0xE6050505))
                            .border(2.dp, AmberSignal, CircleShape)
                            .pointerInput(idx) {
                                detectDragGestures { change, dragAmount ->
                                    change.consume()
                                    val updated = latestCorners.toMutableList()
                                    val cur = updated[idx]
                                    updated[idx] = Point2D(
                                        x = (cur.x + dragAmount.x / boxW).coerceIn(0.03f, 0.97f),
                                        y = (cur.y + dragAmount.y / boxH).coerceIn(0.04f, 0.96f)
                                    )
                                    roomCorners = updated
                                }
                            }
                    ) {
                        Text(
                            text = labels[idx],
                            color = AmberSignal,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }

        // Collapsible Parameter & Metrology Controls
        if (showTunePanel) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 8.dp)
                    .background(PanelBg, RoundedCornerShape(12.dp))
                    .border(1.dp, CardBorder, RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp, vertical = 10.dp)
            ) {
                if (activeFilter.id == "spatial-room") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf("floor" to "Floor", "wall" to "Wall").forEach { (mode, label) ->
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(if (roomPlaneMode == mode) Color(0x28FFFFFF) else Color(0xFF141418))
                                        .clickable {
                                            roomPlaneMode = mode
                                            roomCorners = if (mode == "wall") {
                                                RoomMetrology.defaultWallQuad
                                            } else {
                                                RoomMetrology.defaultFloorQuad
                                            }
                                        }
                                        .padding(horizontal = 10.dp, vertical = 6.dp)
                                ) {
                                    Text(label, color = Color.White, fontSize = 11.sp)
                                }
                            }
                        }

                        // Pure Non-AI IMU Pitch Calibration Button
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(AmberSignal.copy(alpha = 0.16f))
                                .border(1.dp, AmberSignal.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                                .clickable {
                                    val estWidth = RoomMetrology.estimateFloorWidthFromImu(
                                        corners = roomCorners,
                                        cameraHeightMeters = cameraHeightMeters,
                                        tiltFromVerticalDeg = livePitchDeg
                                    )
                                    roomRefMeters = estWidth.toFloat()
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(
                                text = "IMU Calibrate (${livePitchDeg.toInt()}°)",
                                color = AmberSignal,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("Ref A–B Length", color = Color(0xFF7DD3FC), fontSize = 11.sp)
                        Text(
                            String.format(Locale.US, "%.2f m", roomRefMeters),
                            color = Color(0xFF7DD3FC),
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    }
                    Slider(
                        value = roomRefMeters,
                        onValueChange = { roomRefMeters = it },
                        valueRange = 0.5f..12f,
                        colors = SliderDefaults.colors(thumbColor = Color(0xFF38BDF8), activeTrackColor = Color(0xFF38BDF8)),
                        modifier = Modifier.height(26.dp)
                    )
                }

                // 3 Filter Optical Parameters
                activeFilter.params.forEach { spec ->
                    val currentVal = when (spec.key) {
                        "p1" -> activeParams.p1
                        "p2" -> activeParams.p2
                        else -> activeParams.p3
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(spec.label, color = Color(0xFFE4E4E7), fontSize = 11.sp)
                        Text(
                            spec.format(currentVal),
                            color = AmberSignal,
                            fontFamily = FontFamily.Monospace,
                            fontSize = 11.sp
                        )
                    }
                    Slider(
                        value = currentVal,
                        onValueChange = { newVal ->
                            val updated = when (spec.key) {
                                "p1" -> activeParams.copy(p1 = newVal)
                                "p2" -> activeParams.copy(p2 = newVal)
                                else -> activeParams.copy(p3 = newVal)
                            }
                            onUpdateParams(activeFilter.id, updated)
                        },
                        valueRange = spec.min..spec.max,
                        colors = SliderDefaults.colors(thumbColor = AmberSignal, activeTrackColor = AmberSignal),
                        modifier = Modifier.height(26.dp)
                    )
                }

                if (activeFilter.id == "bio-turing") {
                    Row(
                        modifier = Modifier
                            .padding(top = 4.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(Color(0x1F34D399))
                            .clickable { renderer.requestReseedBioTuring() }
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = null, tint = Color(0xFF34D399), modifier = Modifier.size(14.dp))
                        Text("Reseed Bio-Turing", color = Color(0xFF6EE7B7), fontSize = 11.sp)
                    }
                }
            }
        }

        // Filter Strip + Tactile Shutter Bar
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF09090B))
                .padding(bottom = 8.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                allFilters.forEach { spec ->
                    val selected = spec.id == activeFilter.id
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (selected) Color(0xFF1A180D) else Color(0xFF121216))
                            .border(
                                1.dp,
                                if (selected) AmberSignal else CardBorder,
                                RoundedCornerShape(8.dp)
                            )
                            .clickable { onSelectFilter(spec.id) }
                            .padding(horizontal = 12.dp, vertical = 8.dp)
                    ) {
                        Text(
                            text = spec.name,
                            color = if (selected) AmberSignal else Color.White,
                            fontSize = 12.sp,
                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                            maxLines = 1
                        )
                    }
                }
            }

            // Capture Button Row
            var captureTrigger by remember { mutableIntStateOf(0) }
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(62.dp)
                        .clip(CircleShape)
                        .border(3.dp, AmberSignal, CircleShape)
                        .clickable {
                            captureTrigger++
                            renderer.requestCapture { bmp ->
                                onCapturedBitmap(bmp, activeFilter.id)
                            }
                        }
                ) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(AmberSignal)
                    )
                }
            }
        }
    }
}
