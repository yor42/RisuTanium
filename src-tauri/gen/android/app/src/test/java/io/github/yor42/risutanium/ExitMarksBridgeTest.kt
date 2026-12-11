package io.github.yor42.risutanium

import android.webkit.JavascriptInterface
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ExitMarksBridgeTest {
  // Every frame can call this object, so it may expose exactly one void write method and nothing that
  // returns record data.
  @Test
  fun theObjectExposesExactlyOneVoidMarkMethod() {
    val annotated = ExitMarksBridge::class.java.methods.filter { it.isAnnotationPresent(JavascriptInterface::class.java) }
    assertEquals("annotated methods: " + annotated.map { it.name }, 1, annotated.size)
    val method = annotated.single()
    assertEquals("mark", method.name)
    assertEquals(
      listOf(Int::class.javaPrimitiveType, Int::class.javaPrimitiveType, Double::class.javaPrimitiveType, Double::class.javaPrimitiveType),
      method.parameterTypes.toList()
    )
    assertEquals(Void.TYPE, method.returnType)
  }

  // Declared methods of the class itself, so a public helper that is not annotated still cannot
  // become reachable by an annotation added later without this test noticing the extra surface.
  @Test
  fun noOtherPublicMethodIsDeclared() {
    val declared = ExitMarksBridge::class.java.declaredMethods.filter { java.lang.reflect.Modifier.isPublic(it.modifiers) }
    assertTrue("public methods: " + declared.map { it.name }, declared.map { it.name } == listOf("mark"))
  }
}
