package dev.risu.safspike;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.view.WindowManager;
import android.widget.TextView;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileWriter;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.zip.CRC32;

/**
 * Throwaway SAF tree spike (#2126). One Activity, driven by `am start` extras:
 *   cmd=pick [initial=root|download|none] | status | release | run (p=<phase> ...) | info
 * Results are appended to <externalFilesDir>/results.log and logcat tag SAFSPIKE.
 * Synthetic data only. Not product code.
 */
public class MainActivity extends Activity {
    static final String TAG = "SAFSPIKE";
    static final String AUTH = "com.android.externalstorage.documents";
    static final int REQ_PICK = 41;
    static final String[] PROJ = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED,
            DocumentsContract.Document.COLUMN_FLAGS};
    static final String[] PROJ_ID = {DocumentsContract.Document.COLUMN_DOCUMENT_ID};
    static final String DIRMIME = DocumentsContract.Document.MIME_TYPE_DIR;

    ContentResolver cr;
    File logFile;
    Uri tree;
    TextView tv;
    volatile boolean busy = false;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        tv = new TextView(this);
        tv.setText("SAF spike (#2126), synthetic data only");
        setContentView(tv);
        cr = getContentResolver();
        File d = getExternalFilesDir(null);
        logFile = new File(d, "results.log");
        String t = getSharedPreferences("spike", 0).getString("tree", null);
        tree = t == null ? null : Uri.parse(t);
        handle(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        handle(i);
    }

    void log(String s) {
        android.util.Log.i(TAG, s);
        try (FileWriter w = new FileWriter(logFile, true)) {
            w.write(System.currentTimeMillis() + " " + s + "\n");
        } catch (Exception e) {
        }
    }

    void handle(Intent i) {
        final String cmd = i.getStringExtra("cmd");
        if (cmd == null) return;
        log("CMD " + cmd + " " + describe(i));
        try {
            if (cmd.equals("pick")) {
                Intent p = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                p.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                String init = i.getStringExtra("initial");
                if ("root".equals(init)) p.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(AUTH, "primary:"));
                if ("download".equals(init)) p.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(AUTH, "primary:Download"));
                if (init != null && init.startsWith("primary:")) p.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(AUTH, init));
                startActivityForResult(p, REQ_PICK);
            } else if (cmd.equals("status")) {
                status();
                log("DONE status");
            } else if (cmd.equals("release")) {
                if (tree != null) {
                    getContentResolver().releasePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    log("released " + tree);
                }
                status();
                log("DONE release");
            } else if (cmd.equals("info")) {
                log("INFO release=" + Build.VERSION.RELEASE + " sdk=" + Build.VERSION.SDK_INT + " patch=" + Build.VERSION.SECURITY_PATCH
                        + " model=" + Build.MODEL + " build=" + Build.DISPLAY + " abi=" + Build.SUPPORTED_ABIS[0]);
                log("DONE info");
            } else if (cmd.equals("run")) {
                if (busy) {
                    log("BUSY ignored");
                    return;
                }
                final Intent ii = i;
                busy = true;
                new Thread(new Runnable() {
                    public void run() {
                        try {
                            runPhase(ii);
                        } catch (Throwable t) {
                            log("ERROR phase " + ii.getStringExtra("p") + " " + t);
                        } finally {
                            busy = false;
                            log("DONE run " + ii.getStringExtra("p") + " id=" + ii.getStringExtra("id"));
                        }
                    }
                }).start();
            }
        } catch (Throwable t) {
            log("ERROR cmd " + cmd + " " + t);
        }
    }

    String describe(Intent i) {
        StringBuilder sb = new StringBuilder();
        Bundle e = i.getExtras();
        if (e != null) for (String k : e.keySet()) sb.append(k).append('=').append(String.valueOf(e.get(k))).append(' ');
        return sb.toString();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != REQ_PICK) return;
        log("PICK result=" + res + " data=" + (data == null ? "null" : String.valueOf(data.getData())) + " flags=" + (data == null ? 0 : data.getFlags()));
        if (res != RESULT_OK || data == null || data.getData() == null) {
            log("DONE pick (no result)");
            return;
        }
        Uri u = data.getData();
        tree = u;
        getSharedPreferences("spike", 0).edit().putString("tree", u.toString()).commit();
        log("PICK treeDocId=" + DocumentsContract.getTreeDocumentId(u) + " isTree=" + DocumentsContract.isTreeUri(u));
        try {
            getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            log("PICK take ok");
        } catch (Throwable t) {
            log("PICK take FAILED " + t);
        }
        status();
        log("DONE pick");
    }

    void status() {
        List<UriPermission> ps = cr.getPersistedUriPermissions();
        log("STATUS persisted=" + ps.size() + " stored=" + tree);
        for (UriPermission p : ps)
            log("STATUS grant uri=" + p.getUri() + " r=" + p.isReadPermission() + " w=" + p.isWritePermission() + " at=" + p.getPersistedTime());
        if (tree != null) {
            try {
                String root = DocumentsContract.getTreeDocumentId(tree);
                int n = 0;
                try (Cursor c = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, root), PROJ_ID, null, null, null)) {
                    while (c != null && c.moveToNext()) n++;
                }
                log("STATUS rootChildrenCount=" + n + " rootDocId=" + root);
            } catch (Throwable t) {
                log("STATUS rootQuery FAILED " + t);
            }
        }
    }

    // ---- helpers over raw DocumentsContract ----
    Uri docUri(String id) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, id);
    }

    List<String[]> list(String parentId) {
        List<String[]> out = new ArrayList<>();
        Uri cu = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentId);
        try (Cursor c = cr.query(cu, PROJ, null, null, null)) {
            while (c != null && c.moveToNext())
                out.add(new String[]{c.getString(0), c.getString(1), c.getString(2), String.valueOf(c.getLong(3)), String.valueOf(c.getLong(4)), String.valueOf(c.getInt(5))});
        }
        return out;
    }

    String find(String parentId, String name) {
        for (String[] r : list(parentId)) if (r[1].equals(name)) return r[0];
        return null;
    }

    String ensureDir(String parentId, String name) throws Exception {
        String id = find(parentId, name);
        if (id != null) return id;
        Uri u = DocumentsContract.createDocument(cr, docUri(parentId), DIRMIME, name);
        return DocumentsContract.getDocumentId(u);
    }

    String stat(String label, long[] ns, int n) {
        if (n == 0) return label + " n=0";
        long[] a = Arrays.copyOf(ns, n);
        Arrays.sort(a);
        long sum = 0;
        for (long v : a) sum += v;
        return String.format(Locale.US, "%s n=%d total_ms=%.1f mean_ms=%.3f p50_ms=%.3f p95_ms=%.3f p99_ms=%.3f max_ms=%.3f",
                label, n, sum / 1e6, sum / 1e6 / n, a[n / 2] / 1e6, a[(int) Math.min(n - 1, n * 0.95)] / 1e6,
                a[(int) Math.min(n - 1, n * 0.99)] / 1e6, a[n - 1] / 1e6);
    }

    String root() {
        return DocumentsContract.getTreeDocumentId(tree);
    }

    void runPhase(Intent i) throws Exception {
        if (tree == null) {
            log("ERROR no tree stored");
            return;
        }
        String p = i.getStringExtra("p");
        int n = i.getIntExtra("n", 1000);
        int size = i.getIntExtra("size", 1024);
        String dir = i.getStringExtra("dir");
        if (dir == null) dir = "d1k";
        String top = ensureDir(root(), "safspike");
        long t0 = System.nanoTime();
        switch (p) {
            case "base": base(n, size); break;
            case "fill": fill(top, dir, n, size); break;
            case "list": listBench(top, dir); break;
            case "read": readBench(top, dir, n); break;
            case "stat": statBench(top, dir, n); break;
            case "resolve": resolveBench(top, dir, i.getStringExtra("name")); break;
            case "rename": renameBench(top, dir, n); break;
            case "sem": semantics(top); break;
            case "large": large(top, i.getIntExtra("mb", 64), i.getIntExtra("bufkb", 1024), i.getBooleanExtra("sync", true)); break;
            case "probe": probe(top); break;
            case "p2": p2(top, dir); break;
            case "p4": p4(top, dir); break;
            case "case": caseProbe(top, dir); break;
            case "deletefiles": deleteFiles(top, dir, n); break;
            case "deletedir": deleteDir(top, dir); break;
            case "cleanup": deleteDir(root(), "safspike"); break;
            default: log("ERROR unknown phase " + p);
        }
        log(String.format(Locale.US, "PHASE %s wall_ms=%.1f", p, (System.nanoTime() - t0) / 1e6));
    }

    // direct java.io baseline in the app's own external files dir (no provider)
    void base(int n, int size) throws Exception {
        File d = new File(getExternalFilesDir(null), "base");
        d.mkdirs();
        byte[] buf = new byte[size];
        long[] c = new long[n];
        for (int k = 0; k < n; k++) {
            File f = new File(d, String.format("f%06d.dat", k));
            long a = System.nanoTime();
            try (FileOutputStream o = new FileOutputStream(f)) {
                o.write(buf);
            }
            c[k] = System.nanoTime() - a;
        }
        log("BASE direct-java.io create+write(" + size + "B) " + stat("", c, n));
        long a = System.nanoTime();
        String[] names = d.list();
        log(String.format(Locale.US, "BASE direct-java.io list count=%d ms=%.2f", names.length, (System.nanoTime() - a) / 1e6));
        for (File f : d.listFiles()) f.delete();
        d.delete();
    }

    void fill(String top, String dir, int n, int size) throws Exception {
        String did = ensureDir(top, dir);
        byte[] buf = new byte[size];
        for (int k = 0; k < size; k++) buf[k] = (byte) (k * 31 + 7);
        long[] cr_ = new long[n], wr = new long[n];
        int mismatch = 0;
        Uri parent = docUri(did);
        for (int k = 0; k < n; k++) {
            String name = String.format("f%06d.dat", k);
            long a = System.nanoTime();
            Uri u = DocumentsContract.createDocument(cr, parent, "application/octet-stream", name);
            long b = System.nanoTime();
            cr_[k] = b - a;
            if (u == null) {
                log("FILL createDocument returned null at " + k);
                break;
            }
            if (size > 0) {
                try (OutputStream o = cr.openOutputStream(u, "w")) {
                    o.write(buf);
                }
            }
            wr[k] = System.nanoTime() - b;
            if ((k + 1) % 1000 == 0) {
                long sum = 0;
                for (int q = k - 999; q <= k; q++) sum += cr_[q] + wr[q];
                log(String.format(Locale.US, "FILL %s chunk %d-%d mean_create+write_ms=%.3f", dir, k - 999, k, sum / 1e6 / 1000));
            }
            if (k < 3 || k == n - 1) {
                String id = DocumentsContract.getDocumentId(u);
                if (!id.endsWith("/" + name)) mismatch++;
            }
        }
        log("FILL " + dir + " " + stat("createDocument", cr_, n) + " idNameMismatch=" + mismatch);
        if (size > 0) log("FILL " + dir + " " + stat("write(" + size + "B)", wr, n));
    }

    void listBench(String top, String dir) throws Exception {
        String did = find(top, dir);
        if (did == null) {
            log("ERROR no dir " + dir);
            return;
        }
        Uri cu = DocumentsContract.buildChildDocumentsUriUsingTree(tree, did);
        for (int rep = 0; rep < 5; rep++) {
            long a = System.nanoTime();
            int cnt = 0;
            long q;
            try (Cursor c = cr.query(cu, PROJ, null, null, null)) {
                q = System.nanoTime() - a;
                while (c.moveToNext()) {
                    c.getString(0);
                    c.getString(1);
                    c.getLong(3);
                    cnt++;
                }
            }
            long full = System.nanoTime() - a;
            log(String.format(Locale.US, "LIST %s rep=%d entries=%d query_ms=%.2f full_iter_ms=%.2f per_entry_us=%.2f", dir, rep, cnt, q / 1e6, full / 1e6, full / 1e3 / Math.max(1, cnt)));
        }
        long a = System.nanoTime();
        int cnt = 0;
        try (Cursor c = cr.query(cu, PROJ_ID, null, null, null)) {
            while (c.moveToNext()) cnt++;
        }
        log(String.format(Locale.US, "LIST %s idOnlyProjection entries=%d ms=%.2f", dir, cnt, (System.nanoTime() - a) / 1e6));
    }

    void readBench(String top, String dir, int n) throws Exception {
        String did = find(top, dir);
        List<String[]> rows = list(did);
        n = Math.min(n, rows.size());
        long[] a1 = new long[n], a2 = new long[n];
        long bytes = 0;
        byte[] buf = new byte[65536];
        for (int k = 0; k < n; k++) {
            Uri u = docUri(rows.get(k)[0]);
            long a = System.nanoTime();
            try (InputStream in = cr.openInputStream(u)) {
                int r;
                while ((r = in.read(buf)) > 0) bytes += r;
            }
            a1[k] = System.nanoTime() - a;
        }
        for (int k = 0; k < n; k++) {
            Uri u = docUri(rows.get(k)[0]);
            long a = System.nanoTime();
            try (ParcelFileDescriptor pfd = cr.openFileDescriptor(u, "r"); FileInputStream in = new FileInputStream(pfd.getFileDescriptor())) {
                int r;
                while ((r = in.read(buf)) > 0) bytes += r;
            }
            a2[k] = System.nanoTime() - a;
        }
        log("READ " + dir + " " + stat("openInputStream+read", a1, n) + " bytesTotal=" + bytes);
        log("READ " + dir + " " + stat("openFileDescriptor(r)+read", a2, n));
    }

    void statBench(String top, String dir, int n) throws Exception {
        String did = find(top, dir);
        List<String[]> rows = list(did);
        n = Math.min(n, rows.size());
        long[] a1 = new long[n];
        for (int k = 0; k < n; k++) {
            Uri u = docUri(rows.get(k)[0]);
            long a = System.nanoTime();
            try (Cursor c = cr.query(u, PROJ, null, null, null)) {
                if (c.moveToFirst()) {
                    c.getString(1);
                    c.getLong(3);
                }
            }
            a1[k] = System.nanoTime() - a;
        }
        log("STAT " + dir + " " + stat("single-doc query by id", a1, n));
    }

    void resolveBench(String top, String dir, String name) throws Exception {
        if (name == null) name = "f000500.dat";
        // (a) per-segment resolve by listing each level (display-name match)
        long a = System.nanoTime();
        String t = find(root(), "safspike");
        String d = find(t, dir);
        String f = find(d, name);
        long seg = System.nanoTime() - a;
        log(String.format(Locale.US, "RESOLVE per-segment-list safspike/%s/%s found=%s ms=%.2f", dir, name, f != null, seg / 1e6));
        // (b) direct doc id (externalstorage ids are paths)
        String direct = root() + (root().endsWith(":") ? "" : "/") + "safspike/" + dir + "/" + name;
        long[] ns = new long[20];
        boolean found = false;
        for (int k = 0; k < 20; k++) {
            long b = System.nanoTime();
            try (Cursor c = cr.query(docUri(direct), PROJ, null, null, null)) {
                found = c != null && c.moveToFirst();
            }
            ns[k] = System.nanoTime() - b;
        }
        log("RESOLVE direct-id " + stat("query", ns, 20) + " found=" + found + " id=" + direct);
        // (c) DocumentFile-style: androidx not available; emulate findFile = list + name compare
        // (d) case probe: same path with different case
        String up = direct.toUpperCase(Locale.ROOT);
        try (Cursor c = cr.query(docUri(up), PROJ, null, null, null)) {
            boolean fnd = c != null && c.moveToFirst();
            log("RESOLVE case-variant id found=" + fnd + (fnd ? " displayName=" + c.getString(1) : ""));
        } catch (Throwable e) {
            log("RESOLVE case-variant id EXC " + e);
        }
    }

    void renameBench(String top, String dir, int n) throws Exception {
        String did = find(top, dir);
        List<String[]> rows = list(did);
        n = Math.min(n, rows.size());
        long[] ns = new long[n];
        int ok = 0;
        for (int k = 0; k < n; k++) {
            String old = rows.get(k)[1];
            if (!old.startsWith("f")) continue;
            long a = System.nanoTime();
            Uri r = DocumentsContract.renameDocument(cr, docUri(rows.get(k)[0]), "r" + old.substring(1));
            ns[ok++] = System.nanoTime() - a;
            if (r == null) log("RENAME returned null for " + old);
        }
        log("RENAME " + dir + " " + stat("renameDocument", ns, ok));
    }

    void deleteFiles(String top, String dir, int n) throws Exception {
        String did = find(top, dir);
        List<String[]> rows = list(did);
        n = Math.min(n, rows.size());
        long[] ns = new long[n];
        int ok = 0;
        for (int k = 0; k < n; k++) {
            long a = System.nanoTime();
            boolean r = DocumentsContract.deleteDocument(cr, docUri(rows.get(k)[0]));
            ns[ok++] = System.nanoTime() - a;
            if (!r) log("DELETE false for " + rows.get(k)[1]);
        }
        log("DELETE " + dir + " " + stat("deleteDocument file", ns, ok));
    }

    void deleteDir(String parent, String dir) throws Exception {
        String did = find(parent, dir);
        if (did == null) {
            log("DELETEDIR none " + dir);
            return;
        }
        long a = System.nanoTime();
        int cnt = list(did).size();
        long l = System.nanoTime() - a;
        a = System.nanoTime();
        boolean r = DocumentsContract.deleteDocument(cr, docUri(did));
        log(String.format(Locale.US, "DELETEDIR %s children=%d result=%s ms=%.1f (list ms=%.1f)", dir, cnt, r, (System.nanoTime() - a) / 1e6, l / 1e6));
    }

    void semantics(String top) throws Exception {
        String did = ensureDir(top, "sem");
        Uri parent = docUri(did);
        // 1 duplicate name -> auto-rename?
        Uri a = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "dup.dat");
        Uri b = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "dup.dat");
        log("SEM dup create: first=" + DocumentsContract.getDocumentId(a) + " second=" + (b == null ? "null" : DocumentsContract.getDocumentId(b)));
        // 2 case-insensitive collision
        Uri c1 = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "Case.dat");
        Uri c2 = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "case.dat");
        log("SEM case create: Case.dat=" + DocumentsContract.getDocumentId(c1) + " case.dat=" + (c2 == null ? "null" : DocumentsContract.getDocumentId(c2)));
        // 3 mime-extension appending
        Uri m = DocumentsContract.createDocument(cr, parent, "text/plain", "noext");
        log("SEM text/plain name noext -> " + (m == null ? "null" : DocumentsContract.getDocumentId(m)));
        // 4 overwrite modes
        Uri f = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "ow.dat");
        write(f, "w", new byte[100]);
        log("SEM ow after write100: size=" + size(f));
        write(f, "w", new byte[10]);
        log("SEM ow after 'w' write10 over 100: size=" + size(f) + " (truncates? " + (size(f) == 10) + ")");
        write(f, "wt", new byte[100]);
        write(f, "wt", new byte[10]);
        log("SEM ow after 'wt' write10 over 100: size=" + size(f));
        write(f, "wa", new byte[5]);
        log("SEM ow after 'wa' append5: size=" + size(f));
        write(f, "rw", new byte[3]);
        log("SEM ow after 'rw' write3 at 0: size=" + size(f));
        // 5 rename onto existing
        Uri r1 = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "rn1.dat");
        Uri r2 = DocumentsContract.createDocument(cr, parent, "application/octet-stream", "rn2.dat");
        try {
            Uri rr = DocumentsContract.renameDocument(cr, r1, "rn2.dat");
            log("SEM rename onto existing -> " + (rr == null ? "null" : DocumentsContract.getDocumentId(rr)));
        } catch (Throwable t) {
            log("SEM rename onto existing EXC " + t);
        }
        // 6 odd names
        String[] names = {"a b.dat", "a/b.dat", "..", "x.dat.", "x .dat", "한글.dat", "emoji😀.dat", rep("n", 250) + ".dat", rep("n", 300) + ".dat", "a:b.dat", "q?.dat"};
        for (String nm : names) {
            try {
                Uri u = DocumentsContract.createDocument(cr, parent, "application/octet-stream", nm);
                log("SEM name len=" + nm.length() + " [" + (nm.length() > 20 ? nm.substring(0, 10) + "..." : nm) + "] -> " + (u == null ? "null" : DocumentsContract.getDocumentId(u).substring(DocumentsContract.getDocumentId(u).indexOf("sem/") + 4)));
            } catch (Throwable t) {
                log("SEM name len=" + nm.length() + " [" + (nm.length() > 20 ? nm.substring(0, 10) + "..." : nm) + "] EXC " + t.getClass().getSimpleName() + " " + t.getMessage());
            }
        }
        // 7 flags
        for (String[] r : list(did)) {
            if (r[1].equals("ow.dat")) log("SEM flags file=" + Integer.toHexString(Integer.parseInt(r[5])));
        }
        Uri d = DocumentsContract.createDocument(cr, parent, DIRMIME, "subdir");
        try (Cursor c = cr.query(d, PROJ, null, null, null)) {
            if (c.moveToFirst()) log("SEM flags dir=" + Integer.toHexString(c.getInt(5)));
        }
        // 8 move
        try {
            Uri mv = DocumentsContract.moveDocument(cr, f, parent, d);
            log("SEM moveDocument -> " + (mv == null ? "null" : DocumentsContract.getDocumentId(mv)));
        } catch (Throwable t) {
            log("SEM moveDocument EXC " + t);
        }
        // 9 create dir with existing file name
        try {
            Uri dd = DocumentsContract.createDocument(cr, parent, DIRMIME, "dup.dat");
            log("SEM dir named like file -> " + (dd == null ? "null" : DocumentsContract.getDocumentId(dd)));
        } catch (Throwable t) {
            log("SEM dir named like file EXC " + t);
        }
        // 10 delete non-empty dir
        log("SEM list sem names: " + names(list(did)));
    }

    String names(List<String[]> rows) {
        StringBuilder sb = new StringBuilder();
        for (String[] r : rows) sb.append(r[1].length() > 24 ? r[1].substring(0, 12) + "...(" + r[1].length() + ")" : r[1]).append('|');
        return sb.toString();
    }

    String rep(String s, int n) {
        StringBuilder sb = new StringBuilder();
        for (int k = 0; k < n; k++) sb.append(s);
        return sb.toString();
    }

    void write(Uri u, String mode, byte[] d) throws Exception {
        try (OutputStream o = cr.openOutputStream(u, mode)) {
            o.write(d);
        }
    }

    long size(Uri u) {
        try (Cursor c = cr.query(u, PROJ, null, null, null)) {
            return c.moveToFirst() ? c.getLong(3) : -1;
        }
    }

    void large(String top, int mb, int bufkb, boolean sync) throws Exception {
        String did = ensureDir(top, "large");
        Uri f = DocumentsContract.createDocument(cr, docUri(did), "application/octet-stream", "big" + mb + "m.dat");
        byte[] buf = new byte[bufkb * 1024];
        for (int k = 0; k < buf.length; k++) buf[k] = (byte) (k * 13 + 5);
        long total = (long) mb * 1024 * 1024;
        CRC32 wc = new CRC32();
        long a = System.nanoTime();
        long syncNs = 0;
        try (ParcelFileDescriptor pfd = cr.openFileDescriptor(f, "w"); FileOutputStream o = new FileOutputStream(pfd.getFileDescriptor())) {
            long w = 0;
            while (w < total) {
                int n = (int) Math.min(buf.length, total - w);
                o.write(buf, 0, n);
                wc.update(buf, 0, n);
                w += n;
            }
            long s0 = System.nanoTime();
            if (sync) o.getFD().sync();
            syncNs = System.nanoTime() - s0;
        }
        long wns = System.nanoTime() - a;
        log(String.format(Locale.US, "LARGE write mb=%d buf=%dKiB sync=%s total_ms=%.0f sync_ms=%.0f MBps=%.1f reportedSize=%d", mb, bufkb, sync, wns / 1e6, syncNs / 1e6, mb / (wns / 1e9), size(f)));
        CRC32 rc = new CRC32();
        a = System.nanoTime();
        try (ParcelFileDescriptor pfd = cr.openFileDescriptor(f, "r"); FileInputStream in = new FileInputStream(pfd.getFileDescriptor())) {
            int r;
            while ((r = in.read(buf)) > 0) rc.update(buf, 0, r);
        }
        long rns = System.nanoTime() - a;
        log(String.format(Locale.US, "LARGE read mb=%d buf=%dKiB total_ms=%.0f MBps=%.1f crcMatch=%s", mb, bufkb, rns / 1e6, mb / (rns / 1e9), wc.getValue() == rc.getValue()));
    }

    // detached rw fd: ftruncate shorter then longer, re-stat through the provider and through fstat
    void p2(String top, String dir) throws Exception {
        String did = ensureDir(top, dir);
        Uri f = DocumentsContract.createDocument(cr, docUri(did), "application/octet-stream", "p2.dat");
        try {
            write(f, "w", new byte[100]);
            log("P2 start provider=" + size(f));
            long[] steps = {40, 160};
            String[] labels = {"shorter", "longer"};
            for (int k = 0; k < steps.length; k++) {
                try {
                    ParcelFileDescriptor pfd = cr.openFileDescriptor(f, "rw");
                    int raw = pfd.detachFd();
                    ParcelFileDescriptor owner = ParcelFileDescriptor.adoptFd(raw);
                    try {
                        java.io.FileDescriptor fd = owner.getFileDescriptor();
                        android.system.Os.ftruncate(fd, steps[k]);
                        android.system.Os.fsync(fd);
                        long fst = android.system.Os.fstat(fd).st_size;
                        owner.close();
                        log("P2 " + labels[k] + ": fstat=" + fst + " provider=" + size(f));
                    } catch (android.system.ErrnoException e) {
                        log("P2 " + labels[k] + " ErrnoException errno=" + e.errno + " " + e);
                        try {
                            owner.close();
                        } catch (Throwable ignored) {
                        }
                    }
                } catch (Throwable e) {
                    log("P2 " + labels[k] + " EXC " + e.getClass().getName() + ": " + e.getMessage());
                }
            }
        } finally {
            try {
                DocumentsContract.deleteDocument(cr, f);
            } catch (Throwable e) {
                log("P2 cleanup EXC " + e);
            }
        }
        log("P2 DONE");
    }

    // wt open through a detached fd: truncates to zero, then a 37-byte write must leave exactly 37 bytes
    void p4(String top, String dir) throws Exception {
        String did = ensureDir(top, dir);
        Uri f = DocumentsContract.createDocument(cr, docUri(did), "application/octet-stream", "p4.dat");
        byte[] payload = new byte[37];
        for (int k = 0; k < payload.length; k++) payload[k] = (byte) (k * 7 + 3);
        try {
            write(f, "w", new byte[100]);
            log("P4 start provider=" + size(f));
            try {
                ParcelFileDescriptor pfd = cr.openFileDescriptor(f, "wt");
                int raw = pfd.detachFd();
                ParcelFileDescriptor owner = ParcelFileDescriptor.adoptFd(raw);
                try {
                    java.io.FileDescriptor fd = owner.getFileDescriptor();
                    int w = android.system.Os.write(fd, payload, 0, 37);
                    android.system.Os.fsync(fd);
                    log("P4 wrote=" + w);
                } finally {
                    owner.close();
                }
                log("P4 size=" + size(f) + " expected=37");
                byte[] back = new byte[64];
                int got = 0;
                try (InputStream in = cr.openInputStream(f)) {
                    int r;
                    while ((r = in.read(back, got, back.length - got)) > 0) got += r;
                }
                log("P4 readback bytes=" + got + " contentMatch=" + (got == 37 && Arrays.equals(Arrays.copyOf(back, got), payload)));
            } catch (android.system.ErrnoException e) {
                log("P4 ErrnoException errno=" + e.errno + " " + e);
            } catch (Throwable e) {
                log("P4 EXC " + e.getClass().getName() + ": " + e.getMessage());
            }
            // zero-byte wt open with no write
            try {
                write(f, "w", new byte[100]);
                ParcelFileDescriptor pfd = cr.openFileDescriptor(f, "wt");
                pfd.close();
                log("P4 zero-byte wt size=" + size(f) + " expected=0");
            } catch (Throwable e) {
                log("P4 zero-byte wt EXC " + e.getClass().getName() + ": " + e.getMessage());
            }
        } finally {
            try {
                DocumentsContract.deleteDocument(cr, f);
            } catch (Throwable e) {
                log("P4 cleanup EXC " + e);
            }
        }
        log("P4 DONE");
    }

    void caseProbe(String top, String dir) throws Exception {
        String r = root();
        String[] ids = {r + "/safspike/" + dir + "/f000500.dat", r + "/safspike/" + dir + "/F000500.DAT", r + "/SAFSPIKE/" + dir + "/f000500.dat", r + "/safspike/" + dir + "/f000500.dat/", r + "/safspike/" + dir + "//f000500.dat", r + "/safspike/./" + dir + "/f000500.dat"};
        for (String id : ids) {
            try (Cursor c = cr.query(docUri(id), PROJ, null, null, null)) {
                boolean f = c != null && c.moveToFirst();
                log("CASE id=[" + id.substring(r.length()) + "] -> " + (f ? "ROW name=" + c.getString(1) : "empty"));
            } catch (Throwable e) {
                log("CASE id=[" + id.substring(r.length()) + "] EXC " + e.getClass().getSimpleName());
            }
        }
        // names that differ only by case: list view of the listing for an exact-name rule
        try {
            String d = find(find(r, "safspike"), dir);
            Uri u = DocumentsContract.createDocument(cr, docUri(d), "application/octet-stream", "F000500.DAT");
            log("CASE create F000500.DAT next to f000500.dat -> " + (u == null ? "null" : DocumentsContract.getDocumentId(u)));
        } catch (Throwable e) {
            log("CASE create EXC " + e);
        }
    }

    void probe(String top) throws Exception {
        String r = root();
        log("PROBE treeRootDocId=" + r);
        // creator probe: a file inside the tree we can name
        String inside = r + (r.endsWith(":") ? "" : "/") + "safspike";
        String[] targets = {
                "primary:",                         // volume root
                "primary:Download",
                "primary:Android",
                "primary:DCIM",
                r + "/..",                          // parent via dotdot
                inside + "/../../Download",         // escape via dotdot
                inside + "/..",                     // stays inside tree if root is its parent
                "secondary:",                       // another volume
        };
        for (String t : targets) {
            String label = t.length() > 40 ? t.substring(0, 40) : t;
            // single document query
            try (Cursor c = cr.query(docUri(t), PROJ, null, null, null)) {
                log("PROBE doc-query [" + label + "] -> " + (c == null ? "null cursor" : (c.moveToFirst() ? "ROW name=" + c.getString(1) + " mime=" + c.getString(2) : "empty")));
            } catch (Throwable e) {
                log("PROBE doc-query [" + label + "] EXC " + e.getClass().getSimpleName());
            }
            // children query
            try (Cursor c = cr.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, t), PROJ_ID, null, null, null)) {
                int n = 0;
                while (c != null && c.moveToNext()) n++;
                log("PROBE children [" + label + "] -> count=" + n);
            } catch (Throwable e) {
                log("PROBE children [" + label + "] EXC " + e.getClass().getSimpleName());
            }
        }
        // raw document URI (no /tree/ segment) for an inside doc: does the tree grant cover it?
        try {
            String dir = find(top, "sem");
            if (dir == null) dir = top;
            Uri raw = DocumentsContract.buildDocumentUri(AUTH, dir);
            try (Cursor c = cr.query(raw, PROJ, null, null, null)) {
                log("PROBE raw-document-uri (no tree) inside tree -> " + (c != null && c.moveToFirst() ? "ROW" : "empty"));
            }
        } catch (Throwable e) {
            log("PROBE raw-document-uri EXC " + e.getClass().getSimpleName());
        }
        // createDocument outside the tree
        try {
            Uri u = DocumentsContract.createDocument(cr, docUri("primary:Download"), "application/octet-stream", "safspike-out-of-tree.dat");
            log("PROBE createDocument outside tree -> " + (u == null ? "null" : "CREATED " + u));
            if (u != null) DocumentsContract.deleteDocument(cr, u);
        } catch (Throwable e) {
            log("PROBE createDocument outside tree EXC " + e.getClass().getSimpleName());
        }
        // grant forms: does the persisted permission cover a child doc URI given as a bare tree-less child?
        try {
            String ip = tree.toString();
            log("PROBE tree uri=" + ip);
        } catch (Throwable e) {
        }
        // file path access to the same location through java.io (should be denied without storage permission)
        try {
            String[] l = new File("/sdcard/safspike").list();
            log("PROBE java.io /sdcard/safspike list -> " + (l == null ? "null (no access)" : "count=" + l.length));
        } catch (Throwable e) {
            log("PROBE java.io EXC " + e);
        }
    }
}
