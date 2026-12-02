/**
 * 大学サーバへの公開（scripts/deploy-kobe.mjs）の計算部分。通信やファイルの読み書きをしないので、node --test で検証できる。
 * csi-val の scripts/lib/deploy-plan.mjs を元に、このアプリに合わせて変えたもの。
 *
 * - どのファイルを送るか（前回の公開の一覧 = マニフェストと、サーバ上のサイズで判定する）
 * - 送る順番（パスワード保護の .htaccess を最初に、ページを最後に）
 * - 公開してよいビルドか（パスワード保護の設定と、相対パスで作られているか、試合データが入っていないか）
 */
import { createHash } from 'node:crypto';

/** サーバに置く、前回の公開の一覧（パス → サイズと SHA-256）。これがあれば、中身を読み直さずに比べられる */
export const MANIFEST_NAME = '.deploy-manifest.json';

/** パスワード保護の設定ファイル。試合データより先に置く */
export const HTACCESS_NAME = '.htaccess';

/** アップロード途中の一時ファイル（完成してから本来の名前に置き換える）。前回の失敗で残ったものは消してよい */
export const TEMP_SUFFIX = '.deploy-tmp';

/** 名前に中身のハッシュが入るファイル。同じ名前・同じサイズなら同じとみなす */
const HASHED_PATH = /^static\//;

/** ssh-keygen -lf と同じ形の指紋（"SHA256:..."） */
export function fingerprint(key) {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

/** build からの相対パスとして安全か（サーバの公開フォルダの外を指さない） */
export function isSafeRelativePath(path) {
  return (
    typeof path === 'string' &&
    path !== '' &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f]/.test(path) &&
    path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..')
  );
}

/** 削除してはいけないサーバ上のファイル（.htaccess などの隠しファイルと、マニフェスト） */
export function isProtectedRemote(path) {
  return path.split('/').some((seg) => seg.startsWith('.'));
}

export function isTempFile(path) {
  const name = path.split('/').pop() ?? '';
  return name.startsWith('.') && name.endsWith(TEMP_SUFFIX);
}

/** 一時ファイルの名前（同じフォルダの隠しファイル） */
export function tempPathFor(path, token) {
  const i = path.lastIndexOf('/');
  return `${path.slice(0, i + 1)}.${path.slice(i + 1)}.${token}${TEMP_SUFFIX}`;
}

/**
 * ローカルとサーバを比べて、各ファイルの扱いを決める。
 * - upload: 送る / same: 同じなので送らない / check: サーバの中身を読んで比べる必要がある / remote-only: サーバにだけある
 *
 * @param {{ path: string, size: number, sha256: string }[]} local
 * @param {{ path: string, size: number }[]} remote
 * @param {Record<string, { size: number, sha256: string }> | null} manifest
 * @param {{ verify?: boolean }} [options] verify: マニフェストを使わず、同じサイズのものは中身を読んで比べる
 */
