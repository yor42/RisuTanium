package io.github.yor42.risutanium

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import org.json.JSONArray
import org.json.JSONObject

// The provider verbs of the saf-tree plugin. A plain class: it knows no Tauri type, so the plugin class
// only forwards to it and a later JNI route can call the same methods. It holds the application
// context, never an Activity, and every method returns a finished JSON text whose strings all passed
// SafTreePolicy.asciiEscape. It decides nothing about which folders or names are allowed: Rust builds
// every document URI, and the shape checks here only refuse a string that is not a content URI.
// Every method blocks on the provider, so the caller runs them off the main thread.
class SafTreeOps(private val context: Context) {
  private val resolver: ContentResolver
    get() = context.contentResolver

  fun noBackupDir(): String = JSONObject().put("path", text(context.noBackupFilesDir.absolutePath)).toString()

  // Takes read and write on the exact string the picker returned.
  fun takePersistable(treeUri: String): String {
    val uri = tree(treeUri)
    resolver.takePersistableUriPermission(uri, READ_WRITE)
    return EMPTY
  }

  // Releases the exact string given, which Rust took from the persisted list.
  fun releasePersistable(treeUri: String): String {
    val uri = tree(treeUri)
    resolver.releasePersistableUriPermission(uri, READ_WRITE)
    return EMPTY
  }

  fun persisted(): String {
    val rows = JSONArray()
    for (grant in resolver.persistedUriPermissions) {
      val uri = SafTreePolicy.asciiEscape(grant.uri.toString())
      if (uri == null) {
        rows.put(unrepresentable())
      } else {
        rows.put(JSONObject().put("uri", uri).put("read", grant.isReadPermission).put("write", grant.isWritePermission))
      }
    }
    return JSONObject().put("rows", rows).toString()
  }

