# Privacy check: verify it yourself

The promise: **your image never leaves your device.** This guide shows how anyone can check that, step by step, with tools already in their browser. Each step says what to screenshot for the report.

> **Quick automated version** (for the team): with `npm run preview` running, `npm run browser-check -- --full` opens the Check page in a hidden Chrome, checks an image, and **fails if any network request happens during the check** or if there is any security-policy error. Last result: *"0 network requests during the check"*.

Use the **built** site (`npm run build`, then `npm run preview`, then open `http://localhost:4173/`), or the hosted copy. The development server (`npm run dev`) uses a relaxed policy for live reloading, so don't use it for these checks.

---

## 1. Network: nothing is sent during a check

**Chrome**
1. Open the Check page. Wait until it says **"The checker is ready."** (the first time, it downloads the checker files from the same website).
2. Open DevTools: **View → Developer → Developer Tools** (⌥⌘I), then click the **Network** tab.
3. Click the **🚫 (Clear)** button so the list is empty.
4. Click **Check an image** and choose a photo. Wait for the result.
5. **Expected:** the list is **empty**, or shows only `blob:` entries (a blob is the thumbnail being shown from memory; it is not a network request).
6. 📸 Screenshot the empty Network tab next to the result card.

**First load (optional):** reload with the Network tab open. Every request must go to the **same address** as the page (e.g. `localhost:4173`): the page, `/assets/…`, `/ort/…` (the checker engine) and `/models/…` (the detectors). **No other website** appears.

**Safari:** turn on **Settings → Advanced → Show features for web developers**, then **Develop → Show Web Inspector → Network**, and repeat the steps above.

## 2. The Wi-Fi-off test

This only proves something on a **hosted** copy (on `localhost` the "server" is your own computer, so it works without Wi-Fi anyway).
1. Open the hosted Check page and wait for **"The checker is ready."**
2. Turn **Wi-Fi off** (and unplug any network cable).
3. Check an image. **Expected:** it works normally.
4. 📸 Screenshot the result with the Wi-Fi menu showing "off".

*Note:* reloading the page while offline won't work yet (that needs the offline feature planned in M9). The test is about **checking** while offline.

## 3. Nothing is stored

1. After checking an image, open DevTools → **Application** (Chrome) or **Storage** (Safari).
2. **Local Storage** → your site. **Expected:** at most one entry, `is-this-ai:intro-dismissed:v1` = `1` (it only remembers that you closed the welcome box).
3. **Session Storage, IndexedDB, Cache Storage, Cookies:** **Expected:** all empty.
4. 📸 Screenshot the Application tab.

## 4. No security-policy errors

1. Open DevTools → **Console**, reload the page and check an image.
2. **Expected:** no red messages mentioning *Content Security Policy*, *Trusted Types* or *Refused to…*.
3. 📸 Screenshot the clean Console.

## 5. Optional: watch the whole Mac's network (LuLu)

[LuLu](https://objective-see.org/products/lulu.html) is a free macOS firewall that shows every connection an app tries to make.
1. Install LuLu (follow its instructions) and let it run.
2. Load the checker, wait for "ready", then check a few images.
3. **Expected:** during the checks, LuLu shows **no new connections** from the browser for this site.

## Why this holds (for the curious)

- The page is sent with a **Content-Security-Policy** that only allows connections to the page's own address (`connect-src 'self'`). Even if someone added code that tried to send your image elsewhere, the **browser would block it**. That's why this is enforced, not just promised.
- The only code allowed to download anything is the model loader, and only from `/models/` and `/selftest/` on the same address (checked by the code-style rules in `eslint.config.js`).
- Images, thumbnails and results are kept in memory only, and dropped when you leave the page.