export function classify(local, remote, manifest, { verify = false } = {}) {
  const remoteMap = new Map(remote.map((r) => [r.path, r]));
  const localPaths = new Set(local.map((l) => l.path));
  const entries = [];
  for (const l of local) {
    const r = remoteMap.get(l.path);
    if (!r) {
      entries.push({ path: l.path, status: 'upload', reason: '新規' });
      continue;
    }
    if (r.size !== l.size) {
      entries.push({ path: l.path, status: 'upload', reason: `サイズ ${r.size} → ${l.size}` });
      continue;
    }
    const known = !verify && manifest?.[l.path];
    if (known && known.size === r.size) {
      entries.push(
        known.sha256 === l.sha256 ? { path: l.path, status: 'same' } : { path: l.path, status: 'upload', reason: '内容が変更' },
      );
      continue;
    }
    if (!verify && HASHED_PATH.test(l.path)) {
      entries.push({ path: l.path, status: 'same' });
      continue;
    }
    entries.push({ path: l.path, status: 'check' });
  }
  for (const r of remote) {
    if (localPaths.has(r.path) || r.path === MANIFEST_NAME || isTempFile(r.path)) continue;
    entries.push({ path: r.path, status: 'remote-only', protected: isProtectedRemote(r.path) });
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

const isPage = (path) => /\.html$/i.test(path);

/**
 * 送る順番。[パスワード保護, 画面の部品, ページ]。
 * .htaccess を最初に置くので、画面がパスワードなしで見える時間がない。
 * ページ（index.html）は最後にするので、途中で止まっても、新しいページがまだ届いていないファイルを指さない。
 */
export function uploadOrder(paths) {
  const htaccess = paths.filter((p) => p === HTACCESS_NAME);
  const rest = paths.filter((p) => p !== HTACCESS_NAME);
  return [htaccess, rest.filter((p) => !isPage(p)).sort(), rest.filter(isPage).sort()];
}

/** 送るファイルのために作るフォルダ（浅い順。すでにあるものは除く） */
export function directoriesToCreate(paths, existing) {
  const need = new Set();
  for (const p of paths) {
    const parts = p.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) need.add(parts.slice(0, i).join('/'));
  }
  return [...need]
    .filter((d) => !existing.has(d))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}

/**
 * 公開してよいビルドか。問題の一覧を返す（空なら公開してよい）。
 * 試合データは利用者が PC から読み込むので、ビルドに入っていたら公開しない。
 * @param {{ indexHtml: string, htaccess: string | null, dataFiles: number, sourceMaps: number, passwordFile: string }} build
 */
export function checkBuildForPublish({ indexHtml, htaccess, dataFiles, sourceMaps, passwordFile }) {
  const errors = [];
  if (htaccess === null) {
    errors.push('.htaccess（パスワード保護の設定）がありません');
  } else {
    if (!/^\s*AuthType\s+Basic\s*$/m.test(htaccess)) errors.push('.htaccess に AuthType Basic がありません');
    if (!/^\s*Require\s+valid-user\s*$/m.test(htaccess)) errors.push('.htaccess に Require valid-user がありません');
    const file = /^\s*AuthUserFile\s+(\S+)\s*$/m.exec(htaccess)?.[1];
    if (file !== passwordFile) errors.push(`.htaccess の AuthUserFile が ${passwordFile} ではありません（${file ?? 'なし'}）`);
  }
  if (dataFiles > 0) errors.push(`試合データ（data/）が ${dataFiles} 個入っています`);
  if (/(?:href|src)="\/static\//.test(indexHtml)) errors.push('画面のファイルが相対パスで作られていません（/basketball/ の下で開けません）');
  if (sourceMaps > 0) errors.push(`ソースマップ（.map）が ${sourceMaps} 個あります`);
  return errors;
}

/** パスワード保護が効いているか（ログインせずに開いたときの HTTP の状態から）。401 だけが「効いている」 */
export function describeProtection(status) {
  if (status === 401) return { protected: true, message: 'パスワードを求められました' };
  if (status === 500) return { protected: false, message: 'サーバのエラー（500）です。パスワードファイル（.htpasswd）の場所や形式を確かめてください' };
  if (status >= 200 && status < 400) return { protected: false, message: `パスワードなしで開けてしまいます（${status}）` };
  return { protected: false, message: `パスワードを求められませんでした（${status}）` };
}

/** マニフェストの中身（サーバに置く JSON） */
export function manifestJson(local, deployedAt) {
  const files = Object.fromEntries(
    [...local].sort((a, b) => a.path.localeCompare(b.path)).map((l) => [l.path, { size: l.size, sha256: l.sha256 }]),
  );
  return `${JSON.stringify({ version: 1, deployedAt, files }, null, 1)}\n`;
}

/** サーバから読んだマニフェスト。形が違えば null（使わずに、中身を読んで比べる） */
export function parseManifest(text) {
  try {
    const data = JSON.parse(text);
    if (data?.version !== 1 || typeof data.files !== 'object' || data.files === null) return null;
    const ok = Object.values(data.files).every(
      (f) => Number.isInteger(f?.size) && typeof f?.sha256 === 'string' && /^[0-9a-f]{64}$/.test(f.sha256),
    );
    return ok ? data.files : null;
  } catch {
    return null;
  }
}
