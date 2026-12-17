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

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# The page calls the gesture-inset bridge by name through addJavascriptInterface.
-keep class io.github.yor42.risutanium.GestureInsetBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page reads the keyboard state bridge by name the same way.
-keep class io.github.yor42.risutanium.ImeBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page reads the touch-exploration (TalkBack) state bridge by name the same way.
-keep class io.github.yor42.risutanium.AccessibilityBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page calls the system-bar colour bridge by name the same way.
-keep class io.github.yor42.risutanium.SystemBarsBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page calls the keep-screen-on bridge by name the same way.
-keep class io.github.yor42.risutanium.KeepScreenOnBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page calls the keep-alive service bridge by name the same way.
-keep class io.github.yor42.risutanium.KeepAliveBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page calls the reply-notification bridge by name the same way.
-keep class io.github.yor42.risutanium.ReplyNotificationsBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page takes the files other apps opened through the opened-files bridge by name the same way.
-keep class io.github.yor42.risutanium.OpenedFilesBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page arms and takes the import pick capture through its legacy bridge by name the same way.
-keep class io.github.yor42.risutanium.ImportPickBridge {
    @android.webkit.JavascriptInterface public <methods>;
}

# The page writes script-call marks into the exit record through this object by name.
-keep class io.github.yor42.risutanium.ExitMarksBridge {
    @android.webkit.JavascriptInterface public <methods>;
}