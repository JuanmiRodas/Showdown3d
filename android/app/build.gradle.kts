plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.ps3d.client"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ps3d.client"
        minSdk = 26          // WebView with WebGL2 + WebAssembly (Draco decoder)
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0-poc"
    }

    signingConfigs {
        // Fixed, non-secret debug key committed to the repo so every CI build can
        // update the previous install (a fresh random key would force an uninstall).
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        debug { signingConfig = signingConfigs.getByName("debug") }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // signingConfig is supplied via ~/.gradle/gradle.properties or CI secrets (Phase 6).
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    androidResources {
        // GLB / wasm must not be compressed so they can be memory-mapped quickly.
        noCompress += listOf("glb", "wasm", "ktx2")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
}
