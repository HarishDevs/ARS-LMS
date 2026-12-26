# Keeping videos in cloud storage (Cloudflare R2)

GoDaddy replaces the server disk on every publish. With cloud storage set up, each uploaded video is also saved to your bucket and played from there when the disk copy is gone.

## Set up
1. Sign in at dash.cloudflare.com (create an account if needed) and open **R2 Object Storage**. Cloudflare asks for a payment method to switch R2 on; check its current free allowance and prices on that page.
2. **Create bucket**, for example `ars-lms-videos`. Leave public access **off**.
3. **Manage R2 API tokens -> Create API token**: permission **Object Read & Write**, limited to that bucket. Copy the Access Key ID, the Secret Access Key (shown once) and the S3 endpoint, which looks like `https://<account id>.r2.cloudflarestorage.com`.
4. In GoDaddy: **Settings -> Secrets**, add

| Name | Value |
|---|---|
| `S3_ENDPOINT` | the S3 endpoint, without the bucket name |
| `S3_BUCKET` | `ars-lms-videos` |
| `S3_ACCESS_KEY_ID` | the access key id |
| `S3_SECRET_ACCESS_KEY` | the secret access key |

5. Publish. The runtime log shows `cloud_storage_ready`, or the reason it could not connect.
6. **Upload your videos again.** Videos uploaded before this are not copied across.

Do not send the keys by chat or e-mail, and do not put them in the repository.

## Behaviour
- The bucket stays private. Viewers get the video through the app's protected stream; they never see the storage address.
- If the upload to storage fails, the lesson video is refused with the reason, so nothing is accepted that would later disappear.
- Deleting a lesson or video in the app does not delete the object in the bucket.
- Without the four settings the app behaves as before, and the lesson page warns that videos are lost on publish.
- AWS S3 and other S3-compatible services work too: set `S3_REGION` to the bucket's region.
