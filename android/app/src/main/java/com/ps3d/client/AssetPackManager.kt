package com.ps3d.client

import android.content.Context
import android.net.Uri
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.zip.ZipInputStream
import kotlin.concurrent.thread

/**
 * Installs, verifies and resumes asset packs into filesDir/pack.
 *
 * A pack = `asset-manifest.json` (see src/assets/asset-manager.ts) + the files
 * it lists, each with size and SHA-256. Two install routes:
 *   1. download(indexUrl) — resumable HTTP Range download from a pack host the
 *      user configures (no host is hard-coded: the project does not distribute
 *      third-party Pokémon models).
 *   2. importZip(uri)     — the user picks a .zip they obtained themselves.
 * Files are only moved into place after their hash matches; nothing is ever
 * fetched during a battle.
 */
class AssetPackManager(
    private val ctx: Context,
    private val packDir: File,
    private val js: (String) -> Unit,
) {
    @Volatile private var busy = false
    private val prefs = ctx.getSharedPreferences("asset-pack", Context.MODE_PRIVATE)

    fun configuredIndexUrl(): String? = prefs.getString("indexUrl", null)

    fun statusJson(): String {
        val m = File(packDir, "asset-manifest.json")
        val o = JSONObject().put("installed", m.exists()).put("busy", busy)
        if (m.exists()) runCatching {
            val j = JSONObject(m.readText())
            o.put("packId", j.optString("packId")).put("models", j.getJSONObject("models").length())
        }
        return o.toString()
    }

    private fun progress(phase: String, done: Long, total: Long, file: String = "", error: String? = null) {
        val o = JSONObject().put("phase", phase).put("done", done).put("total", total).put("file", file)
        if (error != null) o.put("error", error)
        js("window.__ps3dPackProgress && window.__ps3dPackProgress($o)")
    }

    /** All (path, sha256, bytes) entries of a manifest: models + optional extra files. */
    private fun entries(manifest: JSONObject): List<Triple<String, String, Long>> {
        val out = mutableListOf<Triple<String, String, Long>>()
        val models = manifest.getJSONObject("models")
        for (k in models.keys()) models.getJSONObject(k).let { out += Triple(it.getString("path"), it.getString("sha256"), it.getLong("bytes")) }
        manifest.optJSONObject("files")?.let { f -> for (p in f.keys()) f.getJSONObject(p).let { out += Triple(p, it.getString("sha256"), it.getLong("bytes")) } }
        return out.distinctBy { it.first }
    }

    private fun safeTarget(rel: String): File {
        require(!rel.contains("..") && !rel.startsWith("/") && !rel.contains(":")) { "unsafe path $rel" }
        return File(packDir, rel)
    }

    fun download(indexUrl: String) {
        if (busy) return
        busy = true
        prefs.edit().putString("indexUrl", indexUrl).apply()
        thread(name = "pack-download") {
            try {
                val base = indexUrl.substringBeforeLast('/') + "/"
                val manifestText = URL(indexUrl).readText()
                val manifest = JSONObject(manifestText)
                val list = entries(manifest)
                val total = list.sumOf { it.third }
                var done = 0L
                for ((rel, sha, bytes) in list) {
                    val target = safeTarget(rel)
                    if (target.exists() && target.length() == bytes && sha256(target) == sha) { done += bytes; continue }
                    val part = File(target.path + ".part").apply { parentFile?.mkdirs() }
                    fetchResumable(URL(base + rel), part) { n -> progress("download", done + n, total, rel) }
                    if (part.length() != bytes || sha256(part) != sha) {
                        part.delete()
                        throw IllegalStateException("integrity check failed for $rel")
                    }
                    target.delete(); part.renameTo(target)
                    done += bytes
                    progress("download", done, total, rel)
                }
                // Manifest last: the pack only "exists" once every file is verified.
                File(packDir, "asset-manifest.json").writeText(manifestText)
                progress("done", total, total)
            } catch (e: Exception) {
                progress("error", 0, 0, error = e.message ?: e.toString())
            } finally { busy = false }
        }
    }

    /** HTTP download that continues from the bytes already in [part] (Range request). */
    private fun fetchResumable(url: URL, part: File, onBytes: (Long) -> Unit) {
        var have = if (part.exists()) part.length() else 0L
        val c = url.openConnection() as HttpURLConnection
        c.connectTimeout = 20000; c.readTimeout = 30000
        if (have > 0) c.setRequestProperty("Range", "bytes=$have-")
        val code = c.responseCode
        if (code == 200 && have > 0) { have = 0; part.delete() } // server ignored Range → restart
        if (code !in listOf(200, 206)) throw IllegalStateException("HTTP $code for $url")
        RandomAccessFile(part, "rw").use { raf ->
            raf.seek(have)
            c.inputStream.use { input ->
                val buf = ByteArray(64 * 1024)
                var n: Int
                var sinceReport = 0L
                while (input.read(buf).also { n = it } >= 0) {
                    raf.write(buf, 0, n); have += n; sinceReport += n
                    if (sinceReport > 512 * 1024) { onBytes(have); sinceReport = 0 }
                }
            }
        }
    }

    fun importZip(uri: Uri) {
        if (busy) return
        busy = true
        thread(name = "pack-import") {
            try {
                val staging = File(packDir.parentFile, "pack-staging").apply { deleteRecursively(); mkdirs() }
                ctx.contentResolver.openInputStream(uri)!!.use { raw ->
                    ZipInputStream(raw.buffered()).use { zip ->
                        var e = zip.nextEntry
                        while (e != null) {
                            if (!e.isDirectory) {
                                require(!e.name.contains("..")) { "unsafe zip entry ${e.name}" }
                                val f = File(staging, e.name).apply { parentFile?.mkdirs() }
                                FileOutputStream(f).use { zip.copyTo(it) }
                                progress("import", 0, 0, e.name)
                            }
                            e = zip.nextEntry
                        }
                    }
                }
                val manifest = JSONObject(File(staging, "asset-manifest.json").readText())
                val list = entries(manifest)
                list.forEachIndexed { i, (rel, sha, bytes) ->
                    val f = File(staging, rel)
                    if (!f.exists() || f.length() != bytes || sha256(f) != sha) throw IllegalStateException("integrity check failed for $rel")
                    progress("verify", i + 1L, list.size.toLong(), rel)
                }
                packDir.deleteRecursively()
                staging.renameTo(packDir)
                progress("done", 1, 1)
            } catch (e: Exception) {
                progress("error", 0, 0, error = e.message ?: e.toString())
            } finally { busy = false }
        }
    }

    /** Re-hashes every installed file; reports missing / corrupt ones. */
    fun verifyInstalled() {
        val mf = File(packDir, "asset-manifest.json")
        if (!mf.exists()) { progress("verify", 0, 0, error = "no pack installed"); return }
        val bad = mutableListOf<String>()
        val list = entries(JSONObject(mf.readText()))
        list.forEachIndexed { i, (rel, sha, bytes) ->
            val f = safeTarget(rel)
            if (!f.exists() || f.length() != bytes || sha256(f) != sha) bad += rel
            progress("verify", i + 1L, list.size.toLong(), rel)
        }
        progress("verified", list.size.toLong(), list.size.toLong(), error = if (bad.isEmpty()) null else "missing/corrupt: ${bad.take(20)}")
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s -> val b = ByteArray(1 shl 16); var n: Int; while (s.read(b).also { n = it } > 0) md.update(b, 0, n) }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}
