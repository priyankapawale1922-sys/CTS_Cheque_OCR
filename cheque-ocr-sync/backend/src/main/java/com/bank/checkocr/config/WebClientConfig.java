package com.bank.checkocr.config;

import io.netty.channel.ChannelOption;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.netty.http.client.HttpClient;
import reactor.netty.resources.ConnectionProvider;

import java.time.Duration;

@Configuration
public class WebClientConfig {

    @Value("${ocr.service.base-url:http://localhost:8000}")
    private String ocrServiceBaseUrl;

    @Bean
    public WebClient ocrServiceWebClient() {
        ConnectionProvider provider = ConnectionProvider.builder("ocr-pool").maxConnections(50).build();
        HttpClient httpClient = HttpClient.create(provider)
                .option(ChannelOption.CONNECT_TIMEOUT_MILLIS, 10_000)
                .responseTimeout(Duration.ofMinutes(2));

        return WebClient.builder()
                .baseUrl(ocrServiceBaseUrl)
                .clientConnector(new ReactorClientHttpConnector(httpClient))
                // 5 MB was sized for JSON only. Rendered cheque PNGs from
                // /render/page go through this same client and are larger.
                .codecs(c -> c.defaultCodecs().maxInMemorySize(32 * 1024 * 1024))
                .build();
    }
}
