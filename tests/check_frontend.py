from html.parser import HTMLParser
from pathlib import Path
import json, re, subprocess, tempfile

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
required = ["previewMusic", "stopMusicPreview", "musicPreview", "musicPreviewStatus", "shop", "assets", "make", "voiceType", "musicPreset", "editableCopy", "voiceAudio", "musicAudio", "renderVideo", "renderPreview", "downloadVideo", "analyze", "ttsEndpoint", "ttsToken", "generateTts", "ttsStatus", "ttsPreview", "requirements", "requirementSummary", "shotEditor", "publishPack", "exportSrt", "subtitleStatus"]
missing = [item for item in required if item not in parser.ids]
assert not missing, f"missing required UI ids: {missing}"
assert html.count("renderVideo').addEventListener") == 1, "renderer must have exactly one click handler"
assert html.count("generateTts').addEventListener") == 1, "TTS button must have exactly one click handler"
assert "file.type.startsWith('video/')" in html and "asset.kind==='video'" in html, "renderer must include uploaded video clips"
assert "generatedShotPlan" in html and "行业化镜头编排" in html, "industry-specific storyboard must be connected to render flow"
assert "assetQueues" in html and "data-action" in html and "'remove'" in html and "'up'" in html, "media queue must support removal and reordering"
assert "assetDescriptions" in html and "素材内容说明" in html, "each asset must support a human content note"
assert "function getRequirementLines(source)" in html and "isRestrictedRequirement" in html, "merchant requirements and restrictions must be parsed"
assert "function renderShotEditor()" in html and "dataset.shotKey" in html and "assetIndex" in html, "storyboards must be editable and linked to exact uploaded assets"
assert "自动按顺序使用全部素材" in html and "assetIndex!=null" in html, "default timeline must retain all assets while supporting explicit scene mapping"

assert "function normalizeAssetFile(file)" in html and "function appendValidatedAssets" in html, "Android picker MIME fallback and upload validation must be present"
assert "SNAGENT_PROJECT" in html and "function createPortableSnapshot()" in html, "portable project backup export must exist"
assert "base64ToBytes" in html and "projectBackupFile" in html, "project backup import must restore media blobs"
assert "40*1024*1024" in html and "55*1024*1024" in html, "portable backups must be memory-limited on mobile"
assert "exportProjectBackup" in html and "importProjectBackup" in html, "backup controls must be present"

assert "40*1024*1024" in html and "160*1024*1024" in html and "最多10个素材" in html, "mobile uploads must be size and count limited"
assert 'id="assetStatus"' in html and 'id="remakeAssetStatus"' in html, "upload rejections must be visible to the user"

assert "function renderPublishPack()" in html and "话题标签" in html, "production workflow must generate a publishing pack"
assert "function buildSrt()" in html and "formatSrtTime" in html and "application/x-subrip" in html, "storyboards must export timed SRT subtitles"
assert "音频包含无效采样" in html and "音频几乎没有声音" in html, "audio input must be validated before mixing"
assert "gain.gain.linearRampToValueAtTime" in html, "audio tracks must use safe fade envelopes"
assert "function splitTtsText(source,limit=145)" in html and "if([...text].length>600)" in html, "long TTS copy must be split into provider-sized requests"
assert "function encodeWav(audioBuffer)" in html and "中文AI配音.wav" in html, "multiple TTS clips must be merged into one continuous voice track"
assert "const sampleRate=decoded[0].sampleRate" in html and "buffer.sampleRate!==sampleRate" in html, "TTS merge must preserve decoded audio sample rate"
assert "createDynamicsCompressor()" in html and "masterGain.gain.setValueAtTime(.88" in html and "connect(limiter)" in html, "audio mix must use a master limiter and headroom"
assert "async function generateTtsAudio(options={})" in html and "const voiceFile=$('voiceAudio').files[0];const videoStream=canvas.captureStream(25);" in html, "video export must allow missing voice audio"
director_flow = html.split("async function runAIGeneration(){", 1)[1].split("$('editableCopy').addEventListener", 1)[0]
assert "generateTtsAudio" not in director_flow and "AI导演已完成素材分析" in director_flow, "AI Director must finish independently without waiting for TTS"
assert "if(aiCompleted)return" in html, "successful AI Director output must not be overwritten by local fallback"
tts_backend = Path("backend/cloudbase-tts/index.js").read_text(encoding="utf-8")
assert "origin_not_allowed" in tts_backend and "Access-Control-Allow-Origin" in tts_backend, "TTS function must handle CORS when route-level validation is disabled"
assert "recentCalls.length >= 12" in tts_backend and "TTS_PUBLIC_PREVIEW" in tts_backend, "TTS endpoint must enforce preview mode and burst limits"
assert "voiceType:Number($('voiceType').value)" in html and "voice:'xiaozhi_zh_f_warm'" in html, "SN must retain legacy voice selection and use the fixed Xiaozhi female voice adapter"
assert "musicPreset" in html and "preset==='none'" in html, "merchant must be able to choose background music"
assert "quiet-room" in html and "horizon-monolith" in html and "./assets/music/" in html, "shared music resolver must map licensed CC0 backing tracks"
assert "oscillator.type='sine'" not in html and "不会伪造音轨" not in html, "export must not synthesize fake fallback music"

