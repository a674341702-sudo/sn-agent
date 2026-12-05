import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const capacitorConfig = JSON.parse(await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
const packageName = capacitorConfig.appId;
if (!/^[A-Za-z_$][A-Za-z0-9_$]*(\\.[A-Za-z_$][A-Za-z0-9_$]*)+$/.test(packageName)) throw new Error('Invalid Android package name in capacitor.config.json: ' + packageName);
const javaPackagePath = packageName.replaceAll('.', '/');
const root = new URL(`../android/app/src/main/java/${javaPackagePath}/`, import.meta.url);
await mkdir(root, { recursive: true });
const plugin = `package ${packageName};

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.os.Bundle;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Locale;
import java.util.HashMap;
import java.util.Set;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "SystemTts")
public class SystemTtsPlugin extends Plugin {
    @PluginMethod
    public void getStatus(PluginCall call) {
        final TextToSpeech[] holder = new TextToSpeech[1];
        final Handler handler = new Handler(Looper.getMainLooper());
        final AtomicBoolean finished = new AtomicBoolean(false);
        final Runnable timeout = () -> {
            if (finished.compareAndSet(false, true)) {
                if (holder[0] != null) holder[0].shutdown();
                JSObject result = new JSObject();
                result.put("available", false);
                result.put("error", "手机语音引擎初始化超时，请检查系统语音服务");
                call.resolve(result);
            }
        };
        handler.postDelayed(timeout, 15000);
        holder[0] = new TextToSpeech(getContext(), status -> {
            if (!finished.compareAndSet(false, true)) {
                if (holder[0] != null) holder[0].shutdown();
                return;
            }
            handler.removeCallbacks(timeout);
            TextToSpeech tts = holder[0];
            if (status != TextToSpeech.SUCCESS || tts == null) {
                if (tts != null) tts.shutdown();
                JSObject result = new JSObject();
                result.put("available", false);
                result.put("error", "手机没有可用的系统语音引擎");
                call.resolve(result);
                return;
            }
            int language = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
            if (language == TextToSpeech.LANG_MISSING_DATA || language == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.shutdown();
                JSObject result = new JSObject();
                result.put("available", false);
                result.put("error", "手机未安装简体中文语音数据");
                call.resolve(result);
                return;
            }
            Voice best = null;
            try {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    for (Voice voice : voices) {
                        if (voice.getLocale() != null && voice.getLocale().getLanguage().equals("zh")) {
                            if (best == null || (!voice.isNetworkConnectionRequired() && best.isNetworkConnectionRequired())) best = voice;
                        }
                    }
                }
            } catch (Exception ignored) {}
            Voice selected = best;
            if (selected == null) {
                try { selected = tts.getVoice(); } catch (Exception ignored) {}
            }
            if (selected != null) tts.setVoice(selected);
            JSObject result = new JSObject();
            result.put("available", true);
            result.put("offline", selected != null && !selected.isNetworkConnectionRequired());
            result.put("voiceName", selected == null ? "系统简体中文语音" : selected.getName());
            result.put("engine", tts.getDefaultEngine() == null ? "Android TextToSpeech" : tts.getDefaultEngine());
            tts.shutdown();
            call.resolve(result);
        });
    }

    @PluginMethod
    public void synthesize(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty() || text.length() > 1200) {
            call.reject("配音文案为空或超过1200字");
            return;
        }
        File output = new File(getContext().getCacheDir(), "sn-system-tts-" + System.nanoTime() + ".wav");
        final TextToSpeech[] holder = new TextToSpeech[1];
        final Handler handler = new Handler(Looper.getMainLooper());
        final AtomicBoolean finished = new AtomicBoolean(false);
        final Runnable timeout = () -> {
            if (finished.compareAndSet(false, true)) {
                if (holder[0] != null) holder[0].shutdown();
                output.delete();
                call.reject("手机中文配音超过90秒未完成，已停止本次任务");
            }
        };
        handler.postDelayed(timeout, 90000);
        holder[0] = new TextToSpeech(getContext(), status -> {
            if (finished.get()) {
                if (holder[0] != null) holder[0].shutdown();
                return;
            }
            TextToSpeech tts = holder[0];
            if (status != TextToSpeech.SUCCESS || tts == null) {
                if (finished.compareAndSet(false, true)) {
                    handler.removeCallbacks(timeout);
                    if (tts != null) tts.shutdown();
                    call.reject("手机没有可用的系统语音引擎，请在系统设置中安装或启用中文语音数据");
                }
                return;
            }
            int language = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
            if (language == TextToSpeech.LANG_MISSING_DATA || language == TextToSpeech.LANG_NOT_SUPPORTED) {
                if (finished.compareAndSet(false, true)) {
                    handler.removeCallbacks(timeout);
                    tts.shutdown();
                    call.reject("手机系统没有安装简体中文语音数据，请先在系统设置中下载中文语音");
                }
                return;
            }
            try {
                Set<Voice> voices = tts.getVoices();
                if (voices != null) {
                    Voice best = null;
                    for (Voice voice : voices) {
                        if (voice.getLocale() != null && voice.getLocale().getLanguage().equals("zh")) {
                            if (best == null || (!voice.isNetworkConnectionRequired() && best.isNetworkConnectionRequired())) best = voice;
                        }
                    }
                    if (best != null) tts.setVoice(best);
                }
            } catch (Exception ignored) {}
            tts.setSpeechRate(1.0f);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                private void finishError(String message) {
                    if (!finished.compareAndSet(false, true)) return;
                    handler.removeCallbacks(timeout);
                    tts.shutdown();
                    output.delete();
                    call.reject(message);
                }
                @Override public void onStart(String utteranceId) {}
                @Override public void onDone(String utteranceId) {
                    if (!finished.compareAndSet(false, true)) return;
                    handler.removeCallbacks(timeout);
                    try (FileInputStream input = new FileInputStream(output);
                         ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[8192];
                        int count;
                        while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
                        byte[] audio = bytes.toByteArray();
                        if (audio.length < 1024 || audio[0] != 'R' || audio[1] != 'I' || audio[2] != 'F' || audio[3] != 'F') {
                            tts.shutdown();
                            output.delete();
                            call.reject("手机语音引擎没有生成标准 WAV 音频");
                            return;
                        }
                        JSObject result = new JSObject();
                        result.put("base64", Base64.encodeToString(audio, Base64.NO_WRAP));
                        result.put("mimeType", "audio/wav");
                        result.put("bytes", audio.length);
                        tts.shutdown();
                        output.delete();
                        call.resolve(result);
                    } catch (Exception error) {
                        tts.shutdown();
                        output.delete();
                        call.reject("读取手机语音文件失败：" + error.getMessage());
                    }
                }
                @Override public void onError(String utteranceId) { finishError("手机中文语音合成失败，请检查系统语音引擎"); }
                @Override public void onError(String utteranceId, int errorCode) { finishError("手机中文语音合成失败，错误码：" + errorCode); }
            });
            Bundle params = new Bundle();
            int result = tts.synthesizeToFile(text, params, output, "sn-tts-" + System.nanoTime());
            if (result != TextToSpeech.SUCCESS) {
                if (finished.compareAndSet(false, true)) {
                    handler.removeCallbacks(timeout);
                    tts.shutdown();
                    output.delete();
                    call.reject("手机语音引擎拒绝生成配音文件");
                }
            }
        });
    }
}
`;
await writeFile(new URL('SystemTtsPlugin.java', root), plugin);
const activityPath = new URL(`../android/app/src/main/java/${javaPackagePath}/MainActivity.java`, import.meta.url);
let activity = await readFile(activityPath, 'utf8');
if (!activity.includes('registerPlugin(SystemTtsPlugin.class)')) {
  activity = activity.replace(/public class MainActivity extends BridgeActivity \{/,
    'public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(SystemTtsPlugin.class);\n        super.onCreate(savedInstanceState);\n    }');
  if (!activity.includes('registerPlugin(SystemTtsPlugin.class)')) throw new Error('Could not register native SystemTts plugin in MainActivity');
  await writeFile(activityPath, activity);
}
console.log('Installed Android system TTS plugin.');
