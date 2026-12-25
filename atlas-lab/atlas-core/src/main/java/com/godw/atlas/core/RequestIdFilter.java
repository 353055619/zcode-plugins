package com.godw.atlas.core;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;

/** 每个进入服务的请求都有请求 ID：沿用上游的，没有就生成，并在响应头里带回。 */
public class RequestIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse resp, FilterChain chain) throws ServletException, IOException {
        String id = RequestIds.ensure(req);
        resp.setHeader(RequestIds.HEADER, id);
        chain.doFilter(new WithHeader(req, id), resp);
    }

    private static final class WithHeader extends HttpServletRequestWrapper {
        private final String id;

        WithHeader(HttpServletRequest req, String id) {
            super(req);
            this.id = id;
        }

        @Override
        public String getHeader(String name) {
            if (RequestIds.HEADER.equalsIgnoreCase(name)) return id;
            return super.getHeader(name);
        }

        @Override
        public Enumeration<String> getHeaders(String name) {
            if (RequestIds.HEADER.equalsIgnoreCase(name)) return Collections.enumeration(List.of(id));
            return super.getHeaders(name);
        }

        @Override
        public Enumeration<String> getHeaderNames() {
            List<String> names = new ArrayList<>(Collections.list(super.getHeaderNames()));
            if (names.stream().noneMatch(n -> n.equalsIgnoreCase(RequestIds.HEADER))) names.add(RequestIds.HEADER);
            return Collections.enumeration(names);
        }
    }
}