assert "indexedDB.open(PROJECT_DB,1)" in html and "id=\"saveProject\"" in html and "id=\"loadProject\"" in html, "local project save and restore must use IndexedDB"
assert "id=\"deleteProject\"" in html and "id=\"savedProjects\"" in html, "saved projects must be selectable and deletable"
assert "Math.floor(progress*100)" in html, "video export must expose progress feedback"

assert "renderRemakeVideo" in html and "assetQueues[activeAssetQueue]" in html, "same-style mode must export its own uploaded media"

assert "const localMedia=assetQueues.assets.filter" in html and "assetIndex:index" in html and "opening?'门头亮相'" in html, "local fallback must map every photo once and open with the storefront"
assert "中文配音服务" in html and "const voiceFile=$('voiceAudio').files[0];const videoStream=canvas.captureStream(25);" in html, "local storyboard export must continue when narration is unavailable"
assert "assetProgress=progress*imageRefs.length" in html, "all selected media assets must be distributed across the timeline"
assert "activeAssetQueue='remakeAssets'" in html and "id=\"renderRemakeVideo\"" in html, "remake mode must connect its own assets and export action"
assert "document.querySelector('.tab[data-tab=\"create\"]').click()" in html, "remake export must expose the shared render status and download controls"
assert "sn-agent-shell-v56" in Path("sw.js").read_text(encoding="utf-8"), "PWA cache must be bumped after UI changes"
assert "text/plain;charset=UTF-8" in html, "TTS should use a CORS-safelisted content type to avoid preflight failures"
assert "smooth=t*t*t*(t*(t*6-15)+10)" in html, "camera motion must retain smooth easing"
assert "smooth=t*t*t*(t*(t*6-15)+10)" in html and "function inferSceneMotion(shot,index)" in html and "motion=mode==='smart'?inferSceneMotion(shot||{},sceneIndex):mode" in html, "smart camera motion must be selected from each AI storyboard scene"
assert "function drawPromoAsset(context,asset,shot,sceneIndex,local,width,height,opacity=1)" in html and "One scene owns the frame at a time" in html and "drawPromoAsset(context,asset,generatedShotPlan[sceneIndex]||{},sceneIndex,local,width,height,1)" in html and "drawPromoAsset(context,previousAsset" not in html, "renderer must show exactly one merchant asset per AI-directed scene without crossfade overlap"
assert "video/mp4;codecs=" in html and "outputMimeType.includes('mp4')?'.mp4':'.webm'" in html, "export must prefer supported MP4 recording and use the matching file extension"
assert "narration:shot.narration||''" in html and "field('本镜头旁白',shot.narration,'narration','textarea')" in html, "AI director must expose a narration line for every scene"
assert "shotSegments=window.snUseShotNarration!==false&&generatedShotPlan.length" in html and "new Offline(channels,totalFrames,sampleRate)" in html and "source.start(cursorSeconds)" in html, "voice segments must be placed on their matching scene timeline"
assert "window.snUseShotNarration!==false" in html and "$('editableCopy').addEventListener('input',()=>{window.snUseShotNarration=false;})" in html, "editing the full narration must switch TTS to the edited script instead of stale shot text"
assert "window.snUseShotNarration=true" in html and "$('editableCopy').value=generatedShotPlan.map" in html, "editing a shot narration must update the master script used for preview and export"
assert "scale=1.08+smooth*.20" in html and "scale=1.28-smooth*.20" in html and "moveX=(t-.5)*width*.16" in html, "camera motion should be visibly stronger while retaining smooth easing"
for label in ["配音与背景音乐", "照片/视频合成导出", "文案编辑与导出"]:
    assert label in html, f"missing visible section: {label}"
