# Search engine crawler blocking

Updated November 17, 2026.

This internal application asks compliant search engines not to crawl or index any
URL. Authentication and server-side authorization remain the privacy boundary;
crawler directives do not prevent a person or noncompliant bot from requesting a
publicly reachable URL.

## Implemented controls

- `/robots.txt` returns `User-Agent: *` and `Disallow: /`.
- Every page emits `robots` and `googlebot` metadata that disables indexing and
  following links.
- Every response receives `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet,
  noimageindex`, including non-HTML responses.
- Internal application pages continue to require an authenticated, authorized
  user.

## Deployment verification

After each deployment, replace `https://YOUR-APP-DOMAIN` with the deployed HTTPS
origin and inspect the public responses:

```bash
curl -fsS https://YOUR-APP-DOMAIN/robots.txt
curl -fsSI https://YOUR-APP-DOMAIN/login
```

The first response must contain `Disallow: /`. The second must contain the
`X-Robots-Tag` value listed above. Inspect the login page HTML and confirm it
contains `robots` and `googlebot` meta tags with `noindex` and `nofollow`.

Also confirm that an unauthenticated request cannot open any `/app` page or read
protected API data. Do not treat `robots.txt` as an access-control test.

## If a URL is already visible in Google

The site owner should verify the deployed domain in Google Search Console and use
the [Removals tool](https://support.google.com/webmasters/answer/9689846) to
request temporary removal of the affected URL or URL prefix. In the tool, open
**Temporary Removals**, choose **New Request**, and submit the URL that appears in
Google Search. This hides the result for about six months, so keep application
authentication in place as the permanent protection.

Because `Disallow: /` prevents Googlebot from fetching pages, Google may not be
able to revisit a page to read its `noindex` directive. Google's
[`noindex` guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
explains this interaction. The Search Console removal is temporary and does not
confirm permanent de-indexing. If an already-indexed public URL must be removed
permanently through `noindex`, keep that URL crawlable while the `noindex`
metadata and header are present, then use URL Inspection to confirm Google has
processed the directive before restoring the full crawl block. Do not make a
protected application page public for this purpose; authenticated pages continue
to rely on access control as their permanent protection.

Other search engines provide their own webmaster removal tools. Noncompliant
crawlers may ignore these directives, so sensitive content must remain behind
authentication and authorization.
