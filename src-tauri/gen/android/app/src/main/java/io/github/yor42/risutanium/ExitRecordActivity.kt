package io.github.yor42.risutanium

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.util.TimeZone

private const val TAG = "ExitRecordView"

// The read-only crash record view, opened from the launcher shortcut. It is not exported: the launcher
// starts it by publisher identity. It shows the text and offers Copy; there is no clear action.
// The window background is the fixed navy launch canvas in every uiMode, so the colors here are
// explicit: the DayNight theme's default text and status-bar icon colors would be dark on navy in
// light mode.
class ExitRecordActivity : ComponentActivity() {
  private lateinit var text: TextView

  override fun onCreate(savedInstanceState: Bundle?) {
    // Dark bar style gives light status-bar and navigation icons; the bars stay transparent over the
    // padded content. Called before super.onCreate, as MainActivity does.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
    )
    super.onCreate(savedInstanceState)
    val density = resources.displayMetrics.density
    fun dp(value: Int) = (value * density).toInt()

    val canvas = getColor(R.color.loading_background)
    val ink = Color.WHITE

    val copy = Button(this).apply {
      setText(R.string.exit_record_copy)
      setTextColor(ink)
      isAllCaps = false
      minimumHeight = dp(48)
      background = GradientDrawable().apply {
        setColor(BUTTON_COLOR)
        cornerRadius = dp(8).toFloat()
      }
      setOnClickListener { copyText() }
    }
    text = TextView(this).apply {
      setTextColor(ink)
      typeface = Typeface.MONOSPACE
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setTextIsSelectable(true)
      setPadding(dp(16), dp(8), dp(16), dp(16))
    }
    val scroll = ScrollView(this).apply {
      addView(text)
    }
    val bar = LinearLayout(this).apply {
      gravity = Gravity.END
      setPadding(dp(16), dp(8), dp(16), dp(8))
      addView(copy, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
    }
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(canvas)
      addView(bar, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
      addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
    }
    setContentView(root)
    setTitle(R.string.exit_record_title)

    // The content frame is padded clear of the bars and a cutout; the listener runs on every dispatch
    // (rotation, navigation-mode switch, fold posture). The screen has no editable field, so the
    // keyboard and gesture insets are not read.
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets.inset(bars.left, bars.top, bars.right, bars.bottom)
    }

    try {
      ExitRecorder.startProcess(applicationContext)
    } catch (error: Throwable) {
      Log.w(TAG, "record not started", error)
    }
    val header = headerText()
    text.text = header
    ExitRecorder.render(header, TimeZone.getDefault()) { rendered ->
      runOnUiThread { if (!isDestroyed) text.text = rendered }
    }
  }

  private fun headerText(): String {
    val version = try {
      @Suppress("DEPRECATION")
      packageManager.getPackageInfo(packageName, 0).versionName ?: ""
    } catch (error: Exception) {
      Log.w(TAG, "version not read", error)
      ""
    }
    return ExitRecordFormat.headerLine(version, Build.VERSION.SDK_INT, Build.MODEL)
  }

  private fun copyText() {
    try {
      val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText(getString(R.string.exit_record_title), text.text))
      // From API 33 the system shows its own confirmation.
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        Toast.makeText(this, R.string.exit_record_copied, Toast.LENGTH_SHORT).show()
      }
    } catch (error: Exception) {
      Log.w(TAG, "copy failed", error)
    }
  }

  private companion object {
    const val BUTTON_COLOR = 0xFF1E2562.toInt()
  }
}
