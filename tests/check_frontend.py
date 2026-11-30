from html.parser import HTMLParser
from pathlib import Path
import re, subprocess, tempfile

html = Path("index.html").read_text(encoding="utf-8")
class Checker(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=[]
    def handle_starttag(self, tag, attrs):
        d=dict(attrs)
        if "id" in d: self.ids.append(d["id"])
p=Checker(); p.feed(html)
dups=sorted({x for x in p.ids if p.ids.count(x)>1})
assert not dups, f"duplicate ids: {dups}"
required=["shop","assets","make","editableCopy","voiceAudio","musicAudio","renderVideo","renderPreview","downloadVideo","analyze"]
missing=[x for x in required if x not in p.ids]
assert not missing, f"missing required UI ids: {missing}"
scripts=re.findall(r"<script(?:\\s[^>]*)?>([\\s\\S]*?)</script>", html, re.I)
assert scripts, "no inline scripts found"
for i, script in enumerate(scripts):
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as f:
        f.write(script); name=f.name
    result=subprocess.run(["node","--check",name],capture_output=True,text=True)
    Path(name).unlink(missing_ok=True)
    assert result.returncode == 0, f"script {i+1} syntax error:\\n{result.stderr}"
print(f"PASS: {len(p.ids)} unique element IDs; {len(scripts)} inline scripts pass Node syntax check.")
