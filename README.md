# qty-scanner-pwa

Qty Scanner is an installable PWA for reading handwritten production-book Qty columns with Gemini and adding the parsed quantities into a running total.

## Gemini model contract

- The app uses the Gemini REST endpoint `v1beta/models/gemini-flash-latest:generateContent`.
- `gemini-flash-latest` is the only supported runtime model value. It is intentionally an alias, so Google can move the underlying Flash model version without an app release.
- The app does not query the Models API at runtime and does not fall back to older pinned models. Those choices avoid an extra authenticated request and prevent alias, payload, quota, or parsing failures from being hidden by a fallback.

## Stored settings migration

The browser keeps settings in local storage. During startup, settings open/save, and every scan request, `qs_model` is normalized to `gemini-flash-latest`. Missing values, old Gemini 2.0/2.5 values, the invalid `gemini-3.1-flash-lite` value, and any unknown stale value are overwritten with the supported alias.

## Quota and error handling

Gemini requests are retried only for HTTP 429. A 429 response waits 15 seconds and is tried one more time, for two total attempts. If quota is still exhausted, the app surfaces the final API message and asks the user to wait for quota reset; it does not switch models.

Other HTTP failures are not retried. Authentication failures, invalid requests, malformed HTTP JSON, missing candidate text, malformed candidate JSON, and invalid quantity arrays each keep distinct user-facing failure states.

## Local validation

Run the same checks used for this repository gate:

```sh
node --check gemini-client.js && node --check sw.js && node -e "const fs=require('fs'); const match=fs.readFileSync('index.html','utf8').match(/<script>([\\s\\S]*)<\\/script>/); if(!match) throw new Error('inline app script not found'); new Function(match[1]);"
node --test tests/gemini-client.test.js
```
