package com.fieldtrack.app.smoke

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.Text
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.serialization.Serializable

@Entity data class S(@PrimaryKey val id: String)
@Dao interface SDao { @Query("SELECT * FROM S") suspend fun all(): List<S> }
@Database(entities = [S::class], version = 1) abstract class SDb : RoomDatabase() { abstract fun d(): SDao }
@Serializable data class J(val a: Int)

@AndroidEntryPoint
class SmokeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { Text("ok") }
    }
}
