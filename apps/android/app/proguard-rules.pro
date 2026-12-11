# Retrofit needs generic signatures of the API interface and its envelope types.
-keepattributes Signature, InnerClasses, EnclosingMethod, *Annotation*, Exceptions
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-keep interface com.fieldtrack.app.core.network.FieldTrackApi { *; }

# kotlinx.serialization: keep generated serializers of app models.
-keepclassmembers @kotlinx.serialization.Serializable class com.fieldtrack.app.** {
    *** Companion;
    *** INSTANCE;
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.fieldtrack.app.**$$serializer { *; }

# Tink / ErrorProne annotations referenced but not shipped.
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn com.google.api.client.**
-dontwarn org.joda.time.**

# OkHttp logging is debug-only and loaded reflectively.
-dontwarn okhttp3.logging.**
