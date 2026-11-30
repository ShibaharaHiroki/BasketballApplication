/**
 * Google ドライブからファイルを選んで受け取る。サーバーは使わず、ブラウザが Google と直接やり取りする。
 *
 *   ログイン      Google Identity Services（アクセストークンだけを受け取り、ブラウザのメモリにだけ持つ）
 *   ファイル選択  Google Picker
 *   ダウンロード  Drive API v3
 *
 * 権限は drive.file（利用者が Picker で選んだファイルだけを読める）。ドライブ全体は読まない。
 * 設定値は frontend/.env の REACT_APP_GOOGLE_*（DEPLOY.md の「Google ドライブから読み込む」）。
 */
const CLIENT_ID = process.env.REACT_APP_GOOGLE_CLIENT_ID ?? '';
const API_KEY = process.env.REACT_APP_GOOGLE_API_KEY ?? '';
const APP_ID = process.env.REACT_APP_GOOGLE_APP_ID ?? '';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GSI_SCRIPT = 'https://accounts.google.com/gsi/client';
const GAPI_SCRIPT = 'https://apis.google.com/js/api.js';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

const SHEETS_MIME = 'application/vnd.google-apps.spreadsheet';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PICKABLE_MIME_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'application/vnd.ms-excel',
  XLSX_MIME,
  'application/vnd.ms-excel.sheet.macroEnabled.12',
  SHEETS_MIME,
];

export const isDriveConfigured = () => Boolean(CLIENT_ID && API_KEY && APP_ID);

const scriptLoads = new Map();
const loadScript = (src) => {
  if (!scriptLoads.has(src)) {
    scriptLoads.set(
      src,
      new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => {
          scriptLoads.delete(src);
          reject(new Error('Google の部品を読み込めませんでした。ネットワークを確認してください'));
        };
        document.head.appendChild(script);
      })
    );
  }
  return scriptLoads.get(src);
};

/**
 * Google の部品を先に読み込んでおく。ログインのポップアップはクリックの直後に開かないと
 * ブラウザに止められるので、ボタンを押す前に済ませる。
 */
export const preloadDrive = async () => {
  await Promise.all([loadScript(GSI_SCRIPT), loadScript(GAPI_SCRIPT)]);
  await new Promise((resolve, reject) =>
    window.gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('Google Picker を読み込めませんでした')) })
  );
};

let accessToken = null;
let tokenExpiresAt = 0;

/** Google にログインして、アクセストークンを受け取る。有効なものがあれば使い回す。 */
const requestAccessToken = () => {
  if (accessToken && Date.now() < tokenExpiresAt) return Promise.resolve(accessToken);
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (res) => {
        if (res.error) {
          reject(new Error(`Google へのログインに失敗しました（${res.error}）`));
          return;
        }
        accessToken = res.access_token;
        // 期限の少し前に取り直す
        tokenExpiresAt = Date.now() + (Number(res.expires_in) - 60) * 1000;
        resolve(accessToken);
      },
      error_callback: (err) => {
        reject(
          new Error(
            err?.type === 'popup_closed'
              ? 'Google のログイン画面が閉じられました'
              : 'Google のログイン画面を開けませんでした。ポップアップのブロックを解除してください'
          )
        );
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
};

/** Picker でファイルを選ぶ。キャンセルしたら空の配列。 */
const pickFiles = (token) =>
  new Promise((resolve) => {
    const { picker } = window.google;
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes(PICKABLE_MIME_TYPES.join(',')).setIncludeFolders(true);
    new picker.PickerBuilder()
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(API_KEY)
      .setAppId(APP_ID)
      .setLocale('ja')
      .setTitle('試合データを選んでください（CSV / Excel / スプレッドシート）')
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          resolve(data.docs.map((d) => ({ id: d.id, name: d.name, mimeType: d.mimeType, sizeBytes: Number(d.sizeBytes ?? 0) })));
        } else if (data.action === picker.Action.CANCEL) {
          resolve([]);
        }
      })
      .build()
      .setVisible(true);
  });

/** 1 ファイルを受け取る。スプレッドシートは Excel 形式に変換して受け取る（最初のシートを使う）。 */
const downloadFile = async (token, file) => {
  if (file.sizeBytes > MAX_FILE_BYTES) {
    throw new Error(`${file.name}: ファイルが大きすぎます（上限 ${MAX_FILE_BYTES / 1024 / 1024} MB）`);
  }
  const isSheet = file.mimeType === SHEETS_MIME;
  const url = isSheet
    ? `${DRIVE_FILES_URL}/${encodeURIComponent(file.id)}/export?mimeType=${encodeURIComponent(XLSX_MIME)}`
    : `${DRIVE_FILES_URL}/${encodeURIComponent(file.id)}?alt=media`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    accessToken = null;
    throw new Error('Google のログインが切れました。もう一度お試しください');
  }
  if (!res.ok) throw new Error(`${file.name}: Google ドライブから受け取れませんでした（${res.status}）`);
  return { name: isSheet ? `${file.name}.xlsx` : file.name, bytes: new Uint8Array(await res.arrayBuffer()) };
};

/**
 * ログイン → ファイル選択 → ダウンロードをまとめて行う。[{ name, bytes }] を返す。キャンセルしたら空の配列。
 * ボタンのクリックから直接呼ぶこと（ログインのポップアップがブロックされないように）。
 */
export const chooseFilesFromDrive = async () => {
  const token = await requestAccessToken();
  const picked = await pickFiles(token);
  const files = [];
  for (const file of picked) files.push(await downloadFile(token, file));
  return files;
};
