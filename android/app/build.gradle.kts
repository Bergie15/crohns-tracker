plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The web app (index.html, css, js, icons) lives at the repo root and is
// bundled into the APK as assets, so the app works fully offline.
val copyWebAssets by tasks.registering(Sync::class) {
    from(rootProject.projectDir.parentFile) {
        include("index.html", "css/**", "js/**", "icons/**", "manifest.webmanifest")
    }
    into(layout.buildDirectory.dir("generated/webassets"))
}

val keystoreFile: String? = System.getenv("KEYSTORE_FILE")

android {
    namespace = "io.github.bergie15.gutlog"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.bergie15.gutlog"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = "1.0.$versionCode"
    }

    signingConfigs {
        create("release") {
            if (keystoreFile != null) {
                storeFile = file(keystoreFile)
                storeType = "pkcs12"
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = "gutlog"
                keyPassword = System.getenv("KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystoreFile != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    sourceSets["main"].assets.srcDir(copyWebAssets)
}

tasks.named("preBuild") { dependsOn(copyWebAssets) }

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
