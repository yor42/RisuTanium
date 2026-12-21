package io.github.yor42.risutanium

import java.io.File
import java.lang.reflect.Modifier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

// Every native method NativeStreams declares must have a Rust export of the matching JNI name in lib.rs, and
// every such Rust export must have its Kotlin declaration. A drift on either side links on no host build and
// surfaces only as an UnsatisfiedLinkError on a device.
class NativeStreamsLinkageTest {
  private val prefix = "Java_io_github_yor42_risutanium_NativeStreams_"

  // RISU_LIB_RS names the file when the Android project is copied away from its repository; otherwise it is
  // the lib.rs of the repository that holds this project (src-tauri/gen/android).
  private fun libRs(): File {
    val override = System.getenv("RISU_LIB_RS")
    if (!override.isNullOrEmpty()) {
      return File(override)
    }
    var dir: File? = File(System.getProperty("user.dir")).absoluteFile
    while (dir != null) {
      if (File(dir, "gen/android").isDirectory) {
        return File(dir, "src/lib.rs")
      }
      dir = dir.parentFile
    }
    fail("No ancestor of user.dir holds gen/android; set RISU_LIB_RS")
    throw IllegalStateException("unreachable")
  }

  @Test
  fun native_methods_match_the_rust_exports() {
    val source = libRs()
    assertTrue("lib.rs not found at $source", source.isFile)
    val exported = Regex(
      "#\\[no_mangle\\]\\s*\\r?\\n\\s*pub extern \"system\" fn " + prefix + "(\\w+)\\("
    ).findAll(source.readText()).map { it.groupValues[1] }.toSet()
    val declared = NativeStreams::class.java.declaredMethods
      .filter { Modifier.isNative(it.modifiers) }
      .map { it.name }
      .toSet()
    assertEquals(declared, exported)
    assertTrue(declared.contains("cancelChatStreams"))
    assertTrue("only ${declared.size} native methods found", declared.size >= 10)
  }
}
