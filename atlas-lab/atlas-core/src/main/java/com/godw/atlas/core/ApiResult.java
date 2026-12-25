package com.godw.atlas.core;

/** 所有接口统一的响应结构。requestId 与网关记录的请求 ID 一致，可用于追踪。 */
public record ApiResult<T>(boolean ok, String code, String message, T data, String requestId) {
    public static <T> ApiResult<T> ok(T data, String requestId) {
        return new ApiResult<>(true, "OK", null, data, requestId);
    }

    public static <T> ApiResult<T> err(String code, String message, String requestId) {
        return new ApiResult<>(false, code, message, null, requestId);
    }
}
