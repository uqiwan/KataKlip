# KataKlip R8 / ProGuard Keep Rules for Minified Release APKs
-keepattributes *Annotation*
-keepattributes Signature,InnerClasses,EnclosingMethod

# Preserve Android WebView JavascriptInterface methods (AndroidFloatingBridge)
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Preserve KataKlip native classes and services
-keep class com.manuskrip.affiliatescript.** { *; }

# Preserve Capacitor runtime & plugins
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}

# Google Play Services ML Kit OCR (thin client)
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.tasks.** { *; }
-dontwarn com.google.mlkit.**
-dontwarn org.codehaus.mojo.animal_sniffer.IgnoreJRERequirement
