from pathlib import Path

server = Path("backend/cloudbase-ai/server.js").read_text(encoding="utf-8")
bootstrap = Path("backend/cloudbase-ai/scf_bootstrap").read_text(encoding="utf-8")
workflow = Path(".github/workflows/deploy-ai-cloudbase.yml").read_text(encoding="utf-8")
frontend = Path("index.html").read_text(encoding="utf-8")

assert "MAX_BODY_BYTES = 16 * 1024 * 1024" in server
assert 'server.listen(9000, "0.0.0.0")' in server
assert 'exec node server.js' in bootstrap
for secret in ("TCB_ENV_ID", "TCB_SECRET_ID", "TCB_SECRET_KEY", "SN_AI_API_KEY"):
    assert "secrets." + secret in workflow, f"Missing GitHub Actions secret binding: {secret}"
assert "timeout: 120" in workflow
assert "SN_AI_BASE_URL" in workflow and "SN_AI_MODEL" in workflow
assert "public: true" in workflow and "gatewayPath: '/sn-agent-ai'" in workflow, "HTTP gateway route must be public while the function enforces CloudBase user-session authentication"
assert "CLOUDBASE_ENV_ID: process.env.TCB_ENV_ID" in workflow
assert "verifyCloudBaseAccessToken" in Path("backend/cloudbase-ai/index.js").read_text(encoding="utf-8")
assert "SN_AI_TOKEN" not in workflow, "A static bearer token must not be required or embedded in the client-facing flow"
assert "SN_AI_API_KEY" not in frontend, "Provider API key must remain server-side"
assert "SN_AI_TOKEN" not in frontend and "aiToken" not in frontend and "aiEndpoint" not in frontend, "AI credentials and endpoint must not be exposed in the merchant frontend"
print("AI CloudBase deployment wiring checks passed")
