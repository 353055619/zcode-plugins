/** 工具层结果与 MCP 协议之间的转换。不依赖进程和传输，方便单独测试。 */
import type { Payload } from "./service.ts";
import { z } from "zod";

/** 把工具层的统一返回转成 MCP 结果：失败用 isError，并保留结构化错误供界面展示。 */
export function toResult(payload: Payload) {
  if (payload.ok) {
    // 结构化数据给面板页面用；文本只放一句摘要，避免同一份数据传两遍。
    const data = payload.data;
    const change = data.change as { summary?: string; revision?: number } | undefined;
    const text = change
      ? `${change.summary ?? "已保存"}（修订 ${change.revision}）`
      : "token" in data
        ? "预览已生成，请在面板里确认后再写入"
        : "完成";
    return { structuredContent: data, content: [{ type: "text" as const, text }] };
  }
  const { code, message, detail } = payload.error;
  return {
    isError: true,
    structuredContent: { error: { code, message, detail } },
    content: [{ type: "text" as const, text: `[${code}] ${message}` }],
  };
}

/**
 * 向协议层只声明参数有哪些字段，长度、范围等约束留给工具层检查：
 * 这样不合法的参数会得到工具层给的中文说明，而不是协议层的校验报错。
 */
export function publicSchemaOf(schema: z.ZodType): z.ZodObject<Record<string, z.ZodUnknown>> {
  const shape = schema instanceof z.ZodObject ? (schema.shape as Record<string, z.ZodType>) : {};
  // 原来可以省略的字段（接得住 undefined）在这里也保持可省略
  const loose = Object.entries(shape).map(([key, field]) => [key, field.safeParse(undefined).success ? z.unknown().optional() : z.unknown()]);
  return z.object(Object.fromEntries(loose));
}
