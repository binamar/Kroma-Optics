package com.kromaoptics.app.optics

import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import android.os.Handler
import android.os.Looper
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.ConcurrentHashMap
import javax.microedition.khronos.egl.EGLConfig as KhronosEGLConfig
import javax.microedition.khronos.opengles.GL10

class CameraGlRenderer(
    private val onSurfaceTextureReady: (SurfaceTexture) -> Unit
) : GLSurfaceView.Renderer {

    data class RenderState(
        val filterId: String = "spatial-room",
        val p1: Float = 0.62f,
        val p2: Float = 0.72f,
        val p3: Float = 0.45f,
        val splitRatio: Float = 0f
    )

    private data class Fbo(
        val fboId: Int,
        val texId: Int,
        val width: Int,
        val height: Int
    )

    @Volatile
    var renderState = RenderState()

    @Volatile
    private var sourceWidth = 1080

    @Volatile
    private var sourceHeight = 1440

    @Volatile
    private var hasCameraFrame = false

    private var viewportWidth = 1080
    private var viewportHeight = 1440

    private val quadBuffer: FloatBuffer = ByteBuffer
        .allocateDirect(6 * 2 * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()
        .apply {
            put(floatArrayOf(
                -1f, -1f,
                 1f, -1f,
                -1f,  1f,
                -1f,  1f,
                 1f, -1f,
                 1f,  1f
            ))
            position(0)
        }

    private var oesTexId = 0
    private var surfaceTexture: SurfaceTexture? = null
    private val stMatrix = FloatArray(16)

    private var oesPreprocessProgram = 0
    private var fallbackSynthProgram = 0
    private var copyProgram = 0
    private var rdProgram = 0
    private val filterPrograms = HashMap<String, Int>()
    private val pendingCustomShaders = ConcurrentHashMap<String, String>()

    private var currentFbo: Fbo? = null
    private var atlasFbo: Fbo? = null
    private var rdFboA: Fbo? = null
    private var rdFboB: Fbo? = null
    private var rdIndex = 0
    private var atlasHead = 0
    private var frameCounter = 0
    private var startTimeMs = System.currentTimeMillis()

    @Volatile
    private var pendingCaptureCallback: ((Bitmap) -> Unit)? = null

    @Volatile
    private var pendingReseed = false

    private val mainHandler = Handler(Looper.getMainLooper())

    fun setSourceDimensions(width: Int, height: Int) {
        if (width > 0 && height > 0) {
            sourceWidth = width
            sourceHeight = height
        }
    }

    fun queueCustomShader(filterId: String, rawGlsl: String) {
        pendingCustomShaders[filterId] = rawGlsl
    }

    fun requestReseedBioTuring() {
        pendingReseed = true
    }

    fun requestCapture(onCaptured: (Bitmap) -> Unit) {
        pendingCaptureCallback = onCaptured
    }

    override fun onSurfaceCreated(gl: GL10?, config: KhronosEGLConfig?) {
        GLES20.glClearColor(0.02f, 0.02f, 0.03f, 1f)

        oesTexId = createExternalOesTexture()
        val st = SurfaceTexture(oesTexId).apply {
            setOnFrameAvailableListener {
                hasCameraFrame = true
            }
        }
        surfaceTexture = st
        mainHandler.post { onSurfaceTextureReady(st) }

        oesPreprocessProgram = createProgram(Shaders.FULLSCREEN_VERTEX_SHADER, Shaders.OES_PREPROCESS_FRAGMENT_SHADER)
        fallbackSynthProgram = createProgram(Shaders.FULLSCREEN_VERTEX_SHADER, Shaders.FALLBACK_SYNTH_FRAGMENT_SHADER)
        copyProgram = createProgram(Shaders.FULLSCREEN_VERTEX_SHADER, Shaders.COPY_FRAGMENT_SHADER)
        rdProgram = createProgram(Shaders.FULLSCREEN_VERTEX_SHADER, Shaders.REACTION_DIFFUSION_FRAGMENT_SHADER)

        filterPrograms.clear()
        for (spec in OpticalFilters.builtIn) {
            filterPrograms[spec.id] = createProgram(
                Shaders.FULLSCREEN_VERTEX_SHADER,
                Shaders.buildBuiltInFragmentShader(spec.id)
            )
        }

        currentFbo = createFbo(720, 960)
        atlasFbo = createFbo(1024, 1280) // 4x4 grid of 256x320 frames
        rdFboA = createFbo(270, 360)
        rdFboB = createFbo(270, 360)
        seedReactionDiffusion()
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        viewportWidth = width.coerceAtLeast(1)
        viewportHeight = height.coerceAtLeast(1)
        GLES20.glViewport(0, 0, viewportWidth, viewportHeight)
    }

    override fun onDrawFrame(gl: GL10?) {
        // Compile any newly added custom plugins on the GL thread
        if (pendingCustomShaders.isNotEmpty()) {
            val entries = pendingCustomShaders.entries.toList()
            for ((id, raw) in entries) {
                pendingCustomShaders.remove(id)
                try {
                    val prog = createProgram(
                        Shaders.FULLSCREEN_VERTEX_SHADER,
                        Shaders.buildCustomFragmentShader(raw)
                    )
                    filterPrograms.remove(id)?.let { old -> GLES20.glDeleteProgram(old) }
                    filterPrograms[id] = prog
                } catch (_: Exception) {
                    // Validated upfront in PluginStudio; ignore invalid fallback
                }
            }
        }

        if (pendingReseed) {
            pendingReseed = false
            seedReactionDiffusion()
        }

        val curFbo = currentFbo ?: return
        val atlFbo = atlasFbo ?: return
        val fboA = rdFboA ?: return
        val fboB = rdFboB ?: return

        val elapsed = (System.currentTimeMillis() - startTimeMs) * 0.001f
        val state = renderState

        // 1. Update Camera SurfaceTexture -> currentFbo
        val st = surfaceTexture
        if (st != null && hasCameraFrame) {
            try {
                st.updateTexImage()
                st.getTransformMatrix(stMatrix)
            } catch (_: Exception) {
            }

            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, curFbo.fboId)
            GLES20.glViewport(0, 0, curFbo.width, curFbo.height)
            bindQuad(oesPreprocessProgram)
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTexId)
            GLES20.glUniform1i(GLES20.glGetUniformLocation(oesPreprocessProgram, "u_source"), 0)
            GLES20.glUniformMatrix4fv(
                GLES20.glGetUniformLocation(oesPreprocessProgram, "u_stMatrix"),
                1,
                false,
                stMatrix,
                0
            )
            GLES20.glUniform2f(
                GLES20.glGetUniformLocation(oesPreprocessProgram, "u_sourceSize"),
                sourceWidth.toFloat(),
                sourceHeight.toFloat()
            )
            GLES20.glUniform2f(
                GLES20.glGetUniformLocation(oesPreprocessProgram, "u_targetSize"),
                curFbo.width.toFloat(),
                curFbo.height.toFloat()
            )
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6)
        } else {
            // Render synthetic optical test target if camera permission/hardware is not yet active
            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, curFbo.fboId)
            GLES20.glViewport(0, 0, curFbo.width, curFbo.height)
            bindQuad(fallbackSynthProgram)
            GLES20.glUniform1f(GLES20.glGetUniformLocation(fallbackSynthProgram, "u_time"), elapsed)
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6)
        }

        // 2. Push current frame into 4x4 Temporal Ring Buffer Atlas
        frameCounter++
        if (frameCounter % 2 == 0 || frameCounter <= 16) {
            atlasHead = (atlasHead + 1) % 16
            val col = atlasHead % 4
            val row = atlasHead / 4
            val tileW = atlFbo.width / 4
            val tileH = atlFbo.height / 4

            GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, atlFbo.fboId)
            GLES20.glViewport(col * tileW, row * tileH, tileW, tileH)
            bindQuad(copyProgram)
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, curFbo.texId)
            GLES20.glUniform1i(GLES20.glGetUniformLocation(copyProgram, "u_tex"), 0)
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6)
        }

        // 3. Advance Gray-Scott Reaction-Diffusion when Bio-Turing is active
        if (state.filterId == "bio-turing") {
            repeat(2) {
                val readFbo = if (rdIndex == 0) fboA else fboB
                val writeFbo = if (rdIndex == 0) fboB else fboA

                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, writeFbo.fboId)
                GLES20.glViewport(0, 0, writeFbo.width, writeFbo.height)
                bindQuad(rdProgram)

                GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, readFbo.texId)
                GLES20.glUniform1i(GLES20.glGetUniformLocation(rdProgram, "u_rdPrev"), 0)

                GLES20.glActiveTexture(GLES20.GL_TEXTURE1)
                GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, curFbo.texId)
                GLES20.glUniform1i(GLES20.glGetUniformLocation(rdProgram, "u_current"), 1)

                GLES20.glUniform2f(
                    GLES20.glGetUniformLocation(rdProgram, "u_texelSize"),
                    1f / writeFbo.width,
                    1f / writeFbo.height
                )
                GLES20.glUniform1f(GLES20.glGetUniformLocation(rdProgram, "u_feedParam"), state.p1)
                GLES20.glUniform1f(GLES20.glGetUniformLocation(rdProgram, "u_time"), elapsed)
                GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6)

                rdIndex = 1 - rdIndex
            }
        }

        // 4. Final Optical Filter Pass to Screen
        val activeProg = filterPrograms[state.filterId] ?: filterPrograms["slit-scan"] ?: return
        val activeRd = if (rdIndex == 0) fboA else fboB

        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
        GLES20.glViewport(0, 0, viewportWidth, viewportHeight)
        bindQuad(activeProg)

        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, curFbo.texId)
        GLES20.glUniform1i(GLES20.glGetUniformLocation(activeProg, "u_current"), 0)

        GLES20.glActiveTexture(GLES20.GL_TEXTURE1)
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, atlFbo.texId)
        GLES20.glUniform1i(GLES20.glGetUniformLocation(activeProg, "u_atlas"), 1)

        GLES20.glActiveTexture(GLES20.GL_TEXTURE2)
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, activeRd.texId)
        GLES20.glUniform1i(GLES20.glGetUniformLocation(activeProg, "u_rd"), 2)

        GLES20.glUniform2f(
            GLES20.glGetUniformLocation(activeProg, "u_resolution"),
            viewportWidth.toFloat(),
            viewportHeight.toFloat()
        )
        GLES20.glUniform2f(
            GLES20.glGetUniformLocation(activeProg, "u_texelSize"),
            1f / curFbo.width,
            1f / curFbo.height
        )
        GLES20.glUniform1f(GLES20.glGetUniformLocation(activeProg, "u_time"), elapsed)
        GLES20.glUniform1f(GLES20.glGetUniformLocation(activeProg, "u_atlasHead"), atlasHead.toFloat())
        GLES20.glUniform1f(GLES20.glGetUniformLocation(activeProg, "u_p1"), state.p1)
        GLES20.glUniform1f(GLES20.glGetUniformLocation(activeProg, "u_p2"), state.p2)
        GLES20.glUniform1f(GLES20.glGetUniformLocation(activeProg, "u_p3"), state.p3)
        GLES20.glUniform1f(GLES20.glGetUniformLocation(activeProg, "u_split"), state.splitRatio)

        GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6)

        // 5. Capture frame if shutter was pressed
        val captureCb = pendingCaptureCallback
        if (captureCb != null) {
            pendingCaptureCallback = null
            val bmp = readViewportBitmap(viewportWidth, viewportHeight)
            mainHandler.post { captureCb(bmp) }
        }
    }

    private fun readViewportBitmap(w: Int, h: Int): Bitmap {
        val buf = ByteBuffer.allocateDirect(w * h * 4).order(ByteOrder.LITTLE_ENDIAN)
        GLES20.glReadPixels(0, 0, w, h, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, buf)
        buf.rewind()

        val rawPixels = IntArray(w * h)
        buf.asIntBuffer().get(rawPixels)

        // Flip vertically & convert ABGR (little-endian RGBA bytes) -> ARGB
        val argb = IntArray(w * h)
        for (y in 0 until h) {
            val srcRow = (h - 1 - y) * w
            val dstRow = y * w
            for (x in 0 until w) {
                val px = rawPixels[srcRow + x]
                val r = px and 0xFF
                val g = (px ushr 8) and 0xFF
                val b = (px ushr 16) and 0xFF
                val a = (px ushr 24) and 0xFF
                argb[dstRow + x] = (a shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
        return Bitmap.createBitmap(argb, w, h, Bitmap.Config.ARGB_8888)
    }

    private fun seedReactionDiffusion() {
        val fboA = rdFboA ?: return
        val fboB = rdFboB ?: return
        val w = fboA.width
        val h = fboA.height
        val bytes = ByteArray(w * h * 4)
        for (y in 0 until h) {
            for (x in 0 until w) {
                val idx = (y * w + x) * 4
                val cx = x.toFloat() / w - 0.5f
                val cy = y.toFloat() / h - 0.5f
                val dist = kotlin.math.hypot(cx.toDouble(), cy.toDouble())
                val seed = (kotlin.math.sin(x * 0.25) * kotlin.math.cos(y * 0.25) > 0.65 || dist < 0.08)
                bytes[idx] = 255.toByte()
                bytes[idx + 1] = if (seed) 180.toByte() else 0
                bytes[idx + 2] = 0
                bytes[idx + 3] = 255.toByte()
            }
        }
        val buffer = ByteBuffer.allocateDirect(bytes.size).apply {
            put(bytes)
            position(0)
        }
        for (fbo in listOf(fboA, fboB)) {
            buffer.position(0)
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, fbo.texId)
            GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, w, h, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, buffer)
        }
    }

    private fun bindQuad(program: Int) {
        GLES20.glUseProgram(program)
        quadBuffer.position(0)
        val posLoc = GLES20.glGetAttribLocation(program, "a_position")
        GLES20.glEnableVertexAttribArray(posLoc)
        GLES20.glVertexAttribPointer(posLoc, 2, GLES20.GL_FLOAT, false, 0, quadBuffer)
    }

    private fun createExternalOesTexture(): Int {
        val ids = IntArray(1)
        GLES20.glGenTextures(1, ids, 0)
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, ids[0])
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
        return ids[0]
    }

    private fun createTexture2D(width: Int, height: Int): Int {
        val ids = IntArray(1)
        GLES20.glGenTextures(1, ids, 0)
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, ids[0])
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, width, height, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
        return ids[0]
    }

    private fun createFbo(width: Int, height: Int): Fbo {
        val texId = createTexture2D(width, height)
        val fbos = IntArray(1)
        GLES20.glGenFramebuffers(1, fbos, 0)
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbos[0])
        GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, texId, 0)
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
        return Fbo(fbos[0], texId, width, height)
    }

    companion object {
        private fun compileShader(type: Int, src: String): Int {
            val shader = GLES20.glCreateShader(type)
            GLES20.glShaderSource(shader, src)
            GLES20.glCompileShader(shader)
            val status = IntArray(1)
            GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, status, 0)
            if (status[0] == 0) {
                val log = GLES20.glGetShaderInfoLog(shader)
                GLES20.glDeleteShader(shader)
                throw IllegalArgumentException(log.ifBlank { "GLSL compile error" })
            }
            return shader
        }

        private fun createProgram(vsSource: String, fsSource: String): Int {
            val vs = compileShader(GLES20.GL_VERTEX_SHADER, vsSource)
            val fs = compileShader(GLES20.GL_FRAGMENT_SHADER, fsSource)
            val program = GLES20.glCreateProgram()
            GLES20.glAttachShader(program, vs)
            GLES20.glAttachShader(program, fs)
            GLES20.glLinkProgram(program)
            val linked = IntArray(1)
            GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, linked, 0)
            GLES20.glDeleteShader(vs)
            GLES20.glDeleteShader(fs)
            if (linked[0] == 0) {
                val log = GLES20.glGetProgramInfoLog(program)
                GLES20.glDeleteProgram(program)
                throw IllegalArgumentException(log.ifBlank { "GLSL link error" })
            }
            return program
        }

        /**
         * Validates arbitrary user/AI GLSL code inside an offscreen EGL14 pbuffer context
         * so errors are caught before installing into the live viewfinder.
         */
        fun validateGlslOnEgl(rawShader: String): Result<Unit> {
            val display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
            if (display == EGL14.EGL_NO_DISPLAY) {
                return Result.failure(IllegalStateException("EGL display unavailable"))
            }
            val version = IntArray(2)
            if (!EGL14.eglInitialize(display, version, 0, version, 1)) {
                return Result.failure(IllegalStateException("EGL initialization failed"))
            }

            val attribList = intArrayOf(
                EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
                EGL14.EGL_RED_SIZE, 8,
                EGL14.EGL_GREEN_SIZE, 8,
                EGL14.EGL_BLUE_SIZE, 8,
                EGL14.EGL_NONE
            )
            val configs = arrayOfNulls<EGLConfig>(1)
            val numConfigs = IntArray(1)
            EGL14.eglChooseConfig(display, attribList, 0, configs, 0, 1, numConfigs, 0)
            val eglConfig = configs[0] ?: return Result.failure(IllegalStateException("No EGL ES2 config"))

            val ctxAttribs = intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE)
            val context = EGL14.eglCreateContext(display, eglConfig, EGL14.EGL_NO_CONTEXT, ctxAttribs, 0)
            val surfAttribs = intArrayOf(EGL14.EGL_WIDTH, 16, EGL14.EGL_HEIGHT, 16, EGL14.EGL_NONE)
            val surface = EGL14.eglCreatePbufferSurface(display, eglConfig, surfAttribs, 0)

            return try {
                EGL14.eglMakeCurrent(display, surface, surface, context)
                val fullFs = Shaders.buildCustomFragmentShader(rawShader)
                val prog = createProgram(Shaders.FULLSCREEN_VERTEX_SHADER, fullFs)
                GLES20.glDeleteProgram(prog)
                Result.success(Unit)
            } catch (e: Exception) {
                Result.failure(e)
            } finally {
                EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
                EGL14.eglDestroySurface(display, surface)
                EGL14.eglDestroyContext(display, context)
                EGL14.eglTerminate(display)
            }
        }
    }
}
