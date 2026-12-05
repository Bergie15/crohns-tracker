plugins {
    id("com.android.application") version "9.5.3" apply false
    // AGP 9 compiles Kotlin itself ("built-in Kotlin"), so the app module no
    // longer applies this plugin; declaring it here pins the Kotlin version.
    id("org.jetbrains.kotlin.android") version "2.5.0" apply false
}
