package com.fieldtrack.app.core.util

import java.util.UUID

object Ids {
    fun uuid(): String = UUID.randomUUID().toString()
}
