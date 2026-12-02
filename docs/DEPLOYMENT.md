# OpenEdit — Static Deployment & Security Headers Guide

OpenEdit compiles to a purely static bundle in `dist/openedit/browser/` with zero backend requirements.

## Required Host Rules
1. **SPA Route Fallback**: All non-asset routes (`/pdf`, `/docx`, `/pptx`, `/privacy`, `/help`) must rewrite to `/index.html` with HTTP 200. Missing files with extensions (`.js`, `.mjs`, `.wasm`, `.bcmap`) must return 404 rather than HTML.
2. **Service Worker Cache Control**:
   - Serve `/index.html`, `/ngsw.json`, and `/ngsw-worker.js` with `Cache-Control: no-cache`.
   - Serve hashed bundles (`main-*.js`, `chunk-*.js`, `styles-*.css`) with `Cache-Control: public, max-age=31536000, immutable`.
3. **MIME Types**: Ensure `.mjs` is served as `application/javascript`, `.wasm` as `application/wasm`, and `.webmanifest` as `application/manifest+json`.
4. **HTTPS**: Service Workers, Clipboard API, and File System Access API require HTTPS (or `http://localhost` / `http://127.0.0.1`).

## Recommended HTTP Security Headers
```http
Content-Security-Policy: default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
```

## Example Static Hosting Configs

### Nginx
```nginx
location / {
  try_files $uri $uri/ /index.html;
}
location ~* (ngsw-worker\.js|ngsw\.json|index\.html)$ {
  add_header Cache-Control "no-cache";
}
```

### Netlify (`_redirects` & `_headers`)
```text
/* /index.html 200
```

### Cloudflare Pages / Vercel
Configure SPA fallback rewrite to `/index.html` and copy the security headers above into `_headers` or `vercel.json`.
