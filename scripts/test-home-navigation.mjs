import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, main] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/main.js', import.meta.url), 'utf8')
]);

const actions = [...html.matchAll(/data-home-action="([^"]+)"/g)].map(match => match[1]);
for (const action of ['smart', 'materials', 'document', 'projects', 'editor']) {
  assert.ok(actions.includes(action), `SN 首页缺少入口：${action}`);
}
for (const id of ['sn-director-workspace', 'sn-director-files', 'sn-director-prompt', 'sn-director-plan', 'sn-director-result']) {
  assert.ok(html.includes(`id="${id}"`), `SN 独立导演工作区缺少控件：${id}`);
}
assert.match(main, /function bindHomeDashboard\(\)/, 'SN 首页必须绑定独立主页事件');
assert.match(main, /openSNWorkspace\(action === 'document'\)/, '首页入口必须打开 SN 导演工作区');
assert.match(main, /if \(action === 'smart' \|\| action === 'materials'\) fileInput\?\.click\(\)/,
  '开始创作和素材中心必须在用户点击时直接打开素材选择器');
assert.match(main, /document\.getElementById\('sn-director-plan'\)\?\.addEventListener\('click'/,
  'SN 工作区必须提供独立导演分镜规划动作');
assert.doesNotMatch(html, /id="xiaozhi-workflow"/, 'SN 首页不能再挂载旧小智工作流弹层');
assert.doesNotMatch(html, /小智·商家短视频生产线/, 'SN 首页不能显示旧小智生产线标题');

console.log('SN 首页回归测试通过：独立首页入口、素材选择、导演工作区和旧小智弹层隔离均已核对。');
