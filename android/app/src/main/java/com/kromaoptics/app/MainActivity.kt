package com.kromaoptics.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import com.kromaoptics.app.optics.FilterParamValues
import com.kromaoptics.app.optics.MediaSaver
import com.kromaoptics.app.optics.OpticalFilters
import com.kromaoptics.app.optics.PluginRepository
import com.kromaoptics.app.ui.GalleryScreen
import com.kromaoptics.app.ui.PluginStudioScreen
import com.kromaoptics.app.ui.ViewfinderScreen
import kotlin.math.abs

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            KromaOpticsMobileApp()
        }
    }
}

private enum class MobileTab {
    VIEWFINDER,
    PLUGINS,
    GALLERY
}

@Composable
private fun KromaOpticsMobileApp() {
    val context = LocalContext.current

    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    LaunchedEffect(Unit) {
        if (!hasCameraPermission) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    // Live IMU pitch sensor for non-AI room floor calibration
    var livePitchDeg by remember { mutableFloatStateOf(52f) }
    DisposableEffect(context) {
        val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        val rotMatrix = FloatArray(9)
        val orientation = FloatArray(3)

        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                SensorManager.getRotationMatrixFromVector(rotMatrix, event.values)
                SensorManager.getOrientation(rotMatrix, orientation)
                // Pitch relative to upright portrait -> convert to tilt from straight down
                val pitchFromHorizDeg = Math.toDegrees(abs(orientation[1].toDouble())).toFloat()
                livePitchDeg = (90f - pitchFromHorizDeg).coerceIn(15f, 80f)
            }
            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }

        if (rotationSensor != null) {
            sensorManager.registerListener(listener, rotationSensor, SensorManager.SENSOR_DELAY_UI)
        }
        onDispose {
            sensorManager.unregisterListener(listener)
        }
    }

    var currentTab by remember { mutableStateOf(MobileTab.VIEWFINDER) }
    var customPlugins by remember { mutableStateOf(PluginRepository.loadPlugins(context)) }
    val allFilters = remember(customPlugins) {
        OpticalFilters.builtIn + customPlugins.map { it.toFilterSpec() }
    }

    var activeFilterId by remember { mutableStateOf(OpticalFilters.builtIn.first().id) }
    var paramsMap by remember {
        mutableStateOf(
            buildMap {
                OpticalFilters.builtIn.forEach { put(it.id, OpticalFilters.defaultParamsFor(it)) }
                PluginRepository.loadPlugins(context).forEach {
                    val spec = it.toFilterSpec()
                    put(spec.id, OpticalFilters.defaultParamsFor(spec))
                }
            }
        )
    }
    var galleryRefreshKey by remember { mutableIntStateOf(0) }

    val amber = Color(0xFFF2B705)

    Scaffold(
        containerColor = Color(0xFF050505),
        bottomBar = {
            NavigationBar(
                containerColor = Color(0xFF09090B),
                contentColor = Color.White
            ) {
                NavigationBarItem(
                    selected = currentTab == MobileTab.VIEWFINDER,
                    onClick = { currentTab = MobileTab.VIEWFINDER },
                    icon = { Icon(Icons.Default.CameraAlt, contentDescription = "Viewfinder") },
                    label = { Text("Viewfinder") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = amber,
                        selectedTextColor = amber,
                        indicatorColor = Color(0x22F2B705),
                        unselectedIconColor = Color(0xFF9CA3AF),
                        unselectedTextColor = Color(0xFF9CA3AF)
                    )
                )
                NavigationBarItem(
                    selected = currentTab == MobileTab.PLUGINS,
                    onClick = { currentTab = MobileTab.PLUGINS },
                    icon = { Icon(Icons.Default.Code, contentDescription = "Plugins") },
                    label = { Text("Plugins") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = amber,
                        selectedTextColor = amber,
                        indicatorColor = Color(0x22F2B705),
                        unselectedIconColor = Color(0xFF9CA3AF),
                        unselectedTextColor = Color(0xFF9CA3AF)
                    )
                )
                NavigationBarItem(
                    selected = currentTab == MobileTab.GALLERY,
                    onClick = { currentTab = MobileTab.GALLERY },
                    icon = { Icon(Icons.Default.PhotoLibrary, contentDescription = "Gallery") },
                    label = { Text("Gallery") },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = amber,
                        selectedTextColor = amber,
                        indicatorColor = Color(0x22F2B705),
                        unselectedIconColor = Color(0xFF9CA3AF),
                        unselectedTextColor = Color(0xFF9CA3AF)
                    )
                )
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            when (currentTab) {
                MobileTab.VIEWFINDER -> ViewfinderScreen(
                    hasCameraPermission = hasCameraPermission,
                    onRequestCameraPermission = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                    allFilters = allFilters,
                    customPlugins = customPlugins,
                    activeFilterId = activeFilterId,
                    onSelectFilter = { activeFilterId = it },
                    paramsMap = paramsMap,
                    onUpdateParams = { id, vals ->
                        paramsMap = paramsMap.toMutableMap().apply { put(id, vals) }
                    },
                    livePitchDeg = livePitchDeg,
                    onCapturedBitmap = { bitmap, filterId ->
                        val saved = MediaSaver.saveBitmapToGallery(context, bitmap, filterId)
                        bitmap.recycle()
                        if (saved != null) {
                            galleryRefreshKey++
                            Toast.makeText(context, "Saved to Pictures/KromaOptics", Toast.LENGTH_SHORT).show()
                        } else {
                            Toast.makeText(context, "Could not save photo", Toast.LENGTH_SHORT).show()
                        }
                    }
                )

                MobileTab.PLUGINS -> PluginStudioScreen(
                    customPlugins = customPlugins,
                    onInstallPlugin = { plugin ->
                        val updated = listOf(plugin) + customPlugins.filterNot { it.id == plugin.id }
                        customPlugins = updated
                        PluginRepository.savePlugins(context, updated)
                        val spec = plugin.toFilterSpec()
                        paramsMap = paramsMap.toMutableMap().apply {
                            put(spec.id, OpticalFilters.defaultParamsFor(spec))
                        }
                        activeFilterId = spec.id
                    },
                    onDeletePlugin = { id ->
                        val updated = customPlugins.filterNot { it.id == id }
                        customPlugins = updated
                        PluginRepository.savePlugins(context, updated)
                        if (activeFilterId == id) {
                            activeFilterId = OpticalFilters.builtIn.first().id
                        }
                    },
                    onOpenInViewfinder = { id ->
                        activeFilterId = id
                        currentTab = MobileTab.VIEWFINDER
                    }
                )

                MobileTab.GALLERY -> GalleryScreen(refreshKey = galleryRefreshKey)
            }
        }
    }
}
