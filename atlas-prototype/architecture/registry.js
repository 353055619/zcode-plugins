export const platforms = ["API Gateway", "API Mall"];
export const types = ["人机接口", "机器接口"];
export const methods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];
export const uniqueKey = (row) =>
  JSON.stringify([row.platform, row.provider, row.type, row.method, row.path]);
export function normalize(row) {
  const clean = {};
  for (const k of [
    "name",
    "platform",
    "provider",
    "type",
    "method",
    "path",
    "yaml",
  ]) {
    const value = row?.[k] ?? "";
    if (typeof value !== "string") throw Error(k + " 必须为文本");
    clean[k] = k === "yaml" ? value : value.trim();
  }
  if (!clean.name || !clean.provider)
    throw Error("请填写接口名称和提供方 API ID");
  if (
    !platforms.includes(clean.platform) ||
    !types.includes(clean.type) ||
    !methods.includes(clean.method)
  )
    throw Error("发布平台、调用类型或请求方法无效");
  if (!/^(?:\/(?!\/)|https?:\/\/[^/\s]+)\S*$/i.test(clean.path))
    throw Error("请输入以 / 开头的路径或完整 HTTP(S) 地址");
  if (!clean.path.startsWith("/")) {
    let url;
    try {
      url = new URL(clean.path);
    } catch {
      throw Error("接口地址格式错误");
    }
    if (url.username || url.password) throw Error("接口地址不能包含凭据");
  }
  return clean;
}
export function prepareImport(input, env, items) {
  const data = Array.isArray(input) ? input : input?.items;
  if (input.env && input.env !== env)
    throw Error("文件属于 " + input.env + "，请先切换环境");
  if (!Array.isArray(data) || !data.length)
    throw Error("请选择包含接口记录的 JSON 数组或导出文件");
  const seen = new Set(items.map(uniqueKey));
  let skipped = 0;
  const rows = [];
  for (const [i, value] of data.entries()) {
    try {
      const row = normalize(value);
      const key = uniqueKey(row);
      if (seen.has(key)) {
        skipped++;
        continue;
      }
      seen.add(key);
      rows.push(row);
    } catch (e) {
      throw Error("第 " + (i + 1) + " 条 · " + e.message);
    }
  }
  return { rows, skipped };
}
let db;
function transaction(env, changes) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("interfaces", changes ? "readwrite" : "readonly");
    const store = tx.objectStore("interfaces");
    let read;
    if (changes) {
      for (const item of changes) store.put({ ...item, env });
    } else read = store.index("env").getAll(env);
    tx.oncomplete = () => resolve(read?.result);
    tx.onabort = () => reject(tx.error || Error("存储失败"));
  });
}
export async function storeRows(env, changes) {
  if (!db)
    db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("atlas-api-registry", 1);
      req.onupgradeneeded = () =>
        req.result
          .createObjectStore("interfaces", { keyPath: ["env", "id"] })
          .createIndex("env", "env");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return transaction(env, changes);
}
