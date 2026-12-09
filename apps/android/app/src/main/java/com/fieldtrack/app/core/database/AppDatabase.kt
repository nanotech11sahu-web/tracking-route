package com.fieldtrack.app.core.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Database(
    entities = [
        LocationPointEntity::class,
        DeviceEventEntity::class,
        SessionEntity::class,
        PendingActionEntity::class,
        VisitEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun points(): PointDao
    abstract fun events(): EventDao
    abstract fun sessions(): SessionDao
    abstract fun actions(): ActionDao
    abstract fun visits(): VisitDao
}

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {
    @Provides
    @Singleton
    fun database(@ApplicationContext context: Context): AppDatabase =
        Room.databaseBuilder(context, AppDatabase::class.java, "fieldtrack.db").build()

    @Provides fun points(db: AppDatabase) = db.points()
    @Provides fun events(db: AppDatabase) = db.events()
    @Provides fun sessions(db: AppDatabase) = db.sessions()
    @Provides fun actions(db: AppDatabase) = db.actions()
    @Provides fun visits(db: AppDatabase) = db.visits()
}