scripts = re.findall("<script[^>]*>(.*?)</script>", html, re.S | re.I)
assert scripts, "no inline scripts found"
for index, script in enumerate(scripts, start=1):
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as handle:
        handle.write(script)
        filename = handle.name
    result = subprocess.run(["node", "--check", filename], capture_output=True, text=True)
    Path(filename).unlink(missing_ok=True)
    assert result.returncode == 0, f"script {index} syntax error:\n{result.stderr}"

tts_server = Path("backend/cloudbase-tts/server.js")
result = subprocess.run(["node", "--check", str(tts_server)], capture_output=True, text=True)
assert result.returncode == 0, f"CloudBase TTS HTTP adapter syntax error:\n{result.stderr}"

backend = Path("backend/cloudbase-tts/index.js")
if backend.exists():
    result = subprocess.run(["node", "--check", str(backend)], capture_output=True, text=True)
    assert result.returncode == 0, f"CloudBase TTS backend syntax error:\n{result.stderr}"
    package = json.loads(Path("backend/cloudbase-tts/package.json").read_text(encoding="utf-8"))
    assert "tencentcloud-sdk-nodejs-tts" in package["dependencies"], "CloudBase TTS backend must use Tencent Cloud's official TTS SDK"

assert '<details class="advanced" id="audioAdvanced"><summary>更多声音设置（可选）' in html, "advanced audio controls should be collapsed under an optional section"
assert "调用口令不正确" in html and "生成请求太频繁" in html, "TTS errors should be explained in Chinese"
assert 'value="https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-tts"' in html and "const endpoint=$('ttsEndpoint').value.trim()" in html, "TTS endpoint should use the CloudBase Tencent TTS function and remain editable"
assert "function resolveMusicPath(preset,industry)" in html and "function previewSelectedMusic()" in html, "music preview and export must share one track resolver"
assert "await $('ttsPreview').play()" in html and "$('musicPreview').pause()" in html, "AI voice preview must play its own audio and pause background music"
assert "const voiceFile=$('voiceAudio').files[0]" in html, "renderer must allow a promo export without a voice track"
assert "function findMusicHighlightStart(buffer)" in html and "music.start(0,music.startOffset||0)" in html and "source.loopEnd=Math.min(buffer.duration,musicStart+12)" in html, "preview and exported music must loop the selected energetic excerpt"
assert "背景音乐暂不可用，将继续制作无配乐视频" in html, "music load failure must not block video export"
assert "pauseFrames=Math.round(sampleRate*.16)" in html, "TTS segments must include a short natural pause when merged"

print(f"PASS: {len(parser.ids)} IDs; unique renderer/TTS handlers; frontend and backend JavaScript syntax valid.")

assert "商家经营助手" not in html and 'id="sales"' not in html, "first release must stay focused on short-video generation"
assert "一键生成短视频" in html and "配音为可选项，不会阻止视频合成" in html, "script generation must keep narration optional and expose the video export flow"

