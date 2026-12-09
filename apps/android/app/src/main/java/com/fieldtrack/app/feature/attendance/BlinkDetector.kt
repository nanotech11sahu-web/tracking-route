package com.fieldtrack.app.feature.attendance

/**
 * Liveness: exactly one face, eyes seen open, then closed, then open again.
 * A printed photo or a still screen cannot produce the open -> closed -> open sequence.
 */
class BlinkDetector(
    private val openThreshold: Float = 0.7f,
    private val closedThreshold: Float = 0.3f,
) {
    enum class Stage { NO_FACE, MULTIPLE_FACES, LOOK_AT_CAMERA, BLINK_NOW, PASSED }

    private enum class Phase { WAIT_OPEN, OPEN, CLOSED, DONE }

    private var phase = Phase.WAIT_OPEN
    var lastFaceCount = 0
        private set

    val passed: Boolean get() = phase == Phase.DONE

    fun onFrame(faceCount: Int, leftOpen: Float?, rightOpen: Float?): Stage {
        lastFaceCount = faceCount
        if (phase == Phase.DONE) return if (faceCount == 1) Stage.PASSED else stageFor(faceCount)
        if (faceCount != 1) {
            if (faceCount == 0) phase = Phase.WAIT_OPEN
            return stageFor(faceCount)
        }
        if (leftOpen == null || rightOpen == null) return Stage.LOOK_AT_CAMERA
        val open = leftOpen > openThreshold && rightOpen > openThreshold
        val closed = leftOpen < closedThreshold && rightOpen < closedThreshold
        phase = when (phase) {
            Phase.WAIT_OPEN -> if (open) Phase.OPEN else Phase.WAIT_OPEN
            Phase.OPEN -> if (closed) Phase.CLOSED else Phase.OPEN
            Phase.CLOSED -> if (open) Phase.DONE else Phase.CLOSED
            Phase.DONE -> Phase.DONE
        }
        return when (phase) {
            Phase.WAIT_OPEN -> Stage.LOOK_AT_CAMERA
            Phase.OPEN, Phase.CLOSED -> Stage.BLINK_NOW
            Phase.DONE -> Stage.PASSED
        }
    }

    fun reset() {
        phase = Phase.WAIT_OPEN
        lastFaceCount = 0
    }

    private fun stageFor(faceCount: Int) = if (faceCount == 0) Stage.NO_FACE else Stage.MULTIPLE_FACES
}
