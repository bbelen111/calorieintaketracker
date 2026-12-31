# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Preserve line numbers for readable crash stack traces when R8 is enabled.
-keepattributes SourceFile,LineNumberTable

# Energy Map native entry point, custom Capacitor plugins, and WorkManager worker.
-keep public class com.energymap.tracker.MainActivity { *; }
-keep public class com.energymap.tracker.HealthNutritionPlugin { *; }
-keep public class com.energymap.tracker.NotificationReliabilityPlugin { *; }
-keep public class com.energymap.tracker.WorkoutDetailsPlugin { *; }
-keep public class com.energymap.tracker.UnimportedWorkoutWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