  // The tree's own root document. It is asked through a client of the provider, not through the
  // resolver, whose null cursor also stands for a dead provider.
  fun rootInfo(treeUri: String): String {
    val uri = tree(treeUri)
    val root = DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri))
    val asked = document(root.toString())
    return SafTreePolicy.rootReply(
      { resolver.acquireUnstableContentProviderClient(asked) },
      { client ->
        client.query(asked, COLUMNS, null, null, null)?.use {
          if (!it.moveToFirst()) throw java.io.FileNotFoundException("no such document")
          row(it).toString()
        }
      },
      { it.close() },
    )
  }

  // One document's row, or not-found when the provider has none.
  fun query(docUri: String): String {
    val uri = document(docUri)
    val cursor = resolver.query(uri, COLUMNS, null, null, null) ?: throw IllegalStateException("provider returned no cursor")
    cursor.use {
      if (!it.moveToFirst()) throw java.io.FileNotFoundException("no such document")
      return row(it).toString()
    }
  }

  fun list(treeUri: String, docUri: String): String {
    val tree = tree(treeUri)
    val parent = document(docUri)
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(parent))
    val cursor = resolver.query(children, COLUMNS, null, null, null) ?: throw IllegalStateException("provider returned no cursor")
    val rows = JSONArray()
    cursor.use {
      while (it.moveToNext()) {
        if (rows.length() >= SafTreePolicy.MAX_ROWS) throw IllegalStateException("listing is too long")
        rows.put(row(it))
      }
    }
    return JSONObject().put("rows", rows).toString()
  }

  // Opens a descriptor and detaches it: the caller now owns the raw fd and must adopt it at once.
  fun openRead(docUri: String): String = openFd(docUri, "r")

  private fun openFd(docUri: String, mode: String): String {
    val uri = document(docUri)
    require(SafTreePolicy.isAllowedMode(mode)) { "mode is not allowed" }
    val descriptor = resolver.openFileDescriptor(uri, mode) ?: throw IllegalStateException("provider returned no descriptor")
    return JSONObject().put("fd", descriptor.detachFd()).toString()
  }

  // The mutating verbs. Each refuses a bad argument before the provider call (kind "refused"); once the
  // call is issued every failure but a permission one is "uncertain". The reply names the document the
  // provider made or left and never throws: Rust compares it with the name it asked for.
  fun createFile(parentUri: String, nameEnc: String): String {
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(parentUri))
    val name = SafTreePolicy.refuseName(nameEnc)
    val parent = Uri.parse(parentUri)
    val created = SafTreePolicy.afterCall { DocumentsContract.createDocument(resolver, parent, CREATED_MIME, name) }
    return SafTreePolicy.changedReply { DocumentsContract.getDocumentId(created) }
  }

  // Creates a directory named as asked, or whatever the provider made of the name; Rust compares the id.
  fun createDir(parentUri: String, nameEnc: String): String =
    SafTreePolicy.createDirReply(
      parentUri,
      nameEnc,
      { name, mime -> DocumentsContract.createDocument(resolver, Uri.parse(parentUri), mime, name) },
      { DocumentsContract.getDocumentId(it) },
    )

  // Opens a writable descriptor and detaches it. Mode "r" goes through openRead and "w" is never allowed.
  fun openWrite(docUri: String, mode: String): String {
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(docUri))
    SafTreePolicy.refuseUnless(SafTreePolicy.isWriteMode(mode))
    val uri = Uri.parse(docUri)
    val fd = SafTreePolicy.afterCall { resolver.openFileDescriptor(uri, mode)?.detachFd() }
    return SafTreePolicy.fdReply(fd)
  }

  fun rename(docUri: String, nameEnc: String): String {
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(docUri))
    val name = SafTreePolicy.refuseName(nameEnc)
    val uri = Uri.parse(docUri)
    val renamed = SafTreePolicy.afterCall { DocumentsContract.renameDocument(resolver, uri, name) }
    return SafTreePolicy.changedReply { DocumentsContract.getDocumentId(renamed) }
  }

  fun move(docUri: String, fromParentUri: String, toParentUri: String): String {
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(docUri))
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(fromParentUri))
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(toParentUri))
    val uri = Uri.parse(docUri)
    val from = Uri.parse(fromParentUri)
    val to = Uri.parse(toParentUri)
    val moved = SafTreePolicy.afterCall { DocumentsContract.moveDocument(resolver, uri, from, to) }
    return SafTreePolicy.changedReply { DocumentsContract.getDocumentId(moved) }
  }

  // Deletes one file. A directory is refused before the delete, because deleteDocument removes a whole tree.
  fun deleteFile(docUri: String): String {
    SafTreePolicy.refuseUnless(SafTreePolicy.isDocumentUriShape(docUri))
    val uri = Uri.parse(docUri)
    SafTreePolicy.deleteChecked({ mimeOf(uri) }, { DocumentsContract.deleteDocument(resolver, uri) })
    return EMPTY
  }

  // The document's MIME type, or null when the provider has no row for it.
  private fun mimeOf(uri: Uri): String? {
    val cursor = resolver.query(uri, MIME_COLUMN, null, null, null) ?: return null
    cursor.use {
      return if (it.moveToFirst()) it.getString(0) else null
    }
  }

  // Closes a descriptor whose reply could not be delivered, so it does not outlive its caller.
  fun closeDetached(reply: String) {
    val fd = JSONObject(reply).optInt("fd", -1)
    if (fd >= 0) android.os.ParcelFileDescriptor.adoptFd(fd).close()
  }

  private fun tree(text: String): Uri {
    require(SafTreePolicy.isTreeUriShape(text)) { "not a tree uri" }
    return Uri.parse(text)
  }

  private fun document(text: String): Uri {
    require(SafTreePolicy.isDocumentUriShape(text)) { "not a document uri" }
    return Uri.parse(text)
  }

  private fun text(value: String): String = SafTreePolicy.asciiEscape(value) ?: throw IllegalStateException("text has no ascii form")

  private fun unrepresentable(): JSONObject = JSONObject().put("unrepresentable", true)

  // A row whose id, name or mime has no ASCII form is reported as a marker with no text at all.
  private fun row(cursor: Cursor): JSONObject {
    val id = cursor.getString(0)?.let { SafTreePolicy.asciiEscape(it) } ?: return unrepresentable()
    val name = (cursor.getString(1) ?: "").let { SafTreePolicy.asciiEscape(it) } ?: return unrepresentable()
    val mime = (cursor.getString(2) ?: "").let { SafTreePolicy.asciiEscape(it) } ?: return unrepresentable()
    return JSONObject()
      .put("id", id)
      .put("name", name)
      .put("mime", mime)
      .put("size", if (cursor.isNull(3)) -1L else cursor.getLong(3))
      .put("mtime", if (cursor.isNull(4)) -1L else cursor.getLong(4))
      .put("flags", if (cursor.isNull(5)) 0 else cursor.getInt(5))
  }

  companion object {
    private const val EMPTY = "{}"

    // A generic type: a provider that knows the type may add an extension to the name.
    private const val CREATED_MIME = "application/octet-stream"
    private val MIME_COLUMN = arrayOf(DocumentsContract.Document.COLUMN_MIME_TYPE)
    private const val READ_WRITE = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

    // The order is the column index the row builder reads.
    private val COLUMNS = arrayOf(
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE,
      DocumentsContract.Document.COLUMN_SIZE,
      DocumentsContract.Document.COLUMN_LAST_MODIFIED,
      DocumentsContract.Document.COLUMN_FLAGS,
    )
  }
}