assert "async function runAIGeneration()" in html and "makeAIFrame(file)" in html, "real multimodal AI flow must be connected"
assert "https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai" in html and "aiEndpoint" not in html and "aiToken" not in html, "AI endpoint must be system-managed and no browser credential fields may remain"
assert "getCloudBaseDirectorSessionToken" in html and "'Authorization':'Bearer '+accessToken" in html, "AI director must authenticate with the existing anonymous CloudBase session, not a static frontend secret"
assert '<input id="ttsEndpoint" type="url"' in html and '<input id="ttsToken" type="password"' in html, "TTS endpoint and optional access token must be configurable"
assert "slice(0,10)" in html and "请上传 5–10 张照片" in html, "AI analysis must cover the five-to-ten-photo merchant workflow"
assert "const sceneCount=localMedia.length" in html and "baseSeconds+(index<extraSeconds?1:0)" in html, "local fallback must allocate exact total duration across all photos"
assert "function fitNarrationText(source,limit)" in html and "duration===30?125:duration===45?180:240" in html, "local narration must fit selected 30/45/60-second output length"
assert "正在使用本地规则模板继续生成" in html and "AI导演连接失败" in html, "AI failure must continue into local template fallback"
ai_backend = Path("backend/cloudbase-ai/index.js")
assert ai_backend.exists(), "TokenHub AI backend must exist"
result = subprocess.run(["node", "--check", str(ai_backend)], capture_output=True, text=True)
assert result.returncode == 0, f"CloudBase AI backend syntax error:\n{result.stderr}"
assert "hy4-flash" in ai_backend.read_text(encoding="utf-8"), "TokenHub Hy4 Flash model adapter must be present"

assert "mimeCandidates=['video/mp4;codecs=" in html and "video/webm;codecs=vp8,opus" in html and "new MediaRecorder(mediaStream)" in html, "mobile export must prefer supported MP4 and retain WebM codec fallback"
assert "浏览器没有输出视频数据" in html and "if(!blob.size)" in html, "empty media exports must be rejected clearly"

assert "copyTemplates" in html and "data-copy-industry" in html and "使用这条文案" in html, "industry-specific copy recommendations must be available"
assert "items.push(" in html and "5条可选文案" in html, "each industry should expose five selectable long-form copy templates"
assert "detailLines" in html and "口播约" in html and "90—130字" in html, "30-second scripts should include longer industry narration and estimated speaking duration"
assert "细节与特色展示" in html and "真实体验与到店指引" in html, "long-form templates should include additional usable directions"

assert "ttsToken?{'Authorization':'Bearer '+ttsToken}" in html, "TTS must send its configured token instead of an undefined variable"

assert html.index("id=\"previewMusic\"") < html.index("id=\"generateTts\""), "music and AI voice preview controls should be grouped in one vertical stack"

# The production AI endpoint must be deployable without placing provider keys in the browser.
ai_server = Path("backend/cloudbase-ai/server.js")
ai_bootstrap = Path("backend/cloudbase-ai/scf_bootstrap")
ai_workflow = Path(".github/workflows/deploy-ai-cloudbase.yml")
assert ai_server.exists() and ai_bootstrap.exists() and ai_workflow.exists(), "AI HTTP function needs a server entrypoint, bootstrap and deploy workflow"
assert "MAX_BODY_BYTES = 16 * 1024 * 1024" in ai_server.read_text(encoding="utf-8"), "AI HTTP server must enforce an explicit request body limit"
workflow_text = ai_workflow.read_text(encoding="utf-8")
for secret in ["TCB_ENV_ID", "TCB_SECRET_ID", "TCB_SECRET_KEY", "SN_AI_API_KEY"]:
    assert "secrets." + secret in workflow_text, f"AI deployment must source {secret} from GitHub Actions secrets"
assert "timeout: 60" in workflow_text and "SN_AI_BASE_URL" in workflow_text and "SN_AI_MODEL" in workflow_text, "AI function deployment must configure timeout and model endpoint"
assert "CLOUDBASE_ENV_ID: process.env.TCB_ENV_ID" in workflow_text, "AI function must know which CloudBase environment issues user sessions"
assert "verifyCloudBaseAccessToken" in Path("backend/cloudbase-ai/index.js").read_text(encoding="utf-8"), "AI function must verify CloudBase user sessions server-side"
assert "SN_AI_TOKEN" not in workflow_text, "a static bearer token must not be embedded into the browser-facing AI workflow"
assert "SN_AI_API_KEY" not in Path("index.html").read_text(encoding="utf-8"), "provider API key must never be exposed in the frontend"
