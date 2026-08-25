package com.bank.checkocr.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Only needed while the React app runs on Vite's dev server (:5173) and the
 * API on :8080 — two origins, so the browser demands CORS.
 *
 * In production the built React app is copied into src/main/resources/static
 * and served BY this same Spring app, which makes it same-origin and makes
 * this class do nothing. That is the intended end state; this exists so
 * `npm run dev` with hot reload works against a live backend.
 *
 * The allowed origins are a property, not a hardcoded list, so the dev port
 * can change without a recompile — and so nobody is tempted to ship "*".
 * allowCredentials is deliberately left off: the API carries no cookies or
 * auth today, and turning it on would forbid the wildcard patterns below.
 */
@Configuration
public class WebCorsConfig implements WebMvcConfigurer {

    @Value("${cts.ui.allowed-origins:http://localhost:5173,http://127.0.0.1:5173}")
    private String[] allowedOrigins;

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                // The NDJSON stream is read with fetch(); no custom response
                // headers are needed by the client, so nothing is exposed.
                .maxAge(3600);
    }
}
