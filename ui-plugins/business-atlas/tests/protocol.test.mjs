import assert from "node:assert/strict";
import { test } from "node:test";

import { publicSchemaOf, toResult } from "../src/server/protocol.ts";
import { z } from "zod";
import { TOOLS } from "../src/server/service.ts";

test("工具结果：成功时给结构化数据和一句摘要，失败时标记错误并保留错误码", () => {
  const saved = toResult({ ok: true, data: { change: { summary: "新建领域", revision: 3 }, state: { modules: [1, 2, 3] } } });
  assert.equal(saved.isError, undefined);
  assert.deepEqual(saved.structuredContent.change.revision, 3);
  assert.equal(saved.content[0].text, "新建领域（修订 3）");
  assert.equal(toResult({ ok: true, data: { token: "abc" } }).content[0].text, "预览已生成，请在面板里确认后再写入");
  assert.equal(toResult({ ok: true, data: {} }).content[0].text, "完成");

  const failed = toResult({ ok: false, error: { code: "revision_conflict", message: "内容已在别处更新", detail: { expected: 4, found: 3 } } });
  assert.equal(failed.isError, true);
  assert.equal(failed.structuredContent.error.code, "revision_conflict");
  assert.deepEqual(failed.structuredContent.error.detail, { expected: 4, found: 3 });
  assert.equal(failed.content[0].text, "[revision_conflict] 内容已在别处更新");
  // 结构化内容必须是对象（协议要求）
  for (const payload of [{ ok: true, data: {} }, { ok: false, error: { code: "x", message: "" } }]) {
    const result = toResult(payload);
    assert.equal(typeof result.structuredContent, "object");
  }
});

test("协议层只声明字段名：约束留给工具层，报错才是给人看的", () => {
  for (const tool of TOOLS) {
    const loose = publicSchemaOf(tool.schema);
    const keys = Object.keys(tool.schema.shape);
    assert.deepEqual(Object.keys(loose.shape).sort(), [...keys].sort(), tool.name);
    const junk = Object.fromEntries(keys.map((key) => [key, null]));
    // 字段名对但值不合法时，协议层放行，由工具层拦下来
    assert.equal(loose.safeParse(junk).success, true, tool.name);
    assert.equal(tool.schema.safeParse(junk).success, keys.length === 0, `${tool.name} 的工具层会拦住不合法的值`);
  }
  const commit = TOOLS.find((t) => t.name === "commit");
  assert.equal(publicSchemaOf(commit.schema).safeParse({ baseRevision: "不是数字", summary: 1, op: "随便" }).success, true);
  assert.equal(commit.schema.safeParse({ baseRevision: "不是数字", summary: 1, op: "随便" }).success, false);
  assert.equal(publicSchemaOf(commit.schema).safeParse({}).success, false, "必填字段仍然必填");
  // 原本可以省略的字段照样可以省略
  const create = TOOLS.find((t) => t.name === "system_create");
  assert.equal(create.schema.safeParse({ directory: "/x" }).success, true);
  assert.equal(publicSchemaOf(create.schema).safeParse({ directory: "/x" }).success, true);
  assert.equal(publicSchemaOf(create.schema).safeParse({ name: "只有名字" }).success, false, "directory 仍然必填");
  assert.deepEqual(z.toJSONSchema(publicSchemaOf(create.schema)).required, ["directory"], "对宿主声明的必填项不变");
});
