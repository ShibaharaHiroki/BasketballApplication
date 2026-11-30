import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MANIFEST_NAME,
  checkBuildForPublish,
  classify,
  describeProtection,
  directoriesToCreate,
  fingerprint,
  isSafeRelativePath,
  manifestJson,
  parseManifest,
  tempPathFor,
  uploadOrder,
} from '../scripts/lib/deploy-plan.mjs';

const h = (c) => c.repeat(64);
const PASSWORD_FILE = '/wwwhome/rental/svc08345/htpasswd/.htpasswd';
const HTACCESS = `AuthType Basic\nAuthName "x"\nAuthUserFile ${PASSWORD_FILE}\nRequire valid-user\n`;

test('the host key fingerprint has the same form as ssh-keygen -l', () => {
  // csi-val の scripts/deploy-kobe.mjs の hostKeys の 1 つ目と同じ鍵
  const key = Buffer.from('AAAAC3NzaC1lZDI1NTE5AAAAIM0ElnsmlKEHX51Nh8swh36eXTnUixj9Gzt1pNdHJX1d', 'base64');
  assert.equal(fingerprint(key), 'SHA256:ps/T++J/DXnAhO1B+NUKxl8LpCAOPCkjO0gqwr4ocGY');
});

test('only files whose contents may differ are sent or read back', () => {
  const local = [
    { path: 'index.html', size: 10, sha256: h('a') },
    { path: 'static/js/main.ab12.js', size: 5, sha256: h('b') },
    { path: 'data/events-0123abcd.json', size: 7, sha256: h('c') },
    { path: 'data/index.json', size: 3, sha256: h('d') },
    { path: '.htaccess', size: 4, sha256: h('e') },
  ];
  const remote = [
    { path: 'index.html', size: 10 },
    { path: 'static/js/main.ab12.js', size: 5 },
    { path: 'data/events-0123abcd.json', size: 7 },
    { path: 'data/index.json', size: 3 },
    { path: 'data/events-old0000.json', size: 9 },
    { path: '.htaccess', size: 4 },
    { path: MANIFEST_NAME, size: 100 },
    { path: 'data/.index.json.1234.deploy-tmp', size: 4 },
  ];
  const manifest = { 'index.html': { size: 10, sha256: h('0') } }; // 前回と内容が違う
  const byPath = Object.fromEntries(classify(local, remote, manifest).map((e) => [e.path, e]));
  assert.equal(byPath['index.html'].status, 'upload');
  assert.equal(byPath['static/js/main.ab12.js'].status, 'same'); // 名前に中身のハッシュが入っている
  assert.equal(byPath['data/events-0123abcd.json'].status, 'same');
  assert.equal(byPath['data/index.json'].status, 'check'); // ハッシュが名前にない → 読んで比べる
  assert.equal(byPath['.htaccess'].status, 'check');
  assert.deepEqual(byPath['data/events-old0000.json'], { path: 'data/events-old0000.json', status: 'remote-only', protected: false });
  assert.equal(byPath[MANIFEST_NAME], undefined);
  assert.equal(byPath['data/.index.json.1234.deploy-tmp'], undefined);

  const verified = Object.fromEntries(classify(local, remote, manifest, { verify: true }).map((e) => [e.path, e]));
  assert.equal(verified['static/js/main.ab12.js'].status, 'check');
});

test('the password protection goes first and the page goes last', () => {
  const [first, assets, pages] = uploadOrder(['index.html', 'data/index.json', '.htaccess', 'static/js/a.js']);
  assert.deepEqual(first, ['.htaccess']);
  assert.deepEqual(assets, ['data/index.json', 'static/js/a.js']);
  assert.deepEqual(pages, ['index.html']);
});

test('missing folders are created from the top down', () => {
  assert.deepEqual(directoriesToCreate(['static/js/a.js', 'static/css/b.css', 'data/x.json'], new Set(['data'])), [
    'static',
    'static/css',
    'static/js',
  ]);
});

test('paths that could escape the public folder are rejected', () => {
  for (const ok of ['index.html', 'static/js/a.b.js', '.htaccess']) assert.ok(isSafeRelativePath(ok), ok);
  for (const bad of ['', '/etc/passwd', '../x', 'a/../b', 'a//b', 'a\\b', './a', 'a\nb'])
    assert.ok(!isSafeRelativePath(bad), JSON.stringify(bad));
  assert.equal(tempPathFor('data/index.json', 'ab'), 'data/.index.json.ab.deploy-tmp');
});

test('a build without password protection, data, or relative paths is refused', () => {
  const good = { indexHtml: '<script src="./static/js/main.js"></script>', htaccess: HTACCESS, hasDataIndex: true, sourceMaps: 0, passwordFile: PASSWORD_FILE };
  assert.deepEqual(checkBuildForPublish(good), []);
  assert.equal(checkBuildForPublish({ ...good, htaccess: null }).length, 1);
  assert.equal(checkBuildForPublish({ ...good, htaccess: HTACCESS.replace('Require valid-user', '') }).length, 1);
  assert.equal(checkBuildForPublish({ ...good, htaccess: HTACCESS.replace(PASSWORD_FILE, '/tmp/x') }).length, 1);
  assert.equal(checkBuildForPublish({ ...good, hasDataIndex: false }).length, 1);
  assert.equal(checkBuildForPublish({ ...good, indexHtml: '<script src="/static/js/main.js"></script>' }).length, 1);
  assert.equal(checkBuildForPublish({ ...good, sourceMaps: 2 }).length, 1);
});

test('only 401 counts as protected', () => {
  assert.equal(describeProtection(401).protected, true);
  for (const status of [200, 304, 403, 404, 500]) assert.equal(describeProtection(status).protected, false, String(status));
});

test('the manifest round-trips, and a broken one is ignored', () => {
  const local = [
    { path: 'b.html', size: 2, sha256: h('b'), full: '/x' },
    { path: 'a.html', size: 1, sha256: h('a') },
  ];
  const files = parseManifest(manifestJson(local, '2026-11-30T00:00:00.000Z'));
  assert.deepEqual(Object.keys(files), ['a.html', 'b.html']);
  assert.deepEqual(files['b.html'], { size: 2, sha256: h('b') }); // ローカルのパスは書かない
  assert.equal(parseManifest('not json'), null);
  assert.equal(parseManifest('{"version":1,"files":{"a":{"size":1,"sha256":"x"}}}'), null);
});
