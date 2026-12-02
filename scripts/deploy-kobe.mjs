#!/usr/bin/env node
/**
 * 大学のサーバ（www.research.kobe-u.ac.jp/csi-val/basketball/）に、アプリを公開する。Windows でも Mac でも同じように動く。
 * csi-val の scripts/deploy-kobe.mjs を元に、このアプリに合わせて変えたもの。
 *
 *   npm run deploy:kobe         本番用にビルドし、変わったファイルだけを送る（これ 1 つで公開まで）
 *   npm run deploy:kobe:check   下見。ビルドして、サーバとの違いとパスワード保護の状態を表示するだけ（サーバは変更しない）
 *
 * 試合データはサーバに置かない。利用者が自分の PC から読み込む（DEPLOY.md）。
 *
 * npm run deploy:kobe の流れ:
 *   1. 本番用にビルドして検査する（試合データが入っているなど、問題があればサーバには送らずに止まる）
 *   2. サーバとの違いを表示し、DEPLOY と入力したら送る
 *   3. 最初にパスワード保護（.htaccess）を置き、ログインせずに開くとパスワードを求められることを確かめてから、
 *      画面を送る（確かめられなければ、画面は送らない）
 *
 * オプション: --no-build（今の frontend/build をそのまま使う）
 *            --verify（前回の一覧を使わず、同じサイズのファイルは中身を読んで比べる。サーバを手で直したとき）
 *            --prune（basketball/ の中で、サーバにだけある古いファイル（以前に置いた試合データなど）を消す。
 *                     隠しファイルは消さない。消す前に確認する）
 *
 * 安全のために:
 * - 送り先は public_html/basketball/ だけ。その外（csi-val のファイル）は読みも消しもしない。
 * - サーバの鍵（ホスト鍵）を固定する。違う鍵のサーバには、パスワードを送る前に接続を切る（なりすまし対策）。
 * - パスワードは画面で入力する（ファイル・環境変数・コマンドの引数には書かない）。ログイン ID だけは KOBE_DEPLOY_USER で既定値にできる。
 * - 各ファイルは一時ファイルに書いてから置き換える（書きかけのファイルが公開されない）。ページは最後に送る。
 * - ソースマップは作らない（画面のプログラムの元のコードを公開しない）。
 * GitHub との同期はしない（コードの変更は、ふだんどおり commit・push する）。
 * 詳しくは DEPLOY.md。
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, rmSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { confirm, input, password } from '@inquirer/prompts';
import { Client } from 'ssh2';

import {
  HTACCESS_NAME,
  MANIFEST_NAME,
  checkBuildForPublish,
  classify,
  describeProtection,
  directoriesToCreate,
  fingerprint,
  isSafeRelativePath,
  isTempFile,
  manifestJson,
  parseManifest,
  tempPathFor,
  uploadOrder,
} from './lib/deploy-plan.mjs';

const TARGET = {
  host: 'www.research.kobe-u.ac.jp',
  port: 22,
  remoteRoot: '/wwwhome/rental/svc08345/public_html/basketball',
  publicUrl: 'https://www.research.kobe-u.ac.jp/csi-val/basketball/',
  /** frontend/public/.htaccess の AuthUserFile と同じ */
  passwordFile: '/wwwhome/rental/svc08345/htpasswd/.htpasswd',
  /**
   * サーバの鍵の指紋（csi-val と同じサーバ。ssh-keyscan www.research.kobe-u.ac.jp | ssh-keygen -lf - で確かめられる）。
   * サーバの入れ替えなどで鍵が変わったら、情報基盤センターの案内で正しいことを確かめてから書き換える。
   */
  hostKeys: [
    'SHA256:ps/T++J/DXnAhO1B+NUKxl8LpCAOPCkjO0gqwr4ocGY', // ED25519
    'SHA256:3wxMMxOfA8oRSJY662l2UtrYBhbA2PWjSc3Yw56OG6s', // ECDSA
    'SHA256:HHyh46rn7jLVZNurUwFX5lbDvoblKXQjkunhFQo6vZg', // RSA
  ],
};
/** 他のサービス管理者も更新できるよう、グループに書き込みを許す */
const FILE_MODE = 0o664;
const DIR_MODE = 0o775;
/** 同時に送る・読むファイルの数 */
const PARALLEL = 4;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FRONTEND = join(ROOT, 'frontend');
const BUILD = join(FRONTEND, 'build');

