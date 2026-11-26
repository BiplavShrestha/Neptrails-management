"""R2 approval, SigV4, and public-byte checks with no real credentials or network."""

from datetime import datetime, timezone
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock
from urllib.error import HTTPError

import r2_media
from store import Campaign


PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02"
    "0000000b4944415478da6364f80f00010501012718e3660000000049454e44ae426082"
)


class PublicResponse(BytesIO):
    def __init__(self, body, content_type="image/png"):
        super().__init__(body)
        self.headers = {"Content-Type": content_type, "Content-Length": str(len(body))}
        self.status = 200


def public_resolver(host, port, **kwargs):
    return [(None, None, None, None, ("104.16.0.1", port))]


class R2MediaTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.config = {
            "R2_MEDIA_ACCOUNT_ID": "a" * 32,
            "R2_MEDIA_ACCESS_KEY_ID": "fake-access-key",
            "R2_MEDIA_SECRET_ACCESS_KEY": "fake-secret-key",
            "R2_MEDIA_BUCKET": "neptrails-marketing-media",
            "R2_MEDIA_PUBLIC_BASE_URL": "https://media.example.com",
        }
        self.campaigns = self.root / "campaigns"
        self.photo = self.root / "photo.png"
        self.photo.write_bytes(PNG)
        Campaign.create(self.campaigns, "example-campaign", "direct_topic", {}, {"title": "example"})
        with Campaign.open(self.campaigns, "example-campaign") as campaign:
            campaign.record("batch", {"assets": [{"asset_id": "photo-1", "sha256": hashlib.sha256(PNG).hexdigest(),
                                                  "path": str(self.photo), "media_type": "photo", "version": "v001"}]})
            campaign.record("evaluation", {"batch_ref": campaign.current_ref("batch"),
                                           "brief_ref": campaign.current_ref("brief"),
                                           "groups": [{"platform": "instagram", "post_format": "feed",
                                                       "assets": [{"asset_id": "photo-1", "state": "reviewed"}]}]})
            self.approval = r2_media.approval_template(campaign, "photo-1")
        self.approval.update(approved_by="Fixture human", approved_at="2026-11-01T12:00:00+05:45")

    def test_aws_published_put_signature_vector(self):
        auth, signed = r2_media.sigv4_authorization(
            "AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            "examplebucket.s3.amazonaws.com", "/test%24file.text",
            {"date": "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY"},
            "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
            datetime(2013, 5, 24, tzinfo=timezone.utc), region="us-east-1")
        self.assertTrue(auth.endswith("Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"))
        self.assertEqual(signed["x-amz-date"], "20130524T000000Z")

    def test_private_config_and_separate_bucket(self):
        path = self.root / ".env.r2.local"
        path.write_text("\n".join(f"{key}={value}" for key, value in self.config.items()) + "\n")
        path.chmod(0o600)
        self.assertEqual(r2_media.load_config(self.root, environ={}), self.config)
        path.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "private"):
            r2_media.load_config(self.root, environ={})
        path.chmod(0o600)
        with self.assertRaisesRegex(ValueError, "separate marketing bucket"):
            r2_media.load_config(self.root, environ={"R2_MEDIA_BUCKET": "private-discovery-bucket"})
        self.assertNotIn("fake-secret-key", json.dumps(r2_media.approval_template(
            self._open_campaign(), "photo-1")))

    def _open_campaign(self):
        return Campaign(self.campaigns / "example-campaign")

    def test_reviewed_instagram_story_is_eligible_for_exact_media_approval(self):
        with Campaign.open(self.campaigns, "example-campaign") as campaign:
            campaign.record("evaluation", {"batch_ref": campaign.current_ref("batch"),
                                           "brief_ref": campaign.current_ref("brief"),
                                           "groups": [{"platform": "instagram", "post_format": "story",
                                                       "assets": [{"asset_id": "photo-1", "state": "reviewed"}]}]})
            plan = r2_media.approval_template(campaign, "photo-1")
        self.assertEqual(plan["asset_sha256"], hashlib.sha256(PNG).hexdigest())

    def test_preview_requires_exact_human_approval_and_never_uploads(self):
        campaign = self._open_campaign()
        uploader = Mock(side_effect=AssertionError("unexpected upload"))
        result = r2_media.upload_approved(campaign, self.approval, self.config,
                                          upload_opener=uploader, execute=False)
        self.assertEqual(result["state"], "ready_for_explicit_upload")
        self.assertFalse(result["uploaded"])
        uploader.assert_not_called()
        wrong = {**self.approval, "asset_sha256": "0" * 64}
        with self.assertRaisesRegex(ValueError, "exact selected photo"):
            r2_media.upload_approved(campaign, wrong, self.config, upload_opener=uploader, execute=True)
        uploader.assert_not_called()
        unnamed = {**self.approval, "approved_by": ""}
        with self.assertRaisesRegex(ValueError, "named human"):
            r2_media.upload_approved(campaign, unnamed, self.config, upload_opener=uploader, execute=True)
        uploader.assert_not_called()

    def test_signed_create_once_upload_and_exact_public_verification(self):
        campaign = self._open_campaign()
        requests = []

        def upload_opener(request, timeout):
            requests.append(request)
            self.assertEqual(timeout, 30)
            return PublicResponse(b"")

        def public_opener(request, timeout):
            requests.append(request)
            self.assertEqual(timeout, 15)
            return PublicResponse(PNG)

        result = r2_media.upload_approved(campaign, self.approval, self.config, execute=True,
                                          upload_opener=upload_opener, public_opener=public_opener,
                                          resolver=public_resolver)
        self.assertEqual(result["state"], "verified_public_media")
        self.assertEqual(result["upload_disposition"], "created")
        self.assertEqual(result["public_url"], f"https://media.example.com/campaigns/example-campaign/{hashlib.sha256(PNG).hexdigest()}.png")
        put, get = requests
        self.assertEqual(put.get_method(), "PUT")
        self.assertEqual(put.data, PNG)
        self.assertIn("/neptrails-marketing-media/campaigns/example-campaign/", put.full_url)
        self.assertEqual(put.get_header("If-none-match"), "*")
        self.assertEqual(put.get_header("Content-type"), "image/png")
        self.assertEqual(put.get_header("X-amz-content-sha256"), hashlib.sha256(PNG).hexdigest())
        self.assertEqual(get.get_method(), "GET")
        self.assertEqual(campaign.current("hosted-media-" + result["asset_sha256"][:16])["data"], result)
        self.assertNotIn(self.config["R2_MEDIA_SECRET_ACCESS_KEY"], json.dumps(result))

    def test_existing_key_is_reconciled_only_if_public_bytes_match(self):
        campaign = self._open_campaign()

        def already_exists(request, timeout):
            raise HTTPError(request.full_url, 412, "Precondition Failed", {}, None)

        result = r2_media.upload_approved(campaign, self.approval, self.config, execute=True,
                                          upload_opener=already_exists,
                                          public_opener=lambda request, timeout: PublicResponse(PNG),
                                          resolver=public_resolver)
        self.assertEqual(result["upload_disposition"], "preexisting")
        with self.assertRaisesRegex(ValueError, "Content-Type"):
            r2_media.upload_approved(campaign, self.approval, self.config, execute=True,
                                     upload_opener=already_exists,
                                     public_opener=lambda request, timeout: PublicResponse(PNG, "text/html"),
                                     resolver=public_resolver)
        with self.assertRaisesRegex(ValueError, "bytes do not match"):
            r2_media.upload_approved(campaign, self.approval, self.config, execute=True,
                                     upload_opener=already_exists,
                                     public_opener=lambda request, timeout: PublicResponse(PNG[:-1] + b"x"),
                                     resolver=public_resolver)


if __name__ == "__main__":
    unittest.main()
