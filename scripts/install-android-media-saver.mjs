import { mkdir, readFile, writeFile } from 'node:fs/promises';

const capacitorConfig = JSON.parse(await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
const packageName = capacitorConfig.appId;
if (!/^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)+$/.test(packageName)) throw new Error('Invalid Android package name in capacitor.config.json: ' + packageName);
const javaPackagePath = packageName.replaceAll('.', '/');
const javaDir = new URL(`../android/app/src/main/java/${javaPackagePath}/`, import.meta.url);
await mkdir(javaDir, { recursive: true });
const source = `package ${packageName};

import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "MediaSaver")
public class MediaSaverPlugin extends Plugin {
    private final ConcurrentHashMap<String, File> sessions = new ConcurrentHashMap<>();

    private boolean isTrustedCosUrl(URL url) {
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase();
        return "https".equalsIgnoreCase(url.getProtocol()) &&
            (host.endsWith(".myqcloud.com") || host.endsWith(".tencentcos.cn") || host.equals("atlascloud.ai") || host.endsWith(".atlascloud.ai")) &&
            url.getUserInfo() == null;
    }

    @PluginMethod
    public void downloadVideoToCache(PluginCall call) {
        new Thread(() -> {
        String source = call.getString("url", "");
        File target = null;
        HttpURLConnection connection = null;
        try {
            URL current = new URL(source);
            InputStream input = null;
            for (int redirect = 0; redirect <= 3; redirect++) {
                if (!isTrustedCosUrl(current)) throw new Exception("视频地址不是受信任的云视频存储地址");
                connection = (HttpURLConnection) current.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(30000);
                connection.setReadTimeout(60000);
                connection.setRequestMethod("GET");
                connection.setRequestProperty("Accept", "video/mp4,application/octet-stream");
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String location = connection.getHeaderField("Location");
                    connection.disconnect();
                    connection = null;
                    if (location == null || redirect == 3) throw new Exception("腾讯云视频下载重定向异常");
                    current = new URL(current, location);
                    continue;
                }
                if (status != HttpURLConnection.HTTP_OK) throw new Exception("腾讯云视频下载失败（HTTP " + status + "）");
                long declared = connection.getContentLengthLong();
                if (declared > 80L * 1024L * 1024L) throw new Exception("腾讯云视频超过80MB限制");
                input = connection.getInputStream();
                target = new File(getContext().getCacheDir(), "sn-hunyuan-" + UUID.randomUUID().toString() + ".mp4");
                byte[] buffer = new byte[256 * 1024];
                long total = 0;
                try (FileOutputStream output = new FileOutputStream(target)) {
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        total += count;
                        if (total > 80L * 1024L * 1024L) throw new Exception("腾讯云视频超过80MB限制");
                        output.write(buffer, 0, count);
                    }
                    output.flush();
                } finally {
                    try { input.close(); } catch (Exception ignored) {}
                    connection.disconnect();
                    connection = null;
                }
                if (total < 1024) throw new Exception("腾讯云返回的视频文件过小");
                try (java.io.RandomAccessFile video = new java.io.RandomAccessFile(target, "r")) {
                    byte[] signature = new byte[8];
                    video.readFully(signature);
                    if (signature[4] != 'f' || signature[5] != 't' || signature[6] != 'y' || signature[7] != 'p') {
                        throw new Exception("腾讯云返回的文件不是有效 MP4");
                    }
                }
                JSObject result = new JSObject();
                result.put("path", target.getAbsolutePath());
                result.put("bytes", total);
                result.put("contentType", "video/mp4");
                call.resolve(result);
                return;
            }
            throw new Exception("腾讯云视频下载重定向次数过多");
        } catch (Exception error) {
            if (target != null) target.delete();
            call.reject("下载腾讯云动态镜头失败：" + error.getMessage());
        } finally {
            if (connection != null) connection.disconnect();
        }
        }, "SN-COS-video-download").start();
    }

    @PluginMethod
    public void deleteCachedVideo(PluginCall call) {
        String path = call.getString("path", "");
        try {
            File cache = getContext().getCacheDir().getCanonicalFile();
            File target = new File(path).getCanonicalFile();
            if (!target.getParentFile().equals(cache) || !target.getName().startsWith("sn-hunyuan-")) {
                call.reject("临时视频文件路径无效");
                return;
            }
            if (target.exists() && !target.delete()) throw new Exception("临时视频文件清理失败");
            call.resolve();
        } catch (Exception error) {
            call.reject("清理临时视频失败：" + error.getMessage());
        }
    }

    @PluginMethod
    public void startVideoSave(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("安卓版本过低，暂不支持安全保存到视频目录");
            return;
        }
        String filename = call.getString("filename", "SN宣传视频.mp4");
        filename = filename.replace('/', '_').replace((char)92, '_').replace(':', '_').replace('*', '_').replace('?', '_').replace((char)34, '_').replace('<', '_').replace('>', '_').replace('|', '_');
        if (!filename.toLowerCase().endsWith(".mp4")) filename += ".mp4";
        String id = UUID.randomUUID().toString();
        File file = new File(getContext().getCacheDir(), "sn-video-" + id + ".mp4");
        try {
            if (!file.createNewFile()) throw new Exception("无法创建临时视频文件");
            sessions.put(id, file);
            JSObject result = new JSObject();
            result.put("sessionId", id);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("创建视频缓存失败：" + error.getMessage());
        }
    }

    @PluginMethod
    public void appendVideoSaveChunk(PluginCall call) {
        String id = call.getString("sessionId", "");
        String chunk = call.getString("base64", "");
        File file = sessions.get(id);
        if (file == null || chunk.isEmpty()) {
            call.reject("视频保存会话无效");
            return;
        }
        try (FileOutputStream output = new FileOutputStream(file, true)) {
            byte[] bytes = Base64.decode(chunk, Base64.DEFAULT);
            output.write(bytes);
            JSObject result = new JSObject();
            result.put("written", bytes.length);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("写入视频数据失败：" + error.getMessage());
        }
    }

    @PluginMethod
    public void finishVideoSave(PluginCall call) {
        String id = call.getString("sessionId", "");
        File file = sessions.remove(id);
        if (file == null || !file.exists() || file.length() == 0) {
            call.reject("视频文件为空，无法保存");
            return;
        }
        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Video.Media.DISPLAY_NAME, call.getString("filename", "SN宣传视频.mp4"));
            values.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
            values.put(MediaStore.Video.Media.RELATIVE_PATH, "DCIM/SN智能体");
            values.put(MediaStore.Video.Media.IS_PENDING, 1);
            uri = getContext().getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new Exception("系统未能创建视频媒体记录");
            try (InputStream input = new java.io.FileInputStream(file);
                 OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                if (output == null) throw new Exception("无法打开手机视频目录");
                byte[] buffer = new byte[1024 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                output.flush();
            }
            long savedBytes = file.length();
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.Video.Media.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, ready, null, null);
            file.delete();
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            result.put("bytes", savedBytes);
            result.put("folder", "DCIM/SN智能体");
            call.resolve(result);
        } catch (Exception error) {
            if (uri != null) getContext().getContentResolver().delete(uri, null, null);
            file.delete();
            call.reject("保存到手机视频目录失败：" + error.getMessage());
        }
    }

    @PluginMethod
    public void abortVideoSave(PluginCall call) {
        String id = call.getString("sessionId", "");
        File file = sessions.remove(id);
        if (file != null) file.delete();
        call.resolve();
    }
}
`;
await writeFile(new URL('MediaSaverPlugin.java', javaDir), source);
const activityPath = new URL(`../android/app/src/main/java/${javaPackagePath}/MainActivity.java`, import.meta.url);
let activity = await readFile(activityPath, 'utf8');
if (!activity.includes('registerPlugin(MediaSaverPlugin.class)')) {
  const marker = 'registerPlugin(SystemTtsPlugin.class);';
  if (!activity.includes(marker)) throw new Error('SystemTts registration not found; refusing to overwrite MainActivity');
  activity = activity.replace(marker, marker + String.fromCharCode(10) + '        registerPlugin(MediaSaverPlugin.class);');
  await writeFile(activityPath, activity);
}
console.log('Installed Android MediaStore video saver plugin.');
