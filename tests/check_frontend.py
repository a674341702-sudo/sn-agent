from html.parser import HTMLParser
import json
from pathlib import Path
import subprocess
import tempfile

html = Path("index.html").read_text(encoding="utf-8")

class Checker(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.append(attrs["id"])

parser = Checker()
parser.feed(html)
duplicates = sorted({item for item in parser.ids if parser.ids.count(item) > 1})
assert not duplicates, f"duplicate ids: {duplicates}"

required = [
    "xiaozhi-home", "sn-director-workspace", "sn-director-files",
    "sn-director-plan", "sn-director-create-video", "sn-director-shotlist",
    "app", "preview-canvas", "multitimeline-container",
    "properties-panel-container", "btn-export", "btn-project-library",
    "btn-save-project", "btn-load-project", "progress-overlay"
]
missing = [item for item in required if item not in parser.ids]
assert not missing, f"missing full-engine UI ids: {missing}"

assert "AI DIRECTOR ONLINE" in html and "你的 AI 视频导演" in html, "SN AI director homepage must remain"
assert 'src="./src/main.js"' in html, "full editor module entry must be present"
assert "SN 导演工作室" in html and "专业制作台" in html, "SN director workflow and editor navigation must remain"

main = Path("src/main.js").read_text(encoding="utf-8")
for token in [
    "loadFFmpeg", "exportComposition", "downloadBlob", "LiveAudioMixer",
    "requestMerchantDirectorPlan", "getImageToVideoCapabilities",
    "synthesizeMerchantVoice", "createDefaultMusicFile",
    "getMerchantShotPlan", "applyMerchantDirectorPlan"
]:
    assert token in main, f"main editor must connect {token}"

checks = {
    "src/ffmpeg-worker.js": ["FFmpeg", "exportComposition"],
    "src/tts/remote-tts-client.js": ["synthesizeMerchantVoice", "/v1/tts", "inspectDecodedTtsAudio"],
    "src/music/remote-music-client.js": ["music", "fetch"],
    "src/default-music.js": ["getDefaultMusicChordPlan", "encodeAudioBufferAsWav"],
    "src/image-to-video-client.js": ["getImageToVideoCapabilities", "generateImageToVideoClip", "providerConfigured"],
    "src/image-data-url.js": ["imageBlobToDataUrl", "DEFAULT_MAX_BYTES"],
    "src/merchant-director-bridge.js": ["requestMerchantDirectorPlan", "DEFAULT_DIRECTOR_ENDPOINTS"],
    "src/cloudbase-storage-client.js": ["getCloudBaseAccessToken", "cloudBasePublishableKey"],
    "src/local-project-store.js": ["saveLocalProject", "loadLocalProject"],
    "src/project-bundle.js": ["createProjectBundle", "readProjectBundle"],
    "src/subtitle-studio.js": ["initSubtitleStudio"],
    "src/photo-motion.js": ["getPhotoMotionKeyframes"],
    "src/reference-video-studio.js": ["reference"]
}
for path, tokens in checks.items():
    source = Path(path).read_text(encoding="utf-8")
    for token in tokens:
        assert token in source, f"{path} missing required production capability token: {token}"

capacitor = json.loads(Path("capacitor.config.json").read_text(encoding="utf-8"))
assert capacitor.get("plugins", {}).get("CapacitorHttp", {}).get("enabled") is True, "Android must use native Capacitor HTTP for signed Tencent COS MP4 downloads"

config = Path("public/xiaozhi-config.js").read_text(encoding="utf-8")
assert "aiEndpoint" in config and "ttsEndpoint" in config and "cloudBasePublishableKey" in config, "runtime TTS and CloudBase config must exist"
assert "soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai" in config, "Tencent CloudBase gateway must serve the director and Mandarin TTS endpoints"
assert ".ms.show" not in config, "legacy external speech provider must not remain in runtime configuration"
assert "/sn-agent/" in Path("vite.config.js").read_text(encoding="utf-8"), "GitHub Pages base path must match SN repository"
assert "CLOUDBASE_PUBLISHABLE_KEY" in Path(".github/workflows/pages.yml").read_text(encoding="utf-8"), "optional CloudBase publishable key injection must remain"

# Validate all inline scripts and the backend entrypoints syntactically.
scripts = __import__("re").findall(r"<script[^>]*>(.*?)</script>", html, __import__("re").S | __import__("re").I)
for index, script in enumerate(scripts, start=1):
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as handle:
        handle.write(script)
        filename = handle.name
    result = subprocess.run(["node", "--check", filename], capture_output=True, text=True)
    Path(filename).unlink(missing_ok=True)
    assert result.returncode == 0, f"inline script {index} syntax error:\n{result.stderr}"

for path in [
    "backend/cloudbase-ai/index.js",
    "backend/cloudbase-ai/server.js",
    "backend/modelscope-tts/app.py"
]:
    assert Path(path).exists(), f"backend file missing: {path}"

for path in [
    "backend/cloudbase-ai/index.js",
    "backend/cloudbase-ai/server.js",
]:
    result = subprocess.run(["node", "--check", path], capture_output=True, text=True)
    assert result.returncode == 0, f"{path} syntax error:\n{result.stderr}"

print(f"PASS: {len(parser.ids)} unique IDs; SN director + full editor + production engine wiring verified.")
