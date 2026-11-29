plugins {
    id("com.android.application")
}

android {
    namespace = "de.madsquirrel.hoerspielkiste"
    compileSdk = 35

    defaultConfig {
        applicationId = "de.madsquirrel.hoerspielkiste"
        minSdk = 24
        targetSdk = 35
        // Jeder CI-Lauf bekommt eine höhere Nummer, damit die neue APK als Update installiert werden kann.
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
    }

    // Signatur aus der CI (Workflow „Android – APK bauen“): Der Keystore wird dort aus android/keystore.enc
    // mit dem GitHub-Secret ANDROID_KEY_PASSWORD entschlüsselt. Ohne diese Variablen: unsigniert.
    val keystorePfad = System.getenv("ANDROID_KEYSTORE")
    val keyPasswort = System.getenv("ANDROID_KEY_PASSWORD")
    signingConfigs {
        if (keystorePfad != null && keyPasswort != null) {
            create("release") {
                storeFile = file(keystorePfad)
                storePassword = keyPasswort
                keyAlias = "hoerspielkiste"
                keyPassword = keyPasswort
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePfad != null && keyPasswort != null) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
