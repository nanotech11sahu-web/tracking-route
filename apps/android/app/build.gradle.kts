import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
}

fun prop(name: String, default: String = ""): String = providers.gradleProperty(name).orNull ?: default
fun quoted(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

val localBaseUrl = prop("ftLocalBaseUrl", "https://pmcsmarttrack.com/api/v1/")
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.fieldtrack.app"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.pmcyellowpages.smarttrack"
        minSdk = 26
        targetSdk = 36
        versionCode = prop("ftVersionCode", "1").toInt()
        versionName = prop("ftVersionName", "1.0.0")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        buildConfigField("String", "PRIVACY_URL", quoted(prop("ftPrivacyUrl", "https://pmcsmarttrack.com/privacy")))
        buildConfigField("String", "COMPANY_NAME", quoted(prop("ftCompanyName", "your company")))
        buildConfigField("String", "FCM_APP_ID", quoted(prop("ftFcmAppId")))
        buildConfigField("String", "FCM_API_KEY", quoted(prop("ftFcmApiKey")))
        buildConfigField("String", "FCM_PROJECT_ID", quoted(prop("ftFcmProjectId")))
        buildConfigField("String", "FCM_SENDER_ID", quoted(prop("ftFcmSenderId")))
        buildConfigField("String", "CERT_PINS", quoted(""))
        buildConfigField("String", "SIGNING_CERT_SHA256", quoted(""))
    }

    // "play" goes to Google Play, which forbids an app updating itself. "direct" is the APK you send to phones yourself.
    flavorDimensions += "store"
    productFlavors {
        create("play") {
            dimension = "store"
            buildConfigField("boolean", "PLAY_BUILD", "true")
        }
        create("direct") {
            dimension = "store"
            isDefault = true
            buildConfigField("boolean", "PLAY_BUILD", "false")
        }
    }

    signingConfigs {
        if (keystoreProps.getProperty("storeFile") != null) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            buildConfigField("String", "BASE_URL", quoted(prop("ftDebugBaseUrl", localBaseUrl)))
            // The debug package is its own Firebase app, so it has its own app id.
            buildConfigField("String", "FCM_APP_ID", quoted(prop("ftFcmDebugAppId", prop("ftFcmAppId"))))
        }
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            buildConfigField("String", "BASE_URL", quoted(prop("ftReleaseBaseUrl", localBaseUrl)))
            buildConfigField("String", "CERT_PINS", quoted(prop("ftCertPins")))
            buildConfigField("String", "SIGNING_CERT_SHA256", quoted(prop("ftSigningCertSha256")))
        }
        create("staging") {
            initWith(getByName("release"))
            applicationIdSuffix = ".staging"
            versionNameSuffix = "-staging"
            matchingFallbacks += "release"
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            buildConfigField("String", "BASE_URL", quoted(prop("ftStagingBaseUrl", localBaseUrl)))
            buildConfigField("String", "CERT_PINS", quoted(""))
            buildConfigField("String", "SIGNING_CERT_SHA256", quoted(""))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "META-INF/versions/9/OSGI-INF/MANIFEST.MF")
    }

    testOptions.unitTests.isReturnDefaultValues = true
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.service)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons.core)
    debugImplementation(libs.compose.ui.tooling)

    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    implementation(libs.work.runtime.ktx)
    implementation(libs.datastore.preferences)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)
    implementation(libs.androidx.hilt.navigation.compose)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)

    implementation(libs.camera.camera2)
    implementation(libs.camera.lifecycle)
    implementation(libs.camera.view)
    implementation(libs.play.services.location)
    implementation(libs.mlkit.face)
    implementation(libs.firebase.messaging)
    implementation(libs.tink.android)

    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization)
    implementation(libs.okhttp)
    debugImplementation(libs.okhttp.logging)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)
    implementation(libs.coil.compose)
    implementation(libs.timber)
    implementation(libs.androidx.exifinterface)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
