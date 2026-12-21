//! Embedded Quantum web interface.
//!
//! The single-page search experience is compiled into the API binary so a deployed
//! `qntm serve` (or `crawl --listen`) needs no separate static asset pipeline. All
//! assets are same-origin and served under a strict CSP; fonts are self-hosted under
//! the SIL Open Font License (see `web/fonts/OFL-*.txt`).

use axum::body::Body;
use axum::extract::Path;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};

const INDEX_HTML: &str = include_str!("../web/index.html");
const CSP: &str = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";

const ROBOTS_TXT: &str = "User-agent: *\nAllow: /\n";

fn html_response() -> Response {
    let mut response = Response::new(Body::from(INDEX_HTML));
    *response.status_mut() = StatusCode::OK;
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    headers.insert("content-security-policy", HeaderValue::from_static(CSP));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    headers.insert("permissions-policy", HeaderValue::from_static("camera=(), microphone=(), geolocation=()"));
    response
}

/// `GET /` — the Quantum search interface.
pub async fn index() -> Response {
    html_response()
}

fn static_response(bytes: &'static [u8], content_type: &'static str, cache: &'static str) -> Response {
    let mut response = Response::new(Body::from(bytes));
    *response.status_mut() = StatusCode::OK;
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    response
}

/// `GET /assets/{file}` — allowlisted embedded CSS, JS, fonts and images.
pub async fn asset(Path(file): Path<String>) -> Response {
    let cache = "public, max-age=86400";
    match file.as_str() {
        "styles.css" => static_response(include_bytes!("../web/styles.css"), "text/css; charset=utf-8", cache),
        "app.js" => static_response(include_bytes!("../web/app.js"), "text/javascript; charset=utf-8", cache),
        "theme.js" => static_response(include_bytes!("../web/theme.js"), "text/javascript; charset=utf-8", cache),
        "instrument-serif.woff2" => {
            static_response(include_bytes!("../web/fonts/instrument-serif.woff2"), "font/woff2", cache)
        }
        "instrument-serif-italic.woff2" => {
            static_response(include_bytes!("../web/fonts/instrument-serif-italic.woff2"), "font/woff2", cache)
        }
        "manrope.woff2" => static_response(include_bytes!("../web/fonts/manrope.woff2"), "font/woff2", cache),
        "jetbrains-mono.woff2" => {
            static_response(include_bytes!("../web/fonts/jetbrains-mono.woff2"), "font/woff2", cache)
        }
        "og-card.png" => static_response(include_bytes!("../web/og-card.png"), "image/png", cache),
        "apple-touch-icon.png" => static_response(include_bytes!("../web/apple-touch-icon.png"), "image/png", cache),
        _ => (StatusCode::NOT_FOUND, "asset not found").into_response(),
    }
}

/// `GET /favicon.svg`
pub async fn favicon_svg() -> Response {
    static_response(include_bytes!("../web/favicon.svg"), "image/svg+xml", "public, max-age=86400")
}

/// `GET /favicon.ico`
pub async fn favicon_ico() -> Response {
    static_response(include_bytes!("../web/favicon.ico"), "image/x-icon", "public, max-age=86400")
}

/// `GET /site.webmanifest`
pub async fn manifest() -> Response {
    static_response(include_bytes!("../web/site.webmanifest"), "application/manifest+json", "public, max-age=3600")
}

/// `GET /robots.txt`
pub async fn robots() -> Response {
    static_response(ROBOTS_TXT.as_bytes(), "text/plain; charset=utf-8", "public, max-age=3600")
}
