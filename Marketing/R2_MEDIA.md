# Public photo media for Buffer via Cloudflare R2

Buffer needs a stable, direct public HTTPS URL for the exact approved photo. This helper uploads only one human-approved photo to a **separate public marketing R2 bucket**. It never uses the private Discovery bucket, touches Discovery files, or submits to Buffer.

## Owner setup

1. Confirm or create a distinct R2 bucket for public marketing media, such as `neptrails-marketing-media`. Keep the Discovery bucket private. Public access applies to a bucket, not a key prefix.
2. Connect a custom public domain such as `media.neptrails.com` to that marketing bucket. Use a stable production domain rather than `r2.dev`.
3. Create an R2 S3 API token with **Object Read & Write** access restricted to that marketing bucket. Copy its Access Key ID and Secret Access Key locally. The helper needs the Cloudflare Account ID, marketing bucket name, and public base URL too.
4. Copy `Marketing/r2-media.env.example` to `Marketing/.env.r2.local`, replace every placeholder, and set mode `600`. The helper reads this file as data; it never executes it as a shell script. The file is ignored by Git. Equivalent process environment variables override file values.

The private file must contain `R2_MEDIA_ACCOUNT_ID`, `R2_MEDIA_ACCESS_KEY_ID`, `R2_MEDIA_SECRET_ACCESS_KEY`, `R2_MEDIA_BUCKET`, and `R2_MEDIA_PUBLIC_BASE_URL`. Do not paste credentials into a chat, campaign JSON, or command line. No extra Python package is needed.

## After Marketing review and human photo selection

1. Run `python3 -B Marketing/pipeline/r2_media.py plan CAMPAIGN_ID ASSET_ID` to print an exact-hash approval template. It requires the current Marketing evaluation to mark the photo reviewed for Instagram Feed or Story. It does not contact R2.
2. Save that template as a JSON file in the campaign folder only after the human selects the exact photo. Fill `approved_by` with the named human and `approved_at` with an ISO 8601 time with timezone. Keep the supplied campaign ID, asset ID, hash, and decision unchanged.
3. Run `python3 -B Marketing/pipeline/r2_media.py upload CAMPAIGN_ID --approval-file /absolute/path/to/approval.json` to preview the destination without network access.
4. After the human authorizes public media upload, add `--execute`. The helper makes one signed S3 `PutObject` request with `If-None-Match: *` and a SHA256-named key under `campaigns/CAMPAIGN_ID/`. It then fetches the public URL without redirects and checks the MIME type, byte length, and exact SHA256. It records a `hosted-media-...` campaign revision only after verification. A repeated upload cannot overwrite an existing key; a 412 response is accepted only if the public bytes match.
5. Put the resulting `public_url` in the Marketing release selection for the chosen Buffer Instagram channel. Preview the exact release payload, get human approval of its digest, and only then execute Buffer submission.

If verification fails after upload, the key may already exist. Retry the same approved hash-named upload once the custom domain is correctly configured; the conditional PUT prevents overwriting it. Public delivery caching can briefly return an earlier 404, so verify the direct URL again before release.

Sources: [R2 S3 setup](https://developers.cloudflare.com/r2/get-started/s3/), [upload objects](https://developers.cloudflare.com/r2/objects/upload-objects/), [conditional writes](https://developers.cloudflare.com/r2/api/s3/conditional-operations/), [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/), [AWS SigV4 signed payload](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sig-v4-header-based-auth.html), [Buffer media hosting](https://developers.buffer.com/guides/hosting-media.html).

## Create the public marketing bucket in the existing Cloudflare account

The Director can run `python3 -B Marketing/r2-bucket-setup.py` after a Cloudflare administrator locally copies `Marketing/cloudflare-setup.env.example` to `Marketing/.env.cloudflare.local`, fills the Account ID, the `neptrails.com` Zone ID, and an API token with Workers R2 Storage Write, then runs `chmod 600 Marketing/.env.cloudflare.local`. The file is ignored by Git. Do not paste the token in chat.

The setup helper only creates or reuses `neptrails-marketing-media` and attaches `media.neptrails.com` to that bucket. It does not touch Discovery storage or upload any photo. Creating the bucket and attaching a public domain require Cloudflare account access. After setup, create a separate bucket-scoped R2 S3 API key for the photo uploader and fill `Marketing/.env.r2.local` as described above. The Cloudflare API token used for bucket setup is not used for image upload.

[Cloudflare bucket creation API](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/create/) · [Cloudflare custom domain API](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/subresources/domains/subresources/custom/methods/create/)

Cloudflare may return error 1010 for Python urllib’s default user agent even when an object is public. The upload and Buffer preflight helpers send a descriptive NepTrailsMediaVerifier/1.0 user agent; this was verified against the marketing media domain.
