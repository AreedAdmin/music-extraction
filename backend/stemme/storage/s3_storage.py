"""S3-compatible storage adapter (Supabase Storage now, Cloudflare R2 later).

The boto3 client is created lazily on first use so the app boots even when storage
isn't configured (Phase 1). Keys are deterministic and identical across backends,
which is what makes the future R2 migration a no-DB-change cutover (docs/04 §5).
"""
from pathlib import Path

from stemme.config import Settings


class S3Storage:
    def __init__(self, settings: Settings):
        self._settings = settings
        self._client = None  # lazy

    @property
    def client(self):
        if self._client is None:
            import boto3  # imported lazily to keep cold-start/import cheap
            from botocore.config import Config

            s = self._settings
            if not (s.storage_access_key_id and s.storage_secret_access_key):
                raise RuntimeError(
                    "Object storage is not configured (set STEMME_STORAGE_* env vars)."
                )
            # Supabase Storage (and R2) require SigV4 + PATH-style addressing
            # (bucket in the path, not as a subdomain of the endpoint).
            self._client = boto3.client(
                "s3",
                endpoint_url=s.storage_endpoint_url,
                aws_access_key_id=s.storage_access_key_id,
                aws_secret_access_key=s.storage_secret_access_key,
                region_name=s.storage_region,
                config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
            )
        return self._client

    @property
    def bucket(self) -> str:
        return self._settings.storage_bucket

    def put_bytes(self, key: str, data: bytes, content_type: str) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)

    def download_to_path(self, key: str, dest: Path) -> Path:
        dest.parent.mkdir(parents=True, exist_ok=True)
        self.client.download_file(self.bucket, key, str(dest))
        return dest

    def signed_url(self, key: str, expires_in: int | None = None) -> str:
        return self.client.generate_presigned_url(
            "get_object",
            Params={"Bucket": self.bucket, "Key": key},
            ExpiresIn=expires_in or self._settings.signed_url_ttl,
        )

    def exists(self, key: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception:
            return False

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)
