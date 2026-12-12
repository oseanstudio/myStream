package io.unom.punktfunk

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import io.unom.punktfunk.kit.R
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal object AndroidReleaseUpdate {
    private const val forge = "https://git.unom.io"
    private const val repo = "unom/punktfunk"
    private const val maxReleaseChars = 256 * 1024
    private val stable = Regex("""v?(\d+)\.(\d+)\.(\d+)""")

    /** Check the stable sideload channel. Android's package installer verifies the APK signer. */
    suspend fun check(context: Context): String? = withContext(Dispatchers.IO) {
        try {
            if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) return@withContext null
            val manager = context.packageManager
            val name = context.packageName
            val installer = if (Build.VERSION.SDK_INT >= 30) {
                manager.getInstallSourceInfo(name).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                manager.getInstallerPackageName(name)
            }
            if (installer == "com.android.vending") return@withContext null
            val installed = manager.getPackageInfo(name, 0).versionName ?: return@withContext null
            val current = version(installed) ?: return@withContext null
            val connection = URL("$forge/api/v1/repos/$repo/releases/latest").openConnection() as HttpsURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 6_000
                connection.readTimeout = 6_000
                if (connection.responseCode != 200) return@withContext null
                val result = connection.inputStream.bufferedReader().use { reader ->
                    val buffer = CharArray(4_096)
                    val json = StringBuilder()
                    while (true) {
                        val count = reader.read(buffer)
                        if (count < 0) break
                        if (json.length + count > maxReleaseChars) return@withContext null
                        json.append(buffer, 0, count)
                    }
                    JSONObject(json.toString())
                }
                val tag = result.optString("tag_name")
                val release = version(tag) ?: return@withContext null
                if (result.optBoolean("draft", true) || result.optBoolean("prerelease", true)
                    || release <= current || !tag.startsWith("v")) return@withContext null
                val assets = result.optJSONArray("assets") ?: return@withContext null
                val apk = "punktfunk-${tag.drop(1)}.apk"
                val target = "$forge/$repo/releases/download/$tag/$apk"
                val hasApk = (0 until assets.length()).any {
                    val asset = assets.optJSONObject(it)
                    asset != null && asset.optString("name") == apk && asset.optString("browser_download_url") == target
                }
                if (hasApk) "$forge/$repo/releases/tag/$tag" else null
            } finally {
                connection.disconnect()
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }
    }

    private data class Version(val major: Int, val minor: Int, val patch: Int) : Comparable<Version> {
        override fun compareTo(other: Version): Int = compareValuesBy(this, other, { it.major }, { it.minor }, { it.patch })
    }

    private fun version(value: String): Version? {
        val (major, minor, patch) = stable.matchEntire(value)?.destructured ?: return null
        return Version(major.toIntOrNull() ?: return null, minor.toIntOrNull() ?: return null, patch.toIntOrNull() ?: return null)
    }
}

@Composable
internal fun AndroidUpdateButton(release: String) {
    val links = LocalUriHandler.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
        Button(onClick = { runCatching { links.openUri(release) } }, modifier = Modifier.align(Alignment.CenterVertically)) {
            Text(stringResource(R.string.client_update_available))
        }
    }
}
