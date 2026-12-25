package com.godw.atlas.core;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<ApiResult<Void>> api(ApiException e, HttpServletRequest req) {
        String rid = RequestIds.existing(req);
        return ResponseEntity.status(e.status()).body(ApiResult.err(e.code(), e.getMessage(), rid));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MissingServletRequestParameterException.class,
            MethodArgumentTypeMismatchException.class, IllegalArgumentException.class})
    public ResponseEntity<ApiResult<Void>> badRequest(Exception e, HttpServletRequest req) {
        return ResponseEntity.status(400).body(ApiResult.err("BAD_REQUEST", "请求参数不正确：" + rootMessage(e), RequestIds.existing(req)));
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiResult<Void>> notFound(Exception e, HttpServletRequest req) {
        return ResponseEntity.status(404).body(ApiResult.err("NOT_FOUND", "接口不存在", RequestIds.existing(req)));
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiResult<Void>> methodNotAllowed(Exception e, HttpServletRequest req) {
        return ResponseEntity.status(405).body(ApiResult.err("METHOD_NOT_ALLOWED", "该接口不支持此请求方式", RequestIds.existing(req)));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResult<Void>> other(Exception e, HttpServletRequest req) {
        log.error("未处理异常", e);
        return ResponseEntity.status(500).body(ApiResult.err("INTERNAL_ERROR", "服务内部错误，请携带请求 ID 排查", RequestIds.existing(req)));
    }

    private static String rootMessage(Throwable e) {
        Throwable t = e;
        while (t.getCause() != null && t.getCause() != t) t = t.getCause();
        String m = t.getMessage();
        return m == null ? "" : m.lines().findFirst().orElse("");
    }

    /** 供拦截器直接写出错误响应。 */
    public static void writeError(HttpServletResponse resp, int status, String code, String message, String requestId) {
        try {
            resp.setStatus(status);
            resp.setContentType("application/json;charset=UTF-8");
            resp.getWriter().write(Json.str(ApiResult.err(code, message, requestId)));
        } catch (Exception ignored) {
            // 响应已提交时无法再写
        }
    }
}