const { values: opts } = parseArgs({
  options: {
    'dry-run': { type: 'boolean' },
    'no-build': { type: 'boolean' },
    verify: { type: 'boolean' },
    prune: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (opts.help) {
  console.log(
    readFileSync(fileURLToPath(import.meta.url), 'utf8')
      .match(/\/\*\*([\s\S]*?)\*\//)[1]
      .replace(/^ \* ?/gm, ''),
  );
  process.exit(0);
}
const dryRun = Boolean(opts['dry-run']);

class Stop extends Error {}

// ───────────────────────────── 小さな部品 ─────────────────────────────

/** 最大 limit 個ずつ並行して処理する */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const promisify =
  (obj, method) =>
  (...args) =>
    new Promise((ok, ng) => obj[method](...args, (err, value) => (err ? ng(err) : ok(value))));

function sha256OfStream(stream) {
  return new Promise((ok, ng) => {
    const hash = createHash('sha256');
    let size = 0;
    stream.on('data', (chunk) => {
      size += chunk.length;
      hash.update(chunk);
    });
    stream.on('end', () => ok({ sha256: hash.digest('hex'), size }));
    stream.on('error', ng);
  });
}

function listLines(items, limit = 40) {
  for (const line of items.slice(0, limit)) console.log(`  ${line}`);
  if (items.length > limit) console.log(`  …ほか ${items.length - limit} 件`);
}

// ───────────────────────────── ビルドと検査 ─────────────────────────────

/** node で直接実行する（シェルを通さないので、Windows と Mac で同じように動く） */
function runNode(label, args, { cwd = ROOT, env = {} } = {}) {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
  if (result.status !== 0) throw new Stop(`${label} に失敗しました`);
}

function buildForProduction() {
  const rewired = join(FRONTEND, 'node_modules', 'react-app-rewired', 'bin', 'index.js');
  if (!existsSync(rewired)) throw new Stop('frontend の部品が入っていません。先に npm install を実行してください');
  // 以前のしくみで作った公開用の試合データが残っていれば、ビルドに入らないよう消す
  rmSync(join(FRONTEND, 'public', 'data'), { recursive: true, force: true });
  runNode('本番用のビルド', [rewired, 'build'], { cwd: FRONTEND, env: { GENERATE_SOURCEMAP: 'false' } });
}

/** 本番用のビルドの検査に使う、ビルドの中身 */
async function inspectBuild(local) {
  const index = join(BUILD, 'index.html');
  if (!existsSync(index)) throw new Stop('frontend/build/index.html がありません。--no-build を外して実行してください');
  const htaccessPath = join(BUILD, HTACCESS_NAME);
  return {
    indexHtml: readFileSync(index, 'utf8'),
    htaccess: existsSync(htaccessPath) ? readFileSync(htaccessPath, 'utf8') : null,
    dataFiles: local.filter((l) => l.path.startsWith('data/')).length,
    sourceMaps: local.filter((l) => l.path.endsWith('.map')).length,
    passwordFile: TARGET.passwordFile,
  };
}

async function scanLocal() {
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) files.push(full); // シンボリックリンクなどは送らない
    }
  };
  await walk(BUILD);
  return mapLimit(files, 8, async (full) => {
    const path = relative(BUILD, full).split(sep).join('/');
    if (!isSafeRelativePath(path)) throw new Stop(`送れないファイル名です: ${path}`);
    return { path, full, ...(await sha256OfStream(createReadStream(full))) };
  });
}

/** 未コミットのコードの変更があれば知らせる（止めはしない） */
function warnIfUncommitted() {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return;
  const count = r.stdout.split('\n').filter(Boolean).length;
  if (count) console.log(`\n※ commit していないコードの変更が ${count} 件あります。手元の内容のまま公開します。`);
}

// ───────────────────────────── パスワード保護の確認 ─────────────────────────────

/** ログインせずに公開 URL を開いて、パスワードを求められるかを確かめる */
async function checkProtection() {
  try {
    const res = await fetch(TARGET.publicUrl, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    return describeProtection(res.status);
  } catch (e) {
    return { protected: false, message: `公開 URL に接続できませんでした（${e.cause?.code ?? e.message}）`, unreachable: true };
  }
}

// ───────────────────────────── 接続 ─────────────────────────────

function connect(username, userPassword) {
  return new Promise((ok, ng) => {
    const conn = new Client();
    let rounds = 0;
    let presented = '';
    conn.on('keyboard-interactive', async (_name, instructions, _lang, prompts, finish) => {
      // 1 回目は、パスワードを求める欄にだけ入力済みのパスワードを使う。それ以外（ワンタイムパスワードなど）は画面で尋ねる。
      // 2 回目以降（パスワードが違ったときなど）は、同じパスワードを何度も送らずに、画面で尋ねる。
      rounds++;
      try {
        if (instructions) console.log(instructions);
        const answers = [];
        for (const p of prompts) {
          if (rounds === 1 && /password|パスワード/i.test(p.prompt)) answers.push(userPassword);
          else
            answers.push(
              p.echo ? await input({ message: p.prompt.trim() }) : await password({ message: p.prompt.trim(), mask: '*' }),
            );
        }
        finish(answers);
      } catch (e) {
        conn.end();
        ng(e);
      }
    });
    conn.once('ready', () => ok(conn));
    // 接続後の切断なども受け取る（受け取らないと、プログラムが異常終了する）。接続前なら失敗として返す
    conn.on('error', (e) =>
      ng(
        presented && !TARGET.hostKeys.includes(presented)
          ? new Stop(
              `サーバの鍵が登録されているものと違うため、接続を切りました（パスワードは送っていません）。\n` +
                `  受け取った鍵: ${presented}\n` +
                `  サーバの入れ替えなどで鍵が変わった可能性があります。情報基盤センターの案内で正しいか確かめてから、\n` +
                `  scripts/deploy-kobe.mjs の hostKeys を書き換えてください。`,
            )
          : e,
      ),
    );
    conn.connect({
      host: TARGET.host,
      port: TARGET.port,
      username,
      password: userPassword,
      tryKeyboard: true,
      readyTimeout: 20_000,
      keepaliveInterval: 10_000,
      // 認証（パスワードを送る）より前に呼ばれる
      hostVerifier: (key) => {
        presented = fingerprint(key);
        return TARGET.hostKeys.includes(presented);
      },
    });
  });
}

function sftpApi(sftp) {
  return {
    readdir: promisify(sftp, 'readdir'),
    stat: promisify(sftp, 'stat'),
    mkdir: promisify(sftp, 'mkdir'),
    unlink: promisify(sftp, 'unlink'),
    rmdir: promisify(sftp, 'rmdir'),
    chmod: promisify(sftp, 'chmod'),
    rename: promisify(sftp, 'rename'),
    fastPut: promisify(sftp, 'fastPut'),
    writeFile: promisify(sftp, 'writeFile'),
    readFile: promisify(sftp, 'readFile'),
    /** 置き換え（OpenSSH の posix-rename。既存のファイルがあっても一度に置き換わる） */
    replace: (from, to) =>
      new Promise((ok, ng) =>
        sftp.ext_openssh_rename(from, to, (err) => {
          if (!err) return ok();
          // 拡張がないサーバでは、消してから名前を変える（一瞬だけファイルがなくなる）
          sftp.unlink(to, () => sftp.rename(from, to, (e2) => (e2 ? ng(e2) : ok())));
        }),
      ),
    hash: (path) => sha256OfStream(sftp.createReadStream(path)),
  };
}

/** SFTP の「ファイルがない」 */
const isNoSuchFile = (e) => e?.code === 2;

/** basketball/ の中だけを調べる。まだなければ空 */
async function scanRemote(fs) {
  const files = [];
  const dirs = new Set();
  const walk = async (rel) => {
    const list = await fs.readdir(rel ? `${TARGET.remoteRoot}/${rel}` : TARGET.remoteRoot);
    for (const item of list) {
      if (item.filename === '.' || item.filename === '..') continue;
      const path = rel ? `${rel}/${item.filename}` : item.filename;
      if (item.attrs.isDirectory()) {
        dirs.add(path);
        await walk(path);
      } else if (item.attrs.isFile()) files.push({ path, size: item.attrs.size });
    }
  };
  try {
    await walk('');
    return { exists: true, files, dirs };
  } catch (e) {
    if (isNoSuchFile(e) && files.length === 0) return { exists: false, files: [], dirs };
    throw e;
  }
}

const remotePath = (path) => `${TARGET.remoteRoot}/${path}`;

// ───────────────────────────── 本体 ─────────────────────────────

async function main() {
  console.log(`\n${dryRun ? '公開の下見（サーバは変更しません）' : '大学のサーバに公開します'}`);
  console.log(`  送り元: ${BUILD}`);
  console.log(`  送り先: ${TARGET.host}:${TARGET.remoteRoot}`);
  console.log(`  公開 URL: ${TARGET.publicUrl}`);

  warnIfUncommitted();
  if (!opts['no-build']) buildForProduction();

  console.log('\n▶ frontend/build を調べています');
  const local = await scanLocal();
  const errors = checkBuildForPublish(await inspectBuild(local));
  if (errors.length) throw new Stop(`公開できないビルドです:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  console.log(`  ${local.length} ファイル（パスワード保護の設定あり）`);

  if (!process.stdin.isTTY) throw new Stop('ログイン ID とパスワードを入力するため、端末（ターミナル）から実行してください');
  const username = await input({
    message: '神戸大学のログイン ID:',
    default: process.env.KOBE_DEPLOY_USER,
    validate: (v) => v.trim() !== '' || '入力してください',
  });
  const userPassword = await password({ message: 'パスワード:', mask: '*' });

  console.log('\n▶ 接続しています');
  const conn = await connect(username.trim(), userPassword);
  try {
    const fs = sftpApi(await promisify(conn, 'sftp')());
    console.log('  接続しました（サーバの鍵を確認済み）');

    // パスワードファイルがなければ、パスワード保護が動かない（サーバのエラーになる）
    try {
      await fs.stat(TARGET.passwordFile);
    } catch (e) {
      if (isNoSuchFile(e))
        throw new Stop(
          `パスワードファイル ${TARGET.passwordFile} がありません。DEPLOY.md の「初回の設定」の手順で作ってから、もう一度実行してください`,
        );
      console.log(`  ※ パスワードファイルを確認できませんでした（${e.message}）。公開の途中で、パスワード保護が効いているかを確かめます`);
    }

    console.log('\n▶ サーバのファイルを調べています');
    const remote = await scanRemote(fs);
    let manifest = null;
    if (!opts.verify && remote.files.some((f) => f.path === MANIFEST_NAME))
      manifest = parseManifest((await fs.readFile(remotePath(MANIFEST_NAME))).toString('utf8'));
    console.log(
      remote.exists
        ? `  ${remote.files.length} ファイル${manifest ? '（前回の公開の一覧あり）' : ''}`
        : '  basketball/ はまだありません（初めての公開）',
    );

    const entries = classify(local, remote.files, manifest, { verify: opts.verify });
    const toCheck = entries.filter((e) => e.status === 'check');
    if (toCheck.length) {
      console.log(`  ${toCheck.length} ファイルは中身を読んで比べます`);
      const localMap = new Map(local.map((l) => [l.path, l]));
      await mapLimit(toCheck, PARALLEL, async (e) => {
        const { sha256 } = await fs.hash(remotePath(e.path));
        Object.assign(e, sha256 === localMap.get(e.path).sha256 ? { status: 'same' } : { status: 'upload', reason: '内容が変更' });
      });
    }

    const uploads = entries.filter((e) => e.status === 'upload');
    const remoteOnly = entries.filter((e) => e.status === 'remote-only');
    const deletable = remoteOnly.filter((e) => !e.protected);
    const temps = remote.files.filter((f) => isTempFile(f.path));

    console.log(`\n送るファイル: ${uploads.length} 件`);
    listLines(
      uploads.map((e) => `${e.path}（${e.reason}）`),
      dryRun ? Infinity : 40,
    );
    console.log(`変更なし: ${entries.filter((e) => e.status === 'same').length} 件`);
    if (remoteOnly.length) {
      console.log(`サーバにだけあるファイル: ${remoteOnly.length} 件${opts.prune ? '' : '（消しません。消すときは --prune）'}`);
      listLines(remoteOnly.map((e) => `${e.path}${e.protected ? '（隠しファイル。消しません）' : ''}`));
    }

    if (dryRun) {
      if (remote.exists) {
        const protection = await checkProtection();
        console.log(`\nパスワード保護: ${protection.protected ? '効いています' : '確認できません'}（${protection.message}）`);
      }
      console.log('\n下見だけなので、サーバは変更していません。');
      return;
    }
    if (!uploads.length && !(opts.prune && deletable.length)) {
      console.log('\nサーバはすでに最新です。');
      return;
    }

    const answer = await input({ message: `\n本番に反映するときだけ DEPLOY と入力してください:` });
    if (answer.trim() !== 'DEPLOY') throw new Stop('取りやめました（サーバは変更していません）');

    if (!remote.exists) await fs.mkdir(TARGET.remoteRoot, { mode: DIR_MODE });
    // 前回の失敗で残った一時ファイルを片付ける
    await mapLimit(temps, PARALLEL, (f) => fs.unlink(remotePath(f.path)).catch(() => {}));

    const uploadPaths = uploads.map((e) => e.path);
    for (const dir of directoriesToCreate(uploadPaths, remote.dirs)) await fs.mkdir(remotePath(dir), { mode: DIR_MODE });

    const localMap = new Map(local.map((l) => [l.path, l]));
    const token = randomBytes(4).toString('hex');
    let done = 0;
    const send = async (path) => {
      const tmp = remotePath(tempPathFor(path, token));
      try {
        await fs.fastPut(localMap.get(path).full, tmp, { mode: FILE_MODE });
        await fs.chmod(tmp, FILE_MODE); // サーバの umask に関係なく、同じ権限にする
        await fs.replace(tmp, remotePath(path));
      } catch (e) {
        await fs.unlink(tmp).catch(() => {});
        throw new Error(`${path} を送れませんでした: ${e.message}`, { cause: e });
      }
      done++;
      process.stdout.write(`\r  ${done}/${uploadPaths.length}`);
    };

    // 1. パスワード保護を置いて、効いていることを確かめる（確かめられなければ、画面は送らない）
    const [htaccess, assets, pages] = uploadOrder(uploadPaths);
    if (htaccess.length) {
      console.log('\n▶ パスワード保護（.htaccess）を置いています');
      await mapLimit(htaccess, 1, send);
      console.log('');
    }
    console.log('\n▶ パスワード保護が効いているか確かめています');
    const protection = await checkProtection();
    if (!protection.protected) {
      if (!protection.unreachable)
        throw new Stop(`パスワード保護が効いていないため、画面は送りませんでした。\n  ${protection.message}`);
      console.log(`  ${protection.message}`);
      const goOn = await confirm({
        message: 'パスワード保護を確かめられませんでした。ブラウザでパスワードを求められることを確かめてありますか？',
        default: false,
      });
      if (!goOn) throw new Stop('取りやめました（画面は送っていません）');
    } else console.log(`  ${protection.message}`);

    // 2. 画面の部品 → ページの順に送る
    if (assets.length || pages.length) {
      console.log('\n▶ 送っています（画面の部品 → ページの順）');
      await mapLimit(assets, PARALLEL, send);
      await mapLimit(pages, PARALLEL, send);
      console.log('');
    }

    // 次回、中身を読まずに比べられるよう、今の一覧を置く
    const tmpManifest = remotePath(tempPathFor(MANIFEST_NAME, token));
    await fs.writeFile(tmpManifest, manifestJson(local, new Date().toISOString()), { mode: FILE_MODE });
    await fs.replace(tmpManifest, remotePath(MANIFEST_NAME));

    if (opts.prune && deletable.length) {
      console.log(`\nサーバにだけあるファイル ${deletable.length} 件を消します:`);
      listLines(
        deletable.map((e) => e.path),
        Infinity,
      );
      const ok = await confirm({ message: 'これらのファイルを消しますか？', default: false });
      if (ok) {
        await mapLimit(deletable, PARALLEL, (e) => fs.unlink(remotePath(e.path)));
        // 消したファイルがあったフォルダのうち、空になったものを深い順に消す（中身が残っていれば失敗して、そのまま残る）
        const dirs = new Set();
        for (const e of deletable) {
          const parts = e.path.split('/').slice(0, -1);
          for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
        }
        for (const d of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length))
          await fs.rmdir(remotePath(d)).catch(() => {});
        console.log('  消しました');
      } else console.log('  消すのは取りやめました');
    }

    console.log(`\n公開しました（${uploadPaths.length} ファイル）。${TARGET.publicUrl} を確認してください。`);
  } finally {
    conn.end();
  }
}

try {
  await main();
} catch (e) {
  if (e?.name === 'ExitPromptError') {
    console.log('\n取りやめました。');
  } else {
    console.error(`\n${e instanceof Stop ? e.message : `失敗しました: ${e?.message ?? e}`}`);
    process.exitCode = 1;
  }
}
