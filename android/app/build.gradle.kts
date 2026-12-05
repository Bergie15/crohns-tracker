import javax.inject.Inject

plugins {
    id("com.android.application")
}

// The web app (index.html, css, js, icons) lives at the repo root and is
// bundled into the APK as assets, so the app works fully offline. AGP 9 takes
// generated asset folders through the variant API (below), which needs a task
// with a DirectoryProperty output.
abstract class CopyWebAssets : DefaultTask() {
    @get:Internal
    abstract val webRoot: DirectoryProperty

    @get:Input
    abstract val patterns: ListProperty<String>

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    val webFiles: FileTree
        get() = webRoot.asFileTree.matching { include(patterns.get()) }

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun copy() {
        files.sync {
            from(webRoot) { include(patterns.get()) }
            into(outputDir)
        }
    }
}

val copyWebAssets = tasks.register<CopyWebAssets>("copyWebAssets") {
    webRoot.set(rootProject.layout.projectDirectory.dir(".."))
    patterns.set(listOf("index.html", "css/**", "js/**", "icons/**", "manifest.webmanifest"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(copyWebAssets, CopyWebAssets::outputDir)
    }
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
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
